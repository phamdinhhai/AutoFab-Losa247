import { safeFetch } from '@postmill-ai/nestjs-libraries/dtos/webhooks/safe.fetch';
import type {
  AdapterFetchContext,
  AdapterFetchResult,
  CompetitorAcquisitionAdapter,
  NormalizedCompetitorItem,
} from '../acquisition-adapter.interface';

const META_GRAPH_VERSION = process.env.META_GRAPH_API_VERSION || 'v25.0';

function parseFacebookPageIdentifier(
  externalSourceId?: string | null,
  sourceUrl?: string | null,
): string | null {
  if (externalSourceId && externalSourceId.trim()) {
    return externalSourceId.trim();
  }
  if (!sourceUrl) return null;
  try {
    const parsed = new URL(sourceUrl);
    const segments = parsed.pathname.split('/').filter(Boolean);
    if (segments.length === 0) return null;
    if (segments[0] === 'profile.php') {
      return parsed.searchParams.get('id');
    }
    return segments[0];
  } catch {
    return null;
  }
}

export class FacebookGraphApiAdapter implements CompetitorAcquisitionAdapter {
  readonly capability = {
    adapterType: 'FACEBOOK_GRAPH_API' as const,
    label: 'Facebook Page (Official Meta Graph API)',
    description:
      'Collects posts and engagement counts via Meta Graph API (v25.0+) for managed Pages or Pages authorized under approved Meta Page Public Content Access (PPCA).',
    supportedPlatforms: ['facebook'] as const as any,
    authMode: 'oauth_or_token' as const,
    supportsAutomatedSync: true,
    requiresCredentials: true,
    complianceNote:
      'Requires a valid per-org encrypted Meta Page/App access token with pages_read_engagement or approved Page Public Content Access. Never bypasses Meta auth or rate limits.',
  };

  async fetchItems(context: AdapterFetchContext): Promise<AdapterFetchResult> {
    if (!context.decryptedAccessToken) {
      return {
        items: [],
        authStatus: 'REVOKED',
        warning:
          'No Meta Graph API access token configured for this source. Reconnect or provide an authorized token.',
      };
    }

    const pageId = parseFacebookPageIdentifier(
      context.externalSourceId,
      context.sourceUrl,
    );
    if (!pageId) {
      throw new Error(
        'Facebook Graph API source requires externalSourceId (Page ID/username) or a Facebook Page URL',
      );
    }

    const fields = [
      'id',
      'message',
      'story',
      'permalink_url',
      'created_time',
      'full_picture',
      'shares',
      'likes.summary(true).limit(0)',
      'comments.summary(true).limit(0)',
      'from{name,id}',
    ].join(',');

    const url = new URL(
      `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(pageId)}/posts`,
    );
    url.searchParams.set('fields', fields);
    url.searchParams.set('limit', '25');
    url.searchParams.set('access_token', context.decryptedAccessToken);

    const res = await safeFetch(url.toString(), {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    const payload = (await res.json().catch(() => ({}))) as any;

    if (!res.ok || payload?.error) {
      const fbError = payload?.error;
      const code = fbError?.code;
      const subcode = fbError?.error_subcode;
      const message =
        fbError?.message || `Meta Graph API returned HTTP ${res.status}`;

      // Code 190 = OAuthException (expired/invalid/revoked access token)
      if (code === 190 || res.status === 401) {
        const isRevoked = subcode === 458 || subcode === 460;
        return {
          items: [],
          authStatus: isRevoked ? 'REVOKED' : 'EXPIRED',
          warning: `Meta token ${isRevoked ? 'revoked' : 'expired or invalid'}: ${message}`,
        };
      }

      // Code 10 / 200 = Missing permission (e.g. Page Public Content Access not granted)
      if (code === 10 || code === 200 || res.status === 403) {
        return {
          items: [],
          authStatus: 'ERROR',
          warning: `Meta permission denied (code ${code ?? res.status}): ${message}. For non-owned competitor Pages, use the Browser Extension Clipper or Manual Import.`,
        };
      }

      throw new Error(`Meta Graph API error: ${message}`);
    }

    const rawPosts = Array.isArray(payload?.data) ? payload.data : [];
    const items: NormalizedCompetitorItem[] = [];

    for (const post of rawPosts) {
      const text = (post.message || post.story || '').trim();
      if (!text) continue;

      const mediaUrls: string[] = [];
      if (
        typeof post.full_picture === 'string' &&
        /^https?:\/\//i.test(post.full_picture)
      ) {
        mediaUrls.push(post.full_picture);
      }

      const publishedAt = post.created_time
        ? new Date(post.created_time)
        : null;

      items.push({
        externalId: String(post.id),
        platform: 'facebook',
        canonicalUrl:
          post.permalink_url || `https://www.facebook.com/${post.id}`,
        authorName: post.from?.name || pageId,
        authorUrl: post.from?.id
          ? `https://www.facebook.com/${post.from.id}`
          : context.sourceUrl || null,
        title: text.slice(0, 120),
        content: text,
        mediaUrls,
        publishedAt:
          publishedAt && !Number.isNaN(publishedAt.getTime())
            ? publishedAt
            : null,
        metrics: {
          likes:
            typeof post.likes?.summary?.total_count === 'number'
              ? post.likes.summary.total_count
              : undefined,
          comments:
            typeof post.comments?.summary?.total_count === 'number'
              ? post.comments.summary.total_count
              : undefined,
          shares:
            typeof post.shares?.count === 'number'
              ? post.shares.count
              : undefined,
        },
        rawMetadata: {
          graphVersion: META_GRAPH_VERSION,
          pageId,
        },
      });
    }

    return { items, authStatus: 'CONNECTED' };
  }
}
