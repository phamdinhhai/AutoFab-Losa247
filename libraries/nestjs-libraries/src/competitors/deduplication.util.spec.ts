import { describe, expect, it } from 'vitest';
import {
  canonicalizeUrl,
  computeContentHash,
  computeUrlHash,
  parseStructuredCsv,
} from './deduplication.util';

describe('deduplication.util', () => {
  it('strips tracking parameters (fbclid, utm_*, mibextid) and trailing slashes', () => {
    const dirty =
      'HTTPS://www.Facebook.com/MyCompetitor/posts/123456/?utm_source=fb&fbclid=IwAR123&mibextid=abc&keep=1#top';
    const clean = 'https://www.facebook.com/MyCompetitor/posts/123456?keep=1';

    expect(canonicalizeUrl(dirty)).toBe(clean);
    expect(computeUrlHash(dirty)).toBe(computeUrlHash(clean));
  });

  it('produces identical content hashes despite whitespace, casing, or embedded URL differences', () => {
    const a = 'Khuyến mãi cuối tuần! Xem tại https://example.com/a?utm=1';
    const b = '  khuyến   mãi cuối tuần   xem tại https://other.test/xyz  ';
    expect(computeContentHash(a)).toBe(computeContentHash(b));
  });

  it('parses RFC-4180 CSV with quoted commas and Vietnamese text', () => {
    const csv = [
      'authorName,url,title,content,likes,comments,shares',
      '"Page Đối Thủ A","https://facebook.com/a/posts/1","Mở bán mới","Nội dung hay, có dấu phẩy và ""ngoặc kép""",150,24,12',
    ].join('\n');

    const rows = parseStructuredCsv(csv);
    expect(rows).toHaveLength(1);
    expect(rows[0].authorname).toBe('Page Đối Thủ A');
    expect(rows[0].content).toBe('Nội dung hay, có dấu phẩy và "ngoặc kép"');
    expect(rows[0].likes).toBe('150');
  });
});
