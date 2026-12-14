import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { SWRConfig } from 'swr';
import { ContentLibraryComponent } from './content-library.component';

const mockFetch = vi.fn();

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@postmill-ai/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));

vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => ({
  useT: () => (_key: string, fallback?: string) => fallback ?? _key,
}));

const renderLibrary = () =>
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <ContentLibraryComponent />
    </SWRConfig>,
  );

describe('ContentLibraryComponent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => vi.unstubAllEnvs());

  it('opens a Marketing Core text draft from the same library as native posts', async () => {
    vi.stubEnv('NEXT_PUBLIC_PRODUCT_PROFILE', 'MARKETING_CORE');
    mockFetch.mockImplementation(async (url: string) => ({
      ok: true,
      json: async () => url.startsWith('/content-drafts')
        ? { items: [{ id: 'draft-1', content: 'Untargeted text draft', updatedAt: new Date().toISOString() }], hasMore: false }
        : { items: [], posts: [] },
    }));
    renderLibrary();
    fireEvent.click(await screen.findByText('Untargeted text draft'));
    expect(screen.getByRole('link', { name: 'Open in AI Studio' }).getAttribute('href')).toBe('/studio?draftId=draft-1');
    expect(screen.queryByRole('link', { name: 'Duplicate as draft' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Approval Center' })).toBeNull();
  });

  it('renders merged real posts from approvals and posts/list with search, view toggle, and Studio handoff', async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url.startsWith('/posts/approvals')) {
        return {
          ok: true,
          json: async () => ({
            items: [
              {
                id: 'post_1',
                content: 'Chiến dịch tháng 12 cho khách hàng mới',
                state: 'DRAFT',
                approvalStatus: 'pending',
                updatedAt: new Date().toISOString(),
                integration: { id: 'fb1', name: 'Losa247 Page', providerIdentifier: 'facebook' },
              },
            ],
          }),
        };
      }
      if (url.includes('state=published')) {
        return {
          ok: true,
          json: async () => ({
            p: [
              {
                i: 'post_2',
                c: 'Câu chuyện thương hiệu Losa247',
                s: 'PUBLISHED',
                d: new Date().toISOString(),
                u: 'https://facebook.com/losa247/posts/1',
                n: { i: 'fb1', n: 'Losa247 Page', pi: 'facebook' },
              },
            ],
            t: 1,
          }),
        };
      }
      return {
        ok: true,
        json: async () => ({ posts: [] }),
      };
    });

    renderLibrary();

    expect(await screen.findByText(/Chiến dịch tháng 12/)).toBeDefined();
    expect(screen.getByText(/Câu chuyện thương hiệu Losa247/)).toBeDefined();

    // Filter by search
    fireEvent.change(screen.getByPlaceholderText('Search content...'), {
      target: { value: 'thương hiệu' },
    });
    expect(screen.queryByText(/Chiến dịch tháng 12/)).toBeNull();
    expect(screen.getByText(/Câu chuyện thương hiệu Losa247/)).toBeDefined();

    // Switch to Cards view and open detail panel
    fireEvent.click(screen.getByRole('button', { name: 'Cards' }));
    fireEvent.click(screen.getByText(/Câu chuyện thương hiệu Losa247/));

    expect(screen.queryByRole('link', { name: 'Open in AI Studio' })).toBeNull();

    fireEvent.change(screen.getByPlaceholderText('Search content...'), { target: { value: '' } });
    fireEvent.click(screen.getByText(/Chiến dịch tháng 12/));
    const studioLink = await screen.findByRole('link', { name: 'Open in AI Studio' });
    expect(studioLink.getAttribute('href')).toBe('/studio?postId=post_1');
  });

  it('surfaces a truthful error banner with retry when all library requests fail', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({ message: 'Database unavailable' }),
    });

    renderLibrary();

    await waitFor(() => {
      expect(screen.getByText('Database unavailable')).toBeDefined();
    });
    expect(screen.getByRole('button', { name: 'Retry' })).toBeDefined();
  });

  it('shows a warning banner on partial API failure while keeping succeeded slices visible and supports Load more pagination', async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url.startsWith('/posts/approvals')) {
        return {
          ok: true,
          json: async () => ({
            items: [
              {
                id: 'post_draft_1',
                content: 'Bản nháp khả dụng khi API lịch đăng lỗi',
                state: 'DRAFT',
                approvalStatus: 'pending',
                updatedAt: new Date().toISOString(),
              },
            ],
          }),
        };
      }
      if (url.includes('state=published')) {
        return {
          ok: true,
          json: async () => ({
            posts: [
              {
                id: 'post_pub_1',
                content: 'Bài đã đăng trang 1',
                state: 'PUBLISHED',
                publishDate: new Date().toISOString(),
              },
            ],
            total: 75,
          }),
        };
      }
      return { ok: false, status: 503, json: async () => ({ message: 'Temporary error' }) };
    });

    renderLibrary();

    expect(await screen.findByText(/Bản nháp khả dụng khi API lịch đăng lỗi/)).toBeDefined();
    expect(screen.getByText('Some content slices could not be loaded')).toBeDefined();
    expect(screen.getByRole('button', { name: 'Load more content' })).toBeDefined();
  });
});
