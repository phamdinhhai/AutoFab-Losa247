import { createHash } from 'crypto';

const TRACKING_QUERY_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'ref',
  'ref_src',
  'ref_url',
  'mibextid',
  '__cft__[0]',
  '__tn__',
  'rdid',
  'share_url',
]);

/**
 * Normalizes a competitor content URL for deterministic deduplication:
 * strips tracking query parameters (`utm_*`, `fbclid`, `mibextid`, etc.),
 * lowercases scheme + host, removes hash fragments and trailing slashes.
 */
export function canonicalizeUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }

    parsed.hash = '';
    parsed.hostname = parsed.hostname.toLowerCase();

    const keptParams: [string, string][] = [];
    parsed.searchParams.forEach((value, key) => {
      const lowerKey = key.toLowerCase();
      if (lowerKey.startsWith('utm_')) return;
      if (lowerKey.startsWith('__cft__')) return;
      if (TRACKING_QUERY_PARAMS.has(lowerKey)) return;
      keptParams.push([key, value]);
    });

    keptParams.sort(([a], [b]) => a.localeCompare(b));
    parsed.search = '';
    for (const [k, v] of keptParams) {
      parsed.searchParams.append(k, v);
    }

    if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
      parsed.pathname = parsed.pathname.replace(/\/+$/, '');
    }

    return parsed.toString();
  } catch {
    return null;
  }
}

export function computeUrlHash(rawUrl?: string | null): string | null {
  const canonical = canonicalizeUrl(rawUrl);
  if (!canonical) return null;
  return createHash('sha256').update(canonical).digest('hex');
}

/**
 * Normalizes competitor post text (lowercase, strip URLs/whitespace/punctuation noise)
 * and produces a deterministic SHA-256 fingerprint for duplicate detection.
 */
export function computeContentHash(content: string, title?: string | null): string {
  const combined = `${title || ''}\n${content || ''}`
    .normalize('NFKC')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');

  return createHash('sha256').update(combined || content.trim()).digest('hex');
}

/**
 * Lightweight RFC-4180-compatible CSV parser for structured competitor imports.
 * Supported headers (case-insensitive):
 *   content, title, url, author / authorName, authorUrl, platform, externalId,
 *   publishedAt, likes, comments, shares, views, mediaUrls (pipe or comma separated), language.
 */
export function parseStructuredCsv(csvText: string): Record<string, string>[] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const normalized = csvText.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          currentField += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField.trim());
    if (currentRow.some((cell) => cell.length > 0)) {
      rows.push(currentRow);
    }
  }

  if (rows.length < 2) return [];

  const headers = rows[0].map((h) => h.trim().toLowerCase());
  const records: Record<string, string>[] = [];

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    const obj: Record<string, string> = {};
    for (let c = 0; c < headers.length; c++) {
      if (!headers[c]) continue;
      obj[headers[c]] = row[c] ?? '';
    }
    records.push(obj);
  }

  return records;
}
