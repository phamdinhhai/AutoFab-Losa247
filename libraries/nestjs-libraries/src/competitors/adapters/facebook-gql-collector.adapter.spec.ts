import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FacebookGqlCollectorAdapter } from './facebook-gql-collector.adapter';

describe('FacebookGqlCollectorAdapter', () => {
  const originalEnv = { ...process.env };
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env = { ...originalEnv };
    delete process.env.FB_COLLECTOR_URL;
    delete process.env.FB_COLLECTOR_SECRET;
  });

  afterEach(() => {
    process.env = originalEnv;
    global.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('routes to HTTP sidecar when FB_COLLECTOR_URL is set and normalizes live items', async () => {
    process.env.FB_COLLECTOR_URL = 'http://postmill-fb-collector:8091';
    process.env.FB_COLLECTOR_SECRET = 'internal-secret';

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
            metrics: { likes: 2394, comments: 84, shares: 120 },
          },
        ],
      }),
    });
    global.fetch = mockFetch as any;

    const adapter = new FacebookGqlCollectorAdapter();
    const res = await adapter.fetchItems({
      sourceId: 'src-1',
      organizationId: 'org-1',
      sourceUrl: 'https://www.facebook.com/NASA',
      externalSourceId: null,
      platform: 'facebook',
      decryptedAccessToken: null,
      metadata: { collectorMode: 'page', limit: 5 },
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(url).toBe('http://postmill-fb-collector:8091/collect');
    expect(init.headers.Authorization).toBe('Bearer internal-secret');
    expect(JSON.parse(init.body)).toMatchObject({
      mode: 'page',
      target: 'https://www.facebook.com/NASA',
      limit: 5,
    });

    expect(res.authStatus).toBe('NONE');
    expect(res.items).toHaveLength(1);
    expect(res.items[0]).toMatchObject({
      externalId: 'p123',
      platform: 'facebook',
      authorName: 'NASA',
      content: 'Artemis II mission milestone achieved.',
      mediaUrls: ['https://scontent.xx.fbcdn.net/v/artemis.jpg'],
      metrics: { likes: 2394, comments: 84, shares: 120 },
    });
    expect(res.items[0].publishedAt).toBeInstanceOf(Date);
  });

  it('marks authStatus EXPIRED instead of crashing when supplied session cookies fail auth', async () => {
    process.env.FB_COLLECTOR_URL = 'http://postmill-fb-collector:8091';

    global.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 400,
      json: async () => ({
        ok: false,
        error: 'Checkpoint or login required for cookies session',
        items: [],
      }),
    }) as any;

    const adapter = new FacebookGqlCollectorAdapter();
    const res = await adapter.fetchItems({
      sourceId: 'src-2',
      organizationId: 'org-1',
      sourceUrl: 'https://www.facebook.com/groups/internal-group',
      externalSourceId: null,
      platform: 'facebook',
      decryptedAccessToken: '[{"name":"c_user","value":"123"}]',
      metadata: { collectorMode: 'group' },
    });

    expect(res.authStatus).toBe('EXPIRED');
    expect(res.items).toEqual([]);
    expect(res.warning).toContain('Session cookies expired');
  });

  it('forwards verifyTargetMode during verifyConnection for ad_library sources', async () => {
    process.env.FB_COLLECTOR_URL = 'http://postmill-fb-collector:8091';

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
