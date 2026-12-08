import { safeFetch } from '@postmill-ai/nestjs-libraries/dtos/webhooks/safe.fetch';
import type {
  AdapterFetchContext,
  AdapterFetchResult,
  CompetitorAcquisitionAdapter,
  NormalizedCompetitorItem,
} from '../acquisition-adapter.interface';

/**
 * Self-hosted Bridge Adapter for external / unofficial collectors (such as an
 * operator-deployed `bsho5/fbgql` JSON endpoint, Playwright/Crawlee collector,
 * or internal scraping service). Postmill never embeds anti-bot evasion or
 * credential harvesting; it consumes normalized JSON over SSRF-protected
 * `safeFetch` with optional Bearer token auth.
 *
 * Expected JSON response shape: `{ items: [...] }` or top-level array `[...]`
 * where each item carries `{ id?, text|content|message, url|permalink?, author|authorName?, created_at|publishedAt?, likes?, comments?, shares?, views?, media|mediaUrls? }`.
 */
export class FacebookGqlBridgeAdapter implements CompetitorAcquisitionAdapter {
  readonly capability = {
    adapterType: 'FACEBOOK_GQL_BRIDGE' as const,
    label: 'External Collector Bridge (fbgql / Self-Hosted JSON)',
    description:
      'Pulls normalized competitor posts from an operator-managed external collector endpoint (e.g. self-hosted fbgql, Crawlee/Playwright runner, or internal feed bridge returning JSON).',
    supportedPlatforms: ['facebook', 'instagram', 'tiktok', 'web', 'other'] as const as any,
    authMode: 'oauth_or_token' as const,
    supportsAutomatedSync: true,
    requiresCredentials: false,
    complianceNote:
      'Unofficial/external bridge (opt-in per source). Operator is responsible for authorization, rate limits, and target platform compliance. Protected by safeFetch SSRF validation.',
  };

  async fetchItems(context: AdapterFetchContext): Promise<AdapterFetchResult> {
    if (!context.sourceUrl) {
      throw new Error(
        'FACEBOOK_GQL_BRIDGE requires sourceUrl pointing to the operator-hosted JSON collector endpoint',
      );
    }

    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': 'Postmill-Competitor-Bridge/1.0',
    };
    if (context.decryptedAccessToken) {
      headers.Authorization = `Bearer ${context.decryptedAccessToken}`;
    }

    const res = await safeFetch(context.sourceUrl, {
      method: 'GET',
      headers,
    });

    if (res.status === 401 || res.status === 403) {
      return {
        items: [],
        authStatus: 'EXPIRED',
        warning: `Collector bridge rejected authorization (HTTP ${res.status}). Update or revoke the bridge token.`,
      };
    }

    if (!res.ok) {
      throw new Error(`Collector bridge returned HTTP ${res.status}`);
    }

    const payload = (await res.json()) as any;
    const rawItems: any[] = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.items)
        ? payload.items
        : Array.isArray(payload?.posts)
          ? payload.posts
          : [];

    const items: NormalizedCompetitorItem[] = [];
    for (const raw of rawItems.slice(0, 50)) {
      const content = String(
        raw.content || raw.text || raw.message || raw.caption || '',
      ).trim();
      if (!content) continue;

      const mediaSource = raw.mediaUrls || raw.media || raw.images || [];
      const mediaUrls = Array.isArray(mediaSource)
        ? mediaSource
            .map((m: any) => (typeof m === 'string' ? m : m?.url || m?.src))
            .filter((u: unknown): u is string => typeof u === 'string' && /^https?:\/\//i.test(u))
            .slice(0, 10)
        : [];

      const publishedRaw =
        raw.publishedAt || raw.created_at || raw.created_time || raw.timestamp;
      const publishedAt = publishedRaw
        ? new Date(
            typeof publishedRaw === 'number' && publishedRaw < 1e12
              ? publishedRaw * 1000
              : publishedRaw,
          )
        : null;

      const toNum = (v: unknown) =>
        typeof v === 'number' && Number.isFinite(v) && v >= 0
          ? Math.round(v)
          : undefined;

      items.push({
        externalId: raw.externalId || raw.id || raw.post_id ? String(raw.externalId || raw.id || raw.post_id) : null,
        platform: context.platform || 'facebook',
        canonicalUrl: raw.canonicalUrl || raw.url || raw.permalink || raw.permalink_url || null,
        authorName: raw.authorName || raw.author?.name || raw.author || raw.page_name || null,
        authorUrl: raw.authorUrl || raw.author?.url || null,
        title: raw.title ? String(raw.title).slice(0, 200) : content.slice(0, 120),
        content: content.slice(0, 10000),
        mediaUrls,
        publishedAt:
          publishedAt && !Number.isNaN(publishedAt.getTime())
            ? publishedAt
            : null,
        metrics: {
          likes: toNum(raw.metrics?.likes ?? raw.likes ?? raw.reactions),
          comments: toNum(raw.metrics?.comments ?? raw.comments ?? raw.comment_count),
          shares: toNum(raw.metrics?.shares ?? raw.shares ?? raw.share_count),
          views: toNum(raw.metrics?.views ?? raw.views),
        },
        rawMetadata: { bridgeAdapter: 'FACEBOOK_GQL_BRIDGE' },
      });
    }

    return {
      items,
      authStatus: context.decryptedAccessToken ? 'CONNECTED' : 'NONE',
    };
  }
}
