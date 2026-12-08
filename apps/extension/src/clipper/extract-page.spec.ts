import { describe, expect, it } from 'vitest';
import {
  detectPlatformFromUrl,
  extractFacebookPostId,
  parseCompactMetric,
} from './extract-page';

describe('Postmill Competitor Clipper extractor', () => {
  it('parses compact engagement counts including K/M suffixes and Vietnamese commas', () => {
    expect(parseCompactMetric('1.2K likes')).toBe(1200);
    expect(parseCompactMetric('2,5K bình luận')).toBe(2500);
    expect(parseCompactMetric('3.4M')).toBe(3400000);
    expect(parseCompactMetric('42 shares')).toBe(42);
  });

  it('detects platform and extracts Facebook post identifiers', () => {
    expect(detectPlatformFromUrl('https://www.facebook.com/brand/posts/pfbid02abc123')).toBe('facebook');
    expect(extractFacebookPostId('https://www.facebook.com/brand/posts/pfbid02abc123')).toBe('pfbid02abc123');
    expect(extractFacebookPostId('https://www.facebook.com/reel/9876543210/')).toBe('9876543210');
    expect(detectPlatformFromUrl('https://blog.example.com/article')).toBe('web');
  });
});
