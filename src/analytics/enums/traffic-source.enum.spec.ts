import { describe, expect, it } from 'vitest';
import {
  resolveTrafficSource,
  TrafficSource,
} from './traffic-source.enum.js';

describe('resolveTrafficSource', () => {
  it('prioritizes utm_source aliases for major social platforms', () => {
    expect(resolveTrafficSource('facebook')).toBe(TrafficSource.FACEBOOK);
    expect(resolveTrafficSource('fb')).toBe(TrafficSource.FACEBOOK);
    expect(resolveTrafficSource('TikTok')).toBe(TrafficSource.TIKTOK);
    expect(resolveTrafficSource('ig')).toBe(TrafficSource.INSTAGRAM);
    expect(resolveTrafficSource('youtube')).toBe(TrafficSource.YOUTUBE);
    expect(resolveTrafficSource('zalo')).toBe(TrafficSource.ZALO);
    expect(resolveTrafficSource('google')).toBe(TrafficSource.GOOGLE);
    expect(resolveTrafficSource('newsletter')).toBe(TrafficSource.OTHER);
  });

  it('falls back to referrer host when utm_source is absent', () => {
    expect(
      resolveTrafficSource(undefined, 'https://l.facebook.com/l.php?u=test'),
    ).toBe(TrafficSource.FACEBOOK);
    expect(
      resolveTrafficSource(undefined, 'https://www.tiktok.com/@dgt'),
    ).toBe(TrafficSource.TIKTOK);
    expect(
      resolveTrafficSource(undefined, 'https://zalo.me/g/abc123'),
    ).toBe(TrafficSource.ZALO);
    expect(
      resolveTrafficSource(undefined, 'https://www.google.com.vn/'),
    ).toBe(TrafficSource.GOOGLE);
    expect(resolveTrafficSource(undefined, 'https://example.org')).toBe(
      TrafficSource.OTHER,
    );
    expect(resolveTrafficSource(undefined, '')).toBe(TrafficSource.DIRECT);
  });
});
