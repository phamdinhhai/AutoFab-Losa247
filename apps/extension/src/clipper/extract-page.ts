export interface ExtractedClipPayload {
  url: string;
  platform: 'facebook' | 'instagram' | 'youtube' | 'tiktok' | 'web';
  externalId?: string;
  authorName?: string;
  authorUrl?: string;
  title?: string;
  content: string;
  mediaUrls: string[];
  publishedAt?: string;
  metrics?: {
    likes?: number;
    comments?: number;
    shares?: number;
  };
  clipperVersion: string;
}

export function parseCompactMetric(raw?: string | null): number | undefined {
  if (!raw) return undefined;
  const cleaned = raw.trim().replace(/\s+/g, '');
  const match = cleaned.match(/(\d+(?:[.,]\d+)?)\s*([kKmMbB])?/);
  if (!match) return undefined;
  const num = Number.parseFloat(match[1].replace(',', '.'));
  if (!Number.isFinite(num)) return undefined;
  const suffix = (match[2] || '').toLowerCase();
  if (suffix === 'k') return Math.round(num * 1000);
  if (suffix === 'm') return Math.round(num * 1_000_000);
  if (suffix === 'b') return Math.round(num * 1_000_000_000);
  return Math.round(num);
}

export function detectPlatformFromUrl(
  url: string,
): ExtractedClipPayload['platform'] {
  if (/facebook\.com|fb\.watch/i.test(url)) return 'facebook';
  if (/instagram\.com/i.test(url)) return 'instagram';
  if (/youtube\.com|youtu\.be/i.test(url)) return 'youtube';
  if (/tiktok\.com/i.test(url)) return 'tiktok';
  return 'web';
}

export function extractFacebookPostId(url: string): string | undefined {
  const patterns = [
    /\/posts\/([^/?#]+)/i,
    /\/videos\/(\d+)/i,
    /\/reel\/(\d+)/i,
    /[?&]story_fbid=([^&]+)/i,
    /\/permalink\/(\d+)/i,
    /pfbid[0-9a-zA-Z]+/,
  ];
  for (const re of patterns) {
    const m = url.match(re);
    if (m) return m[1] || m[0];
  }
  return undefined;
}

/**
 * Pure DOM extractor executed strictly on user-initiated click inside the active tab.
 * Uses only the visible DOM of the active page (never accesses cookies or passwords).
 */
export function extractActivePageClip(doc: Document, pageUrl: string): ExtractedClipPayload {
  const platform = detectPlatformFromUrl(pageUrl);
  const getMeta = (key: string): string | undefined => {
    const el =
      doc.querySelector(`meta[property="${key}"]`) ||
      doc.querySelector(`meta[name="${key}"]`);
    const content = el?.getAttribute('content')?.trim();
    return content || undefined;
  };

  const selectedText =
    typeof doc.getSelection === 'function'
      ? doc.getSelection()?.toString()?.trim()
      : '';

  let authorName =
    getMeta('author') ||
    getMeta('article:author') ||
    getMeta('og:site_name');
  let authorUrl: string | undefined;
  let content = selectedText || '';
  const mediaUrls: string[] = [];
  const metrics: { likes?: number; comments?: number; shares?: number } = {};

  if (platform === 'facebook') {
    const authorEl =
      doc.querySelector('h1') ||
      doc.querySelector('[role="article"] strong a') ||
      doc.querySelector('[role="article"] h2 a, [role="article"] h3 a');
    if (authorEl?.textContent?.trim()) {
      authorName = authorEl.textContent.trim();
    }
    if (authorEl instanceof HTMLAnchorElement && authorEl.href) {
      authorUrl = authorEl.href;
    }

    if (!content) {
      const fbMessageNodes = Array.from(
        doc.querySelectorAll(
          '[data-ad-preview="message"], [data-ad-comet-preview="message"], [role="article"] div[dir="auto"]',
        ),
      );
      const uniqueBlocks = new Set<string>();
      for (const node of fbMessageNodes) {
        const text = node.textContent?.trim();
        if (text && text.length >= 20) {
          uniqueBlocks.add(text);
        }
      }
      if (uniqueBlocks.size > 0) {
        content = Array.from(uniqueBlocks).slice(0, 6).join('\n\n');
      }
    }

    const articleImgs = Array.from(
      doc.querySelectorAll('[role="article"] img[src^="https://"]'),
    ) as HTMLImageElement[];
    for (const img of articleImgs) {
      if (
        img.src &&
        !img.src.includes('emoji.php') &&
        !img.src.includes('static.xx.fbcdn.net/images/emoji')
      ) {
        mediaUrls.push(img.src);
      }
    }

    const ariaNodes = Array.from(doc.querySelectorAll('[role="article"] [aria-label]'));
    for (const node of ariaNodes) {
      const label = node.getAttribute('aria-label') || '';
      if (/like|reaction|cảm xúc|thích/i.test(label) && metrics.likes === undefined) {
        metrics.likes = parseCompactMetric(label);
      } else if (/comment|bình luận/i.test(label) && metrics.comments === undefined) {
        metrics.comments = parseCompactMetric(label);
      } else if (/share|chia sẻ/i.test(label) && metrics.shares === undefined) {
        metrics.shares = parseCompactMetric(label);
      }
    }
  }

  if (!content) {
    const mainEl = doc.querySelector('article') || doc.querySelector('main');
    const ogDesc = getMeta('og:description') || getMeta('description') || '';
    const mainText = mainEl?.textContent?.replace(/\s+/g, ' ').trim() || '';
    content = [ogDesc, mainText].filter(Boolean).join('\n\n').slice(0, 8000);
  }

  const ogImage = getMeta('og:image');
  if (ogImage && /^https?:\/\//i.test(ogImage)) {
    mediaUrls.unshift(ogImage);
  }

  const title = getMeta('og:title') || doc.title?.trim() || content.slice(0, 120);
  const publishedAt =
    getMeta('article:published_time') || getMeta('og:updated_time');

  return {
    url: getMeta('og:url') || pageUrl,
    platform,
    externalId:
      platform === 'facebook' ? extractFacebookPostId(pageUrl) : undefined,
    authorName,
    authorUrl,
    title,
    content: content.trim(),
    mediaUrls: Array.from(new Set(mediaUrls)).slice(0, 10),
    publishedAt,
    metrics:
      metrics.likes !== undefined ||
      metrics.comments !== undefined ||
      metrics.shares !== undefined
        ? metrics
        : undefined,
    clipperVersion: '2.1.0',
  };
}
