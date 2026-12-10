import Parser from 'rss-parser';
import { safeFetch } from '@postmill-ai/nestjs-libraries/dtos/webhooks/safe.fetch';
import type {
  AdapterFetchContext,
  AdapterFetchResult,
  CompetitorAcquisitionAdapter,
  NormalizedCompetitorItem,
} from '../acquisition-adapter.interface';

function stripHtmlTags(input?: string | null): string {
  if (!input) return '';
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractImageUrlsFromHtml(html?: string | null): string[] {
  if (!html) return [];
  const urls: string[] = [];
  const regex = /<img[^>]+src=["']([^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html)) !== null) {
    const candidate = match[1]?.trim();
    if (candidate && /^https?:\/\//i.test(candidate)) {
      urls.push(candidate);
    }
  }
  return Array.from(new Set(urls)).slice(0, 10);
}

export class RssFeedAdapter implements CompetitorAcquisitionAdapter {
  readonly capability = {
    adapterType: 'RSS_FEED' as const,
    label: 'RSS / Atom Feed (incl. Self-Hosted RSSHub / RSS-Bridge)',
    description:
      'Collects competitor articles and social feeds from any authorized RSS/Atom URL, including blogs, newsrooms, YouTube channel feeds, or self-hosted RSSHub/RSS-Bridge instances.',
    supportedPlatforms: ['web', 'facebook', 'youtube', 'instagram', 'other'] as const as any,
    authMode: 'none' as const,
    supportsAutomatedSync: true,
    requiresCredentials: false,
    complianceNote:
      'Fetches public or operator-authorized feeds via SSRF-protected safeFetch.',
  };

  async fetchItems(context: AdapterFetchContext): Promise<AdapterFetchResult> {
    if (!context.sourceUrl) {
      throw new Error('RSS_FEED source requires a valid sourceUrl');
    }

    const res = await safeFetch(context.sourceUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
        'User-Agent': 'Postmill-Competitor-Collector/1.0',
      },
    });

    if (!res.ok) {
      throw new Error(`Feed fetch failed with HTTP ${res.status}`);
    }

    const xml = await res.text();
    const parser = new Parser({
      customFields: {
        item: [
          ['media:content', 'mediaContent', { keepArray: true }],
          ['media:thumbnail', 'mediaThumbnail', { keepArray: true }],
        ],
      },
    });

    const feed = await parser.parseString(xml);
    const items: NormalizedCompetitorItem[] = [];

    for (const entry of (feed.items || []).slice(0, 30)) {
      const rawHtml =
        (entry as any)['content:encoded'] ||
        entry.content ||
        entry.summary ||
        '';
      const plainContent =
        stripHtmlTags(entry.contentSnippet || rawHtml) ||
        stripHtmlTags(entry.title || '');
      if (!plainContent) continue;

      const mediaUrls: string[] = [];
      if (entry.enclosure?.url && /^https?:\/\//i.test(entry.enclosure.url)) {
        mediaUrls.push(entry.enclosure.url);
      }
      const mediaContent = (entry as any).mediaContent;
      if (Array.isArray(mediaContent)) {
        for (const m of mediaContent) {
          const url = m?.$?.url;
          if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
            mediaUrls.push(url);
          }
        }
      }
      const mediaThumb = (entry as any).mediaThumbnail;
      if (Array.isArray(mediaThumb)) {
        for (const m of mediaThumb) {
          const url = m?.$?.url;
          if (typeof url === 'string' && /^https?:\/\//i.test(url)) {
            mediaUrls.push(url);
          }
        }
      }
      mediaUrls.push(...extractImageUrlsFromHtml(rawHtml));

      const publishedAt = entry.isoDate
        ? new Date(entry.isoDate)
        : entry.pubDate
          ? new Date(entry.pubDate)
          : null;

      const atomId: unknown = Reflect.get(entry, 'id');
      items.push({
        externalId: entry.guid || (typeof atomId === 'string' ? atomId : null) || entry.link || null,
        platform: context.platform || 'web',
        canonicalUrl: entry.link || null,
        authorName: entry.creator || (entry as any).author || feed.title || null,
        authorUrl: feed.link || null,
        title: entry.title?.trim() || null,
        content: plainContent.slice(0, 10000),
        mediaUrls: Array.from(new Set(mediaUrls)).slice(0, 10),
        publishedAt:
          publishedAt && !Number.isNaN(publishedAt.getTime())
            ? publishedAt
            : null,
        metrics: null,
        rawMetadata: {
          feedTitle: feed.title,
          categories: entry.categories || [],
        },
      });
    }

    return { items, authStatus: 'NONE' };
  }
}
