import { safeFetch } from '@postmill-ai/nestjs-libraries/dtos/webhooks/safe.fetch';
import type {
  AdapterFetchContext,
  AdapterFetchResult,
  CompetitorAcquisitionAdapter,
  NormalizedCompetitorItem,
} from '../acquisition-adapter.interface';

const META_GRAPH_VERSION = process.env.META_GRAPH_API_VERSION || 'v25.0';

/**
 * Official Meta Ad Library API adapter (`GET /{version}/ads_archive`).
 * Collects active competitor ad creatives by Page ID or search terms using an
 * authorized per-org encrypted Meta token.
 */
export class MetaAdLibraryAdapter implements CompetitorAcquisitionAdapter {
  readonly capability = {
    adapterType: 'META_AD_LIBRARY' as const,
    label: 'Meta Ad Library (Official Graph API)',
    description:
      'Collects active competitor Facebook/Instagram ad creatives (copy, headline, snapshot link, page) from Meta’s official Ad Library API.',
    supportedPlatforms: ['facebook', 'instagram'] as const as any,
    authMode: 'oauth_or_token' as const,
    supportsAutomatedSync: true,
    requiresCredentials: true,
    complianceNote:
      'Official Meta Ad Library API (ads_archive). Requires an authorized identity-verified Meta user/app access token stored encrypted via EncryptionService.',
  };

  async fetchItems(context: AdapterFetchContext): Promise<AdapterFetchResult> {
    if (!context.decryptedAccessToken) {
      return {
        items: [],
        authStatus: 'REVOKED',
        warning:
          'No Meta Ad Library access token configured. Provide an authorized token to sync ads.',
      };
    }

    const meta = (context.metadata || {}) as {
      searchTerms?: string;
      searchQuery?: string;
      country?: string;
      countries?: string[];
      adType?: string;
    };

    const pageId = context.externalSourceId?.trim();
    const searchTerms = (typeof meta.searchTerms === 'string' ? meta.searchTerms :
      typeof meta.searchQuery === 'string' ? meta.searchQuery : '').trim();
    if (!pageId && !searchTerms) {
      throw new Error(
        'META_AD_LIBRARY source requires either externalSourceId (Facebook Page ID) or metadata.searchTerms',
      );
    }

    const countries =
      Array.isArray(meta.countries) && meta.countries.length > 0
        ? meta.countries
        : [typeof meta.country === 'string' && /^[a-z]{2}$/i.test(meta.country) ? meta.country.toUpperCase() : 'VN'];

    const url = new URL(
      `https://graph.facebook.com/${META_GRAPH_VERSION}/ads_archive`,
    );
    url.searchParams.set('ad_type', meta.adType || 'ALL');
    url.searchParams.set('ad_active_status', 'ACTIVE');
    url.searchParams.set('ad_reached_countries', JSON.stringify(countries));
    url.searchParams.set(
      'fields',
      [
        'id',
        'page_id',
        'page_name',
        'ad_creation_time',
        'ad_delivery_start_time',
        'ad_snapshot_url',
        'ad_creative_bodies',
        'ad_creative_link_titles',
        'ad_creative_link_descriptions',
        'publisher_platforms',
      ].join(','),
    );
    url.searchParams.set('limit', '25');
    if (pageId) url.searchParams.set('search_page_ids', JSON.stringify([pageId]));
    if (searchTerms) url.searchParams.set('search_terms', searchTerms);
    url.searchParams.set('access_token', context.decryptedAccessToken);

    const res = await safeFetch(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    const payload = (await res.json().catch(() => ({}))) as any;

    if (!res.ok || payload?.error) {
      const code = payload?.error?.code;
      const msg = payload?.error?.message || `Meta Ad Library HTTP ${res.status}`;
      if (code === 190 || res.status === 401) {
        return {
          items: [],
          authStatus: 'EXPIRED',
          warning: `Meta Ad Library token expired or invalid: ${msg}`,
        };
      }
      return {
        items: [],
        authStatus: 'ERROR',
        warning: `Meta Ad Library error (${code ?? res.status}): ${msg}`,
      };
    }

    const ads = Array.isArray(payload?.data) ? payload.data : [];
    const items: NormalizedCompetitorItem[] = [];

    for (const ad of ads) {
      const bodies: string[] = Array.isArray(ad.ad_creative_bodies)
        ? ad.ad_creative_bodies
        : [];
      const titles: string[] = Array.isArray(ad.ad_creative_link_titles)
        ? ad.ad_creative_link_titles
        : [];
      const descriptions: string[] = Array.isArray(
        ad.ad_creative_link_descriptions,
      )
        ? ad.ad_creative_link_descriptions
        : [];

      const content = [...bodies, ...descriptions].filter(Boolean).join('\n\n').trim();
      if (!content && !titles[0]) continue;

      const publishedRaw = ad.ad_delivery_start_time || ad.ad_creation_time;
      const publishedAt = publishedRaw ? new Date(publishedRaw) : null;

      items.push({
        externalId: `ad_${ad.id}`,
        platform: 'facebook',
        canonicalUrl:
          ad.ad_snapshot_url ||
          `https://www.facebook.com/ads/library/?id=${ad.id}`,
        authorName: ad.page_name || pageId || null,
        authorUrl: ad.page_id
          ? `https://www.facebook.com/${ad.page_id}`
          : null,
        title: titles[0] || content.slice(0, 120),
        content: content || titles[0],
        mediaUrls: [],
        publishedAt:
          publishedAt && !Number.isNaN(publishedAt.getTime())
            ? publishedAt
            : null,
        metrics: null,
        rawMetadata: {
          sourceKind: 'meta_ad_library',
          graphVersion: META_GRAPH_VERSION,
          publisherPlatforms: ad.publisher_platforms || [],
        },
      });
    }

    return { items, authStatus: 'CONNECTED' };
  }
}
