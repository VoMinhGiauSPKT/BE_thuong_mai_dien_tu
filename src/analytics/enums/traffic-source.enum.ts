export enum TrafficSource {
  FACEBOOK = 'FACEBOOK',
  TIKTOK = 'TIKTOK',
  INSTAGRAM = 'INSTAGRAM',
  YOUTUBE = 'YOUTUBE',
  ZALO = 'ZALO',
  GOOGLE = 'GOOGLE',
  DIRECT = 'DIRECT',
  OTHER = 'OTHER',
}

const UTM_SOURCE_MATCHERS: Array<{
  pattern: RegExp;
  source: TrafficSource;
}> = [
  { pattern: /^(fb|facebook|meta|messenger)$/, source: TrafficSource.FACEBOOK },
  { pattern: /^(tt|tiktok|douyin)$/, source: TrafficSource.TIKTOK },
  { pattern: /^(ig|insta|instagram)$/, source: TrafficSource.INSTAGRAM },
  { pattern: /^(yt|youtube)$/, source: TrafficSource.YOUTUBE },
  { pattern: /^(zalo|zalo_oa|zalooa)$/, source: TrafficSource.ZALO },
  { pattern: /^(gg|google|google_ads|gads)$/, source: TrafficSource.GOOGLE },
  { pattern: /^(direct|none)$/, source: TrafficSource.DIRECT },
];

const REFERRER_HOST_MATCHERS: Array<{
  pattern: RegExp;
  source: TrafficSource;
}> = [
  {
    pattern: /(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/,
    source: TrafficSource.FACEBOOK,
  },
  {
    pattern: /(^|\.)(tiktok\.com|tiktokv\.com)$/,
    source: TrafficSource.TIKTOK,
  },
  {
    pattern: /(^|\.)(instagram\.com|instagr\.am)$/,
    source: TrafficSource.INSTAGRAM,
  },
  {
    pattern: /(^|\.)(youtube\.com|youtu\.be)$/,
    source: TrafficSource.YOUTUBE,
  },
  {
    pattern: /(^|\.)(zalo\.me|zalo\.vn|zaloapp\.com)$/,
    source: TrafficSource.ZALO,
  },
  {
    pattern: /(^|\.)google\.[a-z.]+$/,
    source: TrafficSource.GOOGLE,
  },
];

export function resolveTrafficSource(
  utmSource?: string | null,
  referrer?: string | null,
): TrafficSource {
  const normalizedUtm = utmSource?.trim().toLowerCase();
  if (normalizedUtm) {
    for (const matcher of UTM_SOURCE_MATCHERS) {
      if (matcher.pattern.test(normalizedUtm)) {
        return matcher.source;
      }
    }
    if (normalizedUtm.includes('facebook') || normalizedUtm.includes('fb')) {
      return TrafficSource.FACEBOOK;
    }
    if (normalizedUtm.includes('tiktok')) {
      return TrafficSource.TIKTOK;
    }
    if (normalizedUtm.includes('instagram') || normalizedUtm.includes('insta')) {
      return TrafficSource.INSTAGRAM;
    }
    if (normalizedUtm.includes('youtube')) {
      return TrafficSource.YOUTUBE;
    }
    if (normalizedUtm.includes('zalo')) {
      return TrafficSource.ZALO;
    }
    if (normalizedUtm.includes('google')) {
      return TrafficSource.GOOGLE;
    }
    return TrafficSource.OTHER;
  }

  const trimmedReferrer = referrer?.trim();
  if (!trimmedReferrer) {
    return TrafficSource.DIRECT;
  }

  try {
    const hostname = new URL(trimmedReferrer).hostname.toLowerCase();
    for (const matcher of REFERRER_HOST_MATCHERS) {
      if (matcher.pattern.test(hostname)) {
        return matcher.source;
      }
    }
    return TrafficSource.OTHER;
  } catch {
    return TrafficSource.DIRECT;
  }
}
