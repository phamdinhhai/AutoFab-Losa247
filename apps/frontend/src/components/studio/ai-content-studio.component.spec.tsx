import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import type { CoreAiPanelProps } from './core-ai-panel';

const mockFetch = vi.fn();
const mockToast = vi.fn();
const mockReplace = vi.fn();
let integrations = [{ id: 'int-fb-1', name: 'Losa247 Page', identifier: 'facebook', disabled: false }];
let queryString = '';
let mockAiActive: boolean | undefined = true;
let directItemState: { data?: any; error?: any; isLoading?: boolean } = {};
let pickerOptions: any;
let aiPanel: CoreAiPanelProps | undefined;

vi.mock('./core-ai-panel', () => ({ CoreAiPanel: (props: CoreAiPanelProps) => { aiPanel = props; return null; } }));

vi.mock('@postmill-ai/frontend/components/layout/use-permissions', () => ({
  usePermissions: () => ({ hasPermission: () => true }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: mockReplace }),
  useSearchParams: () => new URLSearchParams(queryString),
}));

vi.mock('next/link', () => ({
  default: ({ href, children, ...rest }: any) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

vi.mock('@postmill-ai/helpers/utils/custom.fetch', () => ({
  useFetch: () => mockFetch,
}));

vi.mock('@postmill-ai/react/translation/get.transation.service.client', () => {
  const translate = (key: string, fallback?: string) => fallback ?? key;
  return { useT: () => translate };
});

vi.mock('@postmill-ai/react/toaster/toaster', () => ({
  useToaster: () => ({ show: mockToast }),
}));

vi.mock('@postmill-ai/react/form/button', () => ({
  Button: ({ children, onClick, disabled, loading, secondary: _secondary, ...rest }: any) => (
    <button type="button" onClick={onClick} disabled={disabled || loading} {...rest}>
      {children}
    </button>
  ),
}));

vi.mock('@postmill-ai/frontend/components/ui/page-header', () => ({
  PageHeader: ({ title, action }: any) => (
    <div>
      <h1>{title}</h1>
      <div>{action}</div>
    </div>
  ),
}));

vi.mock('@postmill-ai/frontend/components/ui/data-table', () => ({
  StatusPill: ({ label }: any) => <span>{label}</span>,
}));

vi.mock('@postmill-ai/frontend/components/media-tools/use-media-picker', () => ({
  useMediaPicker: (options: any) => {
    pickerOptions = options;
    return { element: null, open: vi.fn() };
  },
}));

vi.mock('@postmill-ai/frontend/components/layout/use-ai-active', () => ({
  useAiActive: () => mockAiActive,
}));

vi.mock('@postmill-ai/frontend/components/launches/helpers/use.integration.list', () => ({
  useIntegrationList: () => ({
    data: integrations,
  }),
}));

vi.mock('@postmill-ai/frontend/components/competitors/use-competitors', () => ({
  useBrandsForCompetitors: () => ({ data: [{ id: 'brand-1', name: 'Losa247' }], error: undefined }),
  useCompetitorItems: () => ({
    data: {
      items: [{ id: 'top-1', platform: 'facebook', title: 'Top item', content: 'Top item body' }],
      total: 1,
    },
    error: undefined,
    mutate: vi.fn(),
  }),
  useCompetitorItem: (id?: string | null) =>
    id ? directItemState : { data: undefined, error: undefined, isLoading: false },
}));

import { AiContentStudioComponent } from './ai-content-studio.component';

describe('AiContentStudioComponent (GR-G12, GR-G13, GR-G14)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    queryString = '';
    mockAiActive = true;
    integrations = [{ id: 'int-fb-1', name: 'Losa247 Page', identifier: 'facebook', disabled: false }];
    directItemState = {};
    pickerOptions = undefined;
    aiPanel = undefined;
  });

  afterEach(() => vi.unstubAllEnvs());

  it('applies a settled suggestion to the caption without writing existing attachments', async () => {
    vi.stubEnv('NEXT_PUBLIC_PRODUCT_PROFILE', 'MARKETING_CORE');
    queryString = 'draftId=draft-1';
    mockFetch.mockImplementation(async (endpoint, init) => {
      if (endpoint !== '/content-drafts/draft-1') return { ok: true, json: async () => ({ items: [] }) };
      return { ok: true, json: async () => init.method === 'PUT'
        ? { id: 'draft-1', revision: 2, captionProvenance: { origin: 'AI', model: 'fixture/text' } }
        : { id: 'draft-1', revision: 1, content: 'Original caption', attachments: [
            { fileId: 'file-1', name: 'Existing original.png', mime: 'image/png' },
          ] } };
    });
    render(<AiContentStudioComponent />);
    await screen.findByDisplayValue('Original caption');
    await act(async () => expect(aiPanel?.onApply('Settled suggestion', 'execution-1')).resolves.toBe(true));
    const save = mockFetch.mock.calls.find(([endpoint, init]) => endpoint === '/content-drafts/draft-1' && init.method === 'PUT');
    expect(JSON.parse(save![1].body)).toMatchObject({ revision: 1, aiExecutionId: 'execution-1', content: 'Settled suggestion' });
    expect(JSON.parse(save![1].body)).not.toHaveProperty('attachmentIds');
    expect(screen.getByText('Existing original.png')).toBeTruthy();
    expect(screen.getByDisplayValue('Settled suggestion')).toBeTruthy();
    expect(screen.getByText(/AI caption/)).toBeTruthy();
    expect(mockFetch.mock.calls.some(([endpoint]) => endpoint.endsWith('/ai-suggestions'))).toBe(false);
  });

  it('previews private video URLs and saves the selected original file order', async () => {
    vi.stubEnv('NEXT_PUBLIC_PRODUCT_PROFILE', 'MARKETING_CORE');
    queryString = 'draft=new';
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ items: [], hasMore: false }) });
    render(<AiContentStudioComponent />);
    fireEvent.change(screen.getByPlaceholderText(/draft your post here/i), { target: { value: 'Original files' } });
    await act(async () => pickerOptions.onConfirm([
      { fileId: 'photo', name: 'photo.png', url: '/api/files/photo/content', type: 'image' },
      { fileId: 'video', name: 'motion.mp4', url: '/api/files/video/content', type: 'video' },
    ]));
    fireEvent.click(screen.getByRole('button', { name: 'Move up motion.mp4' }));
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(document.querySelector('video')?.getAttribute('src')).toBe('/api/files/video/content');
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));
    await waitFor(() => expect(mockFetch.mock.calls.some(([path]) => path === '/content-drafts')).toBe(true));
    const save = mockFetch.mock.calls.find(([path]) => path === '/content-drafts');
    expect(JSON.parse(save![1].body).attachmentIds).toEqual(['video', 'photo']);
  });

  it('creates a text draft with no AI or channel and retries the same create intent after loss of response', async () => {
    vi.stubEnv('NEXT_PUBLIC_PRODUCT_PROFILE', 'MARKETING_CORE');
    mockAiActive = false;
    integrations = [];
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ items: [], hasMore: false }) })
      .mockRejectedValueOnce(new Error('Response lost')).mockResolvedValueOnce({
      ok: true,
      json: async () => ({ id: 'text-draft', revision: 1 }),
    });

    render(<AiContentStudioComponent />);
    fireEvent.change(screen.getByPlaceholderText(/draft your post here/i), { target: { value: 'Channel-free draft' } });
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));
    await screen.findByText('Response lost');
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));
    await expect.poll(() => mockReplace.mock.lastCall?.[0]).toBe('/studio?draftId=text-draft');
    const creates = mockFetch.mock.calls.filter(([path]) => path === '/content-drafts');
    expect(creates).toHaveLength(2);
    const first = JSON.parse(creates[0][1].body);
    expect(first).toEqual({ content: 'Channel-free draft', brandId: null, campaignId: null, attachmentIds: [], commandId: expect.any(String) });
    expect(JSON.parse(creates[1][1].body)).toEqual(first);
    expect(screen.getByRole('button', { name: /submit for approval/i })).toBeDefined();
  });

  it('creates a campaign-linked draft from the new-draft route without a connected Page', async () => {
    queryString = 'draft=new&campaignId=campaign-1&plannedItemId=item-1';
    mockAiActive = false;
    integrations = [];
    mockFetch.mockResolvedValue({ ok: true, json: async () => ({ id: 'text-draft', revision: 1, campaignId: 'campaign-1' }) });
    render(<AiContentStudioComponent />);
    fireEvent.change(screen.getByPlaceholderText(/draft your post here/i), { target: { value: 'Campaign draft' } });
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));
    await expect.poll(() => mockReplace.mock.lastCall?.[0]).toBe('/studio?draftId=text-draft');
    const create = mockFetch.mock.calls.find(([path]) => path === '/content-drafts');
    expect(create?.[1].method).toBe('POST');
    expect(JSON.parse(create?.[1].body)).toMatchObject({ campaignId: 'campaign-1', plannedItemId: 'item-1' });
  });

  it('reopens a text draft and preserves edits after a revision conflict', async () => {
    vi.stubEnv('NEXT_PUBLIC_PRODUCT_PROFILE', 'MARKETING_CORE');
    queryString = 'draft=new&draftId=text-draft&campaignId=other-campaign';
    mockFetch.mockImplementation(async (path: string, options?: RequestInit) => {
      if (path !== '/content-drafts/text-draft') return { ok: true, json: async () => ({ items: [] }) };
      if (options?.method === 'PUT') {
        return { ok: false, status: 409, json: async () => ({ code: 'DRAFT_REVISION_CONFLICT', currentRevision: 3 }) };
      }
      return { ok: true, json: async () => ({ id: 'text-draft', revision: 2, content: 'Saved version', campaignId: 'original-campaign' }) };
    });

    render(<AiContentStudioComponent />);
    const input = await screen.findByDisplayValue('Saved version');
    fireEvent.change(input, { target: { value: 'My edit' } });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await screen.findByRole('button', { name: 'Reload saved draft' });
    expect(screen.getByDisplayValue('My edit')).toBeDefined();
    const update = mockFetch.mock.calls.find(([, options]) => options?.method === 'PUT');
    expect(update?.[0]).toBe('/content-drafts/text-draft');
    expect(JSON.parse(update?.[1].body)).toMatchObject({ revision: 2, campaignId: 'original-campaign' });
  });

  it('persists one native draft identity across repeated saves and fails honestly when submit-approval errors', async () => {
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ postId: 'post-native-1' }],
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ postId: 'post-native-1' }],
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ postId: 'post-native-1' }],
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => ({ message: 'Approval service error' }),
      });

    render(<AiContentStudioComponent />);
    const textarea = screen.getByPlaceholderText(/draft your post here/i);

    // First save creates native draft and captures identity
    fireEvent.change(textarea, { target: { value: 'First draft version' } });
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });
    const firstBody = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(firstBody.posts[0].value[0].content).toBe('First draft version');

    // Second save updates the exact same draft ID rather than creating a duplicate
    fireEvent.change(textarea, { target: { value: 'Edited draft version' } });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledTimes(2);
    });
    const secondBody = JSON.parse(mockFetch.mock.calls[1][1].body);
    expect(secondBody.posts[0].value[0].id).toBe('post-native-1');
    expect(secondBody.posts[0].value[0].content).toBe('Edited draft version');

    // Edit again and submit -> saves latest edit first, then fails honestly when submit-approval returns 500
    fireEvent.change(textarea, { target: { value: 'Final edited version' } });
    fireEvent.click(screen.getByRole('button', { name: /submit for approval/i }));

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledTimes(4);
    });
    const thirdBody = JSON.parse(mockFetch.mock.calls[2][1].body);
    expect(thirdBody.posts[0].value[0].id).toBe('post-native-1');
    expect(thirdBody.posts[0].value[0].content).toBe('Final edited version');
    expect(mockFetch.mock.calls[3][0]).toBe('/posts/post-native-1/submit-approval');
    expect(screen.getByRole('status').textContent).toContain('Approval service error');
  });

  it('does not start another draft write while the initial save is pending', async () => {
    let completeSave!: (response: unknown) => void;
    mockFetch.mockImplementationOnce(() => new Promise((resolve) => {
      completeSave = resolve;
    }));

    render(<AiContentStudioComponent />);
    fireEvent.change(screen.getByPlaceholderText(/draft your post here/i), {
      target: { value: 'Draft to save' },
    });
    const save = screen.getByRole('button', { name: /save draft/i });
    const submit = screen.getByRole('button', { name: /submit for approval/i });

    fireEvent.click(save);
    fireEvent.click(save);
    fireEvent.click(submit);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    completeSave({ ok: true, json: async () => [{ postId: 'draft-1' }] });
    await screen.findByRole('button', { name: /save changes/i });
  });

  it('reopens media with its public URL and saves only fields allowed by the media DTO', async () => {
    queryString = 'postId=existing-draft';
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        posts: [{
          id: 'existing-draft',
          state: 'DRAFT',
          content: 'Original draft',
          group: 'original-group',
          image: [{ id: 'file-1', name: 'photo.JPG', path: '/uploads/photo.JPG', url: 'https://example.com/uploads/photo.JPG', alt: 'Photo' }],
        }],
      }),
    }).mockResolvedValueOnce({
      ok: true,
      json: async () => [{ postId: 'existing-draft' }],
    });
    render(<AiContentStudioComponent />);
    fireEvent.click(await screen.findByRole('button', { name: /save changes/i }));
    const payload = JSON.parse(mockFetch.mock.calls[1][1].body);
    expect(payload.posts[0].group).toBeUndefined();
    expect(payload.posts[0].value[0].image).toEqual([
      { id: 'file-1', path: 'https://example.com/uploads/photo.JPG', alt: 'Photo' },
    ]);
  });

  it.each(['PUBLISHED', 'QUEUE'])('blocks saving or submitting a linked %s post', async (state) => {
    queryString = 'postId=other-post';
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ posts: [{ id: 'other-post', state, content: 'Existing post' }] }),
    });
    render(<AiContentStudioComponent />);
    await screen.findByText('Open a single draft to edit it in AI Studio.');
    fireEvent.click(screen.getByRole('button', { name: /save draft/i }));
    fireEvent.click(screen.getByRole('button', { name: /submit for approval/i }));
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('resolves deep-linked research item outside top 25 and refines current working draft via /ai/refine with undo', async () => {
    queryString = 'itemId=deep-item-99';
    directItemState = {
      data: {
        id: 'deep-item-99',
        platform: 'facebook',
        authorName: 'Competitor X',
        title: 'Deep Linked Insight',
        content: 'Competitor source copy',
        aiOverallScore: 84,
      },
    };
    mockFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      json: async () => ({ content: 'Refined user copy with punchy hook' }),
    });

    render(<AiContentStudioComponent />);
    expect(screen.getByText('Competitor X')).toBeDefined();

    const textarea = screen.getByPlaceholderText(/draft your post here/i) as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'User custom draft text' } });

    fireEvent.click(screen.getByRole('button', { name: /short & punchy/i }));

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        '/ai/refine',
        expect.objectContaining({ method: 'POST' }),
      );
    });
    const refinePayload = JSON.parse(mockFetch.mock.calls[0][1].body);
    expect(refinePayload.content).toBe('User custom draft text');
    expect(textarea.value).toBe('Refined user copy with punchy hook');

    fireEvent.click(screen.getByRole('button', { name: /undo ai edit/i }));
    expect(textarea.value).toBe('User custom draft text');
  });

  it('keeps existing media when research regeneration returns text without a new image', async () => {
    queryString = 'postId=existing-draft&itemId=research-1';
    directItemState = {
      data: {
        id: 'research-1', platform: 'facebook', authorName: 'Competitor A',
        title: 'Research reference', content: 'Reference body',
      },
    };
    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ posts: [{
          id: 'existing-draft', state: 'DRAFT', content: 'Original draft', competitorItemId: 'research-1',
          image: [{ id: 'old-img', name: 'old.png', path: 'https://example.com/old.png' }],
        }] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ generatedPostId: 'existing-draft', content: 'Regenerated copy without new media', imageUrl: null }),
      })
      .mockResolvedValueOnce({ ok: true, json: async () => [{ postId: 'existing-draft' }] });

    render(<AiContentStudioComponent />);
    await screen.findByDisplayValue('Original draft');
    fireEvent.click(screen.getByRole('button', { name: /regenerate from research/i }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
    expect(screen.getByText('old.png')).toBeDefined();

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(3));
    const savePayload = JSON.parse(mockFetch.mock.calls[2][1].body);
    expect(savePayload.posts[0].value[0].image).toEqual([
      { id: 'old-img', path: 'https://example.com/old.png' },
    ]);
  });

  it('shows direct LLM provider settings link and keeps manual drafting usable when AI is off', () => {
    mockAiActive = false;
    render(<AiContentStudioComponent />);

    const link = screen.getByRole('link', { name: /configure ai provider/i });
    expect(link.getAttribute('href')).toBe('/settings/ai/llm-providers');
    const saveBtn = screen.getByRole('button', { name: /save draft/i }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(false);
  });
});
