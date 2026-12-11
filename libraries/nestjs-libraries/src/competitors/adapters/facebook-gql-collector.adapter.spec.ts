import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FacebookGqlCollectorAdapter } from './facebook-gql-collector.adapter';

const TEST_SECRET = '0123456789abcdef0123456789abcdef';

describe('FacebookGqlCollectorAdapter', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.FB_COLLECTOR_URL;
    delete process.env.FB_COLLECTOR_SECRET;
    delete process.env.FB_COLLECTOR_PROXY;
  });

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('fails closed when FB_COLLECTOR_URL is set without a strong FB_COLLECTOR_SECRET', async () => {
    process.env.FB_COLLECTOR_URL = 'http://postmill-fb-collector:8091';
    delete process.env.FB_COLLECTOR_SECRET;

    const adapter = new FacebookGqlCollectorAdapter();
    await expect(
      adapter.fetchItems({
        sourceId: 'src-unauth',
        organizationId: 'org-1',
        sourceUrl: 'https://www.facebook.com/NASA',
        externalSourceId: null,
        platform: 'facebook',
        decryptedAccessToken: null,
        metadata: { collectorMode: 'page' },
      }),
    ).rejects.toThrow(/FB_COLLECTOR_SECRET/);
  });

  it('routes to authenticated HTTP sidecar, passes organizationId, and normalizes items truthfully', async () => {
    process.env.FB_COLLECTOR_URL = 'http://postmill-fb-collector:8091';
    process.env.FB_COLLECTOR_SECRET = TEST_SECRET;

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        mode: 'page',
        authMode: 'anonymous_public',
        sourceProfile: {
          id: '100044561550831',
          name: 'NASA',
          url: 'https://www.facebook.com/NASA',
        },
        items: [
          {
            externalId: 'p123',
            platform: 'facebook',
            canonicalUrl: 'https://www.facebook.com/NASA/posts/pfbid123',
            authorName: 'NASA',
            title: 'Artemis II update',
            content: 'Artemis II mission milestone achieved.',
            mediaUrls: ['https://scontent.xx.fbcdn.net/v/artemis.jpg'],
            publishedAt: '2026-12-07T22:25:14+00:00',
            metrics: { likes: 2394, comments: 84, shares: null },
          },
          {
            externalId: 'p124',
            platform: 'facebook',
            content: 'Item with unavailable engagement counts.',
            metrics: { likes: null, comments: null, shares: null },
          },
        ],
      }),
    });
    global.fetch = mockFetch as any;

    const adapter = new FacebookGqlCollectorAdapter();
    const res = await adapter.fetchItems({
      sourceId: 'src-1',
      organizationId: 'org-tenant-a',
      sourceUrl: 'https://www.facebook.com/NASA',
      externalSourceId: null,
      platform: 'facebook',
      decryptedAccessToken: null,
      metadata: { collectorMode: 'page', limit: 5 },
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('http://postmill-fb-collector:8091/collect');
    expect(init.headers.Authorization).toBe(`Bearer ${TEST_SECRET}`);
    expect(JSON.parse(init.body)).toMatchObject({
      organizationId: 'org-tenant-a',
      mode: 'page',
      target: 'https://www.facebook.com/NASA',
      limit: 5,
    });

    expect(res.authStatus).toBe('NONE');
    expect(res.items).toHaveLength(2);
    expect(res.items[0].metrics).toEqual({ likes: 2394, comments: 84 });
    expect(res.items[0].metrics?.shares).toBeUndefined();
    expect(res.items[1].metrics).toBeNull();
    expect(res.items[0].publishedAt).toBeInstanceOf(Date);
  });

  it('uses an explicitly configured numeric Page ID when a vanity URL also exists', async () => {
    process.env.FB_COLLECTOR_URL = 'http://postmill-fb-collector:8091';
    process.env.FB_COLLECTOR_SECRET = TEST_SECRET;
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, items: [] }),
    });
    global.fetch = mockFetch;

    await new FacebookGqlCollectorAdapter().verifyConnection({
      sourceId: 'page',
      organizationId: 'org-1',
      sourceUrl: 'https://www.facebook.com/example',
      externalSourceId: '123456789',
      platform: 'facebook',
      decryptedAccessToken: null,
      metadata: { collectorMode: 'page' },
    });

    expect(JSON.parse(mockFetch.mock.calls[0][1].body).target).toBe('123456789');
  });

  it('disables authenticated sessions before any upstream request', async () => {
    process.env.FB_COLLECTOR_URL = 'http://postmill-fb-collector:8091';
    process.env.FB_COLLECTOR_SECRET = TEST_SECRET;

    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        ok: false,
        error: 'Checkpoint or login required for cookies session c_user=99999 xs=secret_val',
        items: [],
      }),
    }) as any;

    const adapter = new FacebookGqlCollectorAdapter();
    await expect(adapter.fetchItems({
      sourceId: 'src-2',
      organizationId: 'org-1',
      sourceUrl: 'https://www.facebook.com/groups/internal-group',
      externalSourceId: null,
      platform: 'facebook',
      decryptedAccessToken: '[{"name":"c_user","value":"99999"}]',
      metadata: { collectorMode: 'group' },
    })).rejects.toThrow('Authenticated collector mode is disabled');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('rejects proxy mode before any upstream request and does not expose the proxy URL', async () => {
    process.env.FB_COLLECTOR_URL = 'http://postmill-fb-collector:8091';
    process.env.FB_COLLECTOR_SECRET = TEST_SECRET;
    process.env.FB_COLLECTOR_PROXY = 'http://synthetic-user:synthetic-secret@proxy.invalid';
    global.fetch = vi.fn();
    const adapter = new FacebookGqlCollectorAdapter();
    await expect(adapter.fetchItems({ sourceId: 'src', organizationId: 'org', platform: 'facebook' })).rejects.toThrow('TLS certificate verification');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('makes purge failures observable rather than treating non-OK as cleaned', async () => {
    process.env.FB_COLLECTOR_URL = 'http://postmill-fb-collector:8091';
    process.env.FB_COLLECTOR_SECRET = TEST_SECRET;
    global.fetch = vi.fn().mockResolvedValue({ ok: false, status: 500, json: async () => ({ ok: false }) }) as typeof fetch;
    await expect(new FacebookGqlCollectorAdapter().purgeOrgAuthState('org-a')).rejects.toThrow('cleanup failed');
  });

  it('forwards verifyTargetMode during verifyConnection for ad_library sources', async () => {
    process.env.FB_COLLECTOR_URL = 'http://postmill-fb-collector:8091';
    process.env.FB_COLLECTOR_SECRET = TEST_SECRET;

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        mode: 'verify',
        authMode: 'anonymous_public',
        sourceProfile: {
          name: 'Ad Library (VN): shopee [1+ active]',
        },
        items: [],
      }),
    });
    global.fetch = mockFetch as any;

    const adapter = new FacebookGqlCollectorAdapter();
    const check = await adapter.verifyConnection({
      sourceId: 'src-3',
      organizationId: 'org-1',
      sourceUrl: null,
      externalSourceId: null,
      platform: 'facebook',
      decryptedAccessToken: null,
      metadata: {
        collectorMode: 'ad_library',
        searchQuery: 'shopee',
        country: 'VN',
      },
    });

    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('http://postmill-fb-collector:8091/verify');
    expect(JSON.parse(init.body)).toMatchObject({
      organizationId: 'org-1',
      mode: 'verify',
      verifyTargetMode: 'ad_library',
      query: 'shopee',
      country: 'VN',
    });
    expect(check.ok).toBe(true);
    expect(check.authStatus).toBe('NONE');
    expect(check.message).toContain('Ad Library (VN): shopee');
  });
});
