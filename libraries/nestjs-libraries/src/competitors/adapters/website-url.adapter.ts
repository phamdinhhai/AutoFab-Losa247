import { safeFetch } from '@postmill-ai/nestjs-libraries/dtos/webhooks/safe.fetch';
import type {
  AdapterFetchContext,
  AdapterFetchResult,
  CompetitorAcquisitionAdapter,
  NormalizedCompetitorItem,
} from '../acquisition-adapter.interface';

function extractMetaTag(html: string, nameOrProp: string): string | null {
  const escaped = nameOrProp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern1 = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["']`,
    'i',
  );
  const pattern2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["']`,
    'i',
  );
  const m = pattern1.exec(html) || pattern2.exec(html);
  return m?.[1]?.trim() || null;
}

function extractTitle(html: string): string | null {
  const ogTitle = extractMetaTag(html, 'og:title');
  if (ogTitle) return ogTitle;
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return match?.[1]?.replace(/\s+/g, ' ').trim() || null;
}

function extractReadableText(html: string): string {
  const articleMatch = /<article[^>]*>([\s\S]*?)<\/article>/i.exec(html);
  const mainMatch = /<main[^>]*>([\s\S]*?)<\/main>/i.exec(html);
  const bodyMatch = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(html);
  const slice = articleMatch?.[1] || mainMatch?.[1] || bodyMatch?.[1] || html;

  return slice
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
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

export class WebsiteUrlAdapter implements CompetitorAcquisitionAdapter {
  readonly capability = {
    adapterType: 'WEBSITE_URL' as const,
    label: 'Public Website / Article Extractor',
    description:
      'Extracts structured metadata (OpenGraph, title, author, lead image) and readable body text from an authorized public web page or blog URL.',
    supportedPlatforms: ['web', 'other'] as const as any,
    authMode: 'none' as const,
    supportsAutomatedSync: true,
    requiresCredentials: false,
    complianceNote:
      'Public HTTP GET through SSRF-protected safeFetch; no login-wall or anti-bot bypass.',
  };

  async fetchItems(context: AdapterFetchContext): Promise<AdapterFetchResult> {
    if (!context.sourceUrl) {
      throw new Error('WEBSITE_URL source requires a valid sourceUrl');
    }

    const res = await safeFetch(context.sourceUrl, {
      method: 'GET',
      headers: {
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'User-Agent': 'Postmill-Competitor-Collector/1.0',
      },
    });

    if (!res.ok) {
      throw new Error(`Website fetch failed with HTTP ${res.status}`);
    }

    const html = await res.text();
    const title = extractTitle(html);
    const description =
      extractMetaTag(html, 'og:description') ||
      extractMetaTag(html, 'description');
    const author =
      extractMetaTag(html, 'author') ||
      extractMetaTag(html, 'article:author') ||
      extractMetaTag(html, 'og:site_name');
    const image =
      extractMetaTag(html, 'og:image') ||
      extractMetaTag(html, 'twitter:image');
    const canonical =
      extractMetaTag(html, 'og:url') || context.sourceUrl;
    const publishedStr =
      extractMetaTag(html, 'article:published_time') ||
      extractMetaTag(html, 'og:updated_time');

    const bodyText = extractReadableText(html);
    const content = [description, bodyText]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 10000);

    if (!content && !title) {
      return {
        items: [],
        authStatus: 'NONE',
        warning: 'No readable content could be extracted from the target URL',
      };
    }

    const publishedAt = publishedStr ? new Date(publishedStr) : null;
    const item: NormalizedCompetitorItem = {
      externalId: canonical,
      platform: context.platform || 'web',
      canonicalUrl: canonical,
      authorName: author,
      title,
      content: content || title || '',
      mediaUrls: image && /^https?:\/\//i.test(image) ? [image] : [],
      publishedAt:
        publishedAt && !Number.isNaN(publishedAt.getTime())
          ? publishedAt
          : null,
      metrics: null,
      rawMetadata: { extractedFrom: 'html_opengraph' },
    };

    return { items: [item], authStatus: 'NONE' };
  }
}
