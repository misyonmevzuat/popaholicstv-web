import type { VideoPlatform } from '../types';

export interface ParsedVideoSource {
  platform: VideoPlatform;
  platformLabel: string;
  youtubeId: string;
  embedUrl: string;
  sourceUrl: string;
  thumbnailUrl: string;
  isShort: boolean;
}

export const SUPPORTED_NETWORK_BADGES: Array<{
  id: VideoPlatform;
  label: string;
}> = [
  { id: 'youtube', label: 'YouTube' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'twitter', label: 'X' },
  { id: 'reddit', label: 'Reddit' },
  { id: 'rumble', label: 'Rumble' },
  { id: 'pinterest', label: 'Pinterest' },
  { id: 'twitch', label: 'Twitch' },
  { id: 'vk', label: 'VK' },
  { id: 'vimeo', label: 'Vimeo' },
  { id: 'dailymotion', label: 'Dailymotion' },
  { id: 'direct', label: 'MP4' },
];

export const PLATFORM_LABELS: Record<VideoPlatform, string> = {
  youtube: 'YouTube',
  tiktok: 'TikTok',
  instagram: 'Instagram',
  facebook: 'Facebook',
  twitter: 'X / Twitter',
  reddit: 'Reddit',
  rumble: 'Rumble',
  pinterest: 'Pinterest',
  twitch: 'Twitch',
  vk: 'VK Video',
  vimeo: 'Vimeo',
  dailymotion: 'Dailymotion',
  direct: 'MP4 / Stream',
  iframe: 'Custom Embed',
};

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function extractIframeSrc(raw: string): string | null {
  const match = raw.match(/<iframe\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  const src = (match?.[1] || match?.[2] || match?.[3] || '').trim();
  if (!src) return null;
  const decoded = src
    .replace(/&amp;/gi, '&')
    .replace(/&#38;/g, '&');
  const normalized = decoded.startsWith('//') ? `https:${decoded}` : decoded;
  return isSafeHttpUrl(normalized) ? normalized : null;
}

export function parseUniversalVideoInput(rawInput: string): ParsedVideoSource | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // Bare 11-char YouTube ID
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return {
      platform: 'youtube',
      platformLabel: PLATFORM_LABELS.youtube,
      youtubeId: trimmed,
      embedUrl: `https://www.youtube.com/embed/${trimmed}`,
      sourceUrl: `https://www.youtube.com/watch?v=${trimmed}`,
      thumbnailUrl: `https://i.ytimg.com/vi/${trimmed}/hqdefault.jpg`,
      isShort: false,
    };
  }

  // Raw <iframe> embed code
  if (/<iframe\b/i.test(trimmed)) {
    const iframeSrc = extractIframeSrc(trimmed);
    if (!iframeSrc) return null;
    const inner = parseUniversalVideoUrl(iframeSrc);
    if (inner) return inner;
    return {
      platform: 'iframe',
      platformLabel: PLATFORM_LABELS.iframe,
      youtubeId: '',
      embedUrl: iframeSrc,
      sourceUrl: iframeSrc,
      thumbnailUrl: '',
      isShort: false,
    };
  }

  return parseUniversalVideoUrl(trimmed);
}

export function parseUniversalVideoUrl(rawUrl: string): ParsedVideoSource | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const candidate = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  if (!isSafeHttpUrl(candidate)) return null;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const pathname = parsed.pathname;
  const segments = pathname.split('/').filter(Boolean);

  // 1. YouTube
  if (host === 'youtu.be') {
    const id = segments[0] || '';
    if (/^[a-zA-Z0-9_-]{11}$/.test(id)) {
      return {
        platform: 'youtube',
        platformLabel: PLATFORM_LABELS.youtube,
        youtubeId: id,
        embedUrl: `https://www.youtube.com/embed/${id}`,
        sourceUrl: `https://www.youtube.com/watch?v=${id}`,
        thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        isShort: false,
      };
    }
  }
  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com'
  ) {
    const vParam = parsed.searchParams.get('v') || '';
    if (/^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
      return {
        platform: 'youtube',
        platformLabel: PLATFORM_LABELS.youtube,
        youtubeId: vParam,
        embedUrl: `https://www.youtube.com/embed/${vParam}`,
        sourceUrl: `https://www.youtube.com/watch?v=${vParam}`,
        thumbnailUrl: `https://i.ytimg.com/vi/${vParam}/hqdefault.jpg`,
        isShort: false,
      };
    }
    if (
      segments.length >= 2 &&
      (segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'live') &&
      /^[a-zA-Z0-9_-]{11}$/.test(segments[1])
    ) {
      const id = segments[1];
      return {
        platform: 'youtube',
        platformLabel: PLATFORM_LABELS.youtube,
        youtubeId: id,
        embedUrl: `https://www.youtube.com/embed/${id}`,
        sourceUrl:
          segments[0] === 'shorts'
            ? `https://www.youtube.com/shorts/${id}`
            : `https://www.youtube.com/watch?v=${id}`,
        thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        isShort: segments[0] === 'shorts',
      };
    }
  }

  // 2. Direct Video Files (.mp4, .webm, .m3u8, .mov, .ogg)
  if (/\.(mp4|webm|m3u8|mov|ogg)$/i.test(pathname)) {
    return {
      platform: 'direct',
      platformLabel: PLATFORM_LABELS.direct,
      youtubeId: '',
      embedUrl: parsed.toString(),
      sourceUrl: parsed.toString(),
      thumbnailUrl: '',
      isShort: false,
    };
  }

  // 3. TikTok
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    const idMatch = pathname.match(/\/(?:video|v|embed\/v2|player\/v1)\/(\d{6,25})/);
    const videoId = idMatch?.[1] || '';
    return {
      platform: 'tiktok',
      platformLabel: PLATFORM_LABELS.tiktok,
      youtubeId: '',
      embedUrl: videoId
        ? `https://www.tiktok.com/embed/v2/${videoId}`
        : parsed.toString(),
      sourceUrl: parsed.toString(),
      thumbnailUrl: '',
      isShort: true,
    };
  }

  // 4. Instagram
  if (host === 'instagram.com' || host === 'instagr.am') {
    const igMatch = pathname.match(/^\/(reel|reels|p|tv)\/([a-zA-Z0-9_-]{4,40})/);
    if (igMatch) {
      const kind = igMatch[1] === 'reel' || igMatch[1] === 'reels' ? 'reel' : 'p';
      const code = igMatch[2];
      return {
        platform: 'instagram',
        platformLabel: PLATFORM_LABELS.instagram,
        youtubeId: '',
        embedUrl: `https://www.instagram.com/${kind}/${code}/embed/`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: kind === 'reel',
      };
    }
  }

  // 5. Facebook
  if (
    host === 'facebook.com' ||
    host === 'm.facebook.com' ||
    host === 'web.facebook.com' ||
    host === 'fb.watch'
  ) {
    const isPlugin = pathname.startsWith('/plugins/video.php');
    const embedUrl = isPlugin
      ? parsed.toString()
      : `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(
          parsed.toString()
        )}&show_text=false&autoplay=true`;
    return {
      platform: 'facebook',
      platformLabel: PLATFORM_LABELS.facebook,
      youtubeId: '',
      embedUrl,
      sourceUrl: parsed.toString(),
      thumbnailUrl: '',
      isShort: pathname.includes('/reel/'),
    };
  }

  // 6. Twitter / X
  if (host === 'twitter.com' || host === 'x.com' || host === 'platform.twitter.com') {
    const statusMatch = pathname.match(/\/status(?:es)?\/(\d{6,25})/);
    const qId = parsed.searchParams.get('id');
    const tweetId = statusMatch?.[1] || (qId && /^\d{6,25}$/.test(qId) ? qId : '');
    if (tweetId) {
      return {
        platform: 'twitter',
        platformLabel: PLATFORM_LABELS.twitter,
        youtubeId: '',
        embedUrl: `https://platform.twitter.com/embed/Tweet.html?id=${tweetId}&dnt=true`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
  }

  // 7. Reddit
  if (
    host === 'reddit.com' ||
    host === 'old.reddit.com' ||
    host === 'np.reddit.com' ||
    host === 'redditmedia.com' ||
    host === 'v.redd.it'
  ) {
    let embedUrl = parsed.toString();
    if (host === 'v.redd.it' && segments[0]) {
      embedUrl = `https://www.redditmedia.com/mediaembed/${segments[0]}`;
    } else if (host !== 'redditmedia.com') {
      const cleanPath = pathname.endsWith('/') ? pathname : `${pathname}/`;
      embedUrl = `https://www.redditmedia.com${cleanPath}?ref_source=embed&ref=share&embed=true`;
    }
    return {
      platform: 'reddit',
      platformLabel: PLATFORM_LABELS.reddit,
      youtubeId: '',
      embedUrl,
      sourceUrl: parsed.toString(),
      thumbnailUrl: '',
      isShort: false,
    };
  }

  // 8. Rumble
  if (host === 'rumble.com') {
    const embedMatch = pathname.match(/^\/embed\/([a-zA-Z0-9_-]+)/);
    return {
      platform: 'rumble',
      platformLabel: PLATFORM_LABELS.rumble,
      youtubeId: '',
      embedUrl: embedMatch
        ? `https://rumble.com/embed/${embedMatch[1]}/`
        : parsed.toString(),
      sourceUrl: parsed.toString(),
      thumbnailUrl: '',
      isShort: false,
    };
  }

  // 9. Pinterest
  if (host === 'pinterest.com' || /\.pinterest\.[a-z.]{2,}$/.test(host) || host === 'pin.it') {
    const pinMatch = pathname.match(/\/pin\/(\d{6,30})/);
    const qId = parsed.searchParams.get('id');
    const pinId = pinMatch?.[1] || (qId && /^\d{6,30}$/.test(qId) ? qId : '');
    return {
      platform: 'pinterest',
      platformLabel: PLATFORM_LABELS.pinterest,
      youtubeId: '',
      embedUrl: pinId
        ? `https://assets.pinterest.com/ext/embed.html?id=${pinId}`
        : parsed.toString(),
      sourceUrl: parsed.toString(),
      thumbnailUrl: '',
      isShort: true,
    };
  }

  // 10. Twitch
  if (host === 'twitch.tv' || host === 'clips.twitch.tv' || host === 'player.twitch.tv') {
    if (host === 'clips.twitch.tv') {
      const clipSlug = parsed.searchParams.get('clip') || segments[0] || '';
      if (clipSlug) {
        return {
          platform: 'twitch',
          platformLabel: PLATFORM_LABELS.twitch,
          youtubeId: '',
          embedUrl: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(clipSlug)}&autoplay=true`,
          sourceUrl: `https://clips.twitch.tv/${clipSlug}`,
          thumbnailUrl: '',
          isShort: false,
        };
      }
    }
    const clipIdx = segments.indexOf('clip');
    if (clipIdx >= 0 && segments[clipIdx + 1]) {
      const clipSlug = segments[clipIdx + 1];
      return {
        platform: 'twitch',
        platformLabel: PLATFORM_LABELS.twitch,
        youtubeId: '',
        embedUrl: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(clipSlug)}&autoplay=true`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
    if (segments[0] === 'videos' && segments[1] && /^\d+$/.test(segments[1])) {
      return {
        platform: 'twitch',
        platformLabel: PLATFORM_LABELS.twitch,
        youtubeId: '',
        embedUrl: `https://player.twitch.tv/?video=${segments[1]}&autoplay=true`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
    if (host === 'player.twitch.tv') {
      return {
        platform: 'twitch',
        platformLabel: PLATFORM_LABELS.twitch,
        youtubeId: '',
        embedUrl: parsed.toString(),
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
    if (segments[0]) {
      return {
        platform: 'twitch',
        platformLabel: PLATFORM_LABELS.twitch,
        youtubeId: '',
        embedUrl: `https://player.twitch.tv/?channel=${encodeURIComponent(segments[0])}&autoplay=true`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
  }

  // 11. VK Video
  if (host === 'vk.com' || host === 'vkvideo.ru' || host === 'm.vk.com') {
    if (pathname.startsWith('/video_ext.php')) {
      return {
        platform: 'vk',
        platformLabel: PLATFORM_LABELS.vk,
        youtubeId: '',
        embedUrl: parsed.toString(),
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
    const zParam = parsed.searchParams.get('z') || '';
    const vkMatch = pathname.match(/video(-?\d+)_(\d+)/) || zParam.match(/video(-?\d+)_(\d+)/);
    if (vkMatch) {
      return {
        platform: 'vk',
        platformLabel: PLATFORM_LABELS.vk,
        youtubeId: '',
        embedUrl: `https://vk.com/video_ext.php?oid=${vkMatch[1]}&id=${vkMatch[2]}&hd=2&autoplay=1`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
  }

  // 12. Vimeo
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const vimeoMatch = pathname.match(/\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d{5,15})/);
    if (vimeoMatch) {
      return {
        platform: 'vimeo',
        platformLabel: PLATFORM_LABELS.vimeo,
        youtubeId: '',
        embedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}?autoplay=1`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
  }

  // 13. Dailymotion
  if (host === 'dailymotion.com' || host === 'dai.ly' || host === 'geo.dailymotion.com') {
    let dmId = '';
    if (host === 'dai.ly' && segments[0]) {
      dmId = segments[0];
    } else {
      const dmMatch = pathname.match(/\/(?:embed\/)?video\/([a-zA-Z0-9]+)/);
      dmId = dmMatch?.[1] || '';
    }
    if (dmId) {
      return {
        platform: 'dailymotion',
        platformLabel: PLATFORM_LABELS.dailymotion,
        youtubeId: '',
        embedUrl: `https://www.dailymotion.com/embed/video/${dmId}?autoplay=1`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: `https://www.dailymotion.com/thumbnail/video/${dmId}`,
        isShort: false,
      };
    }
  }

  return null;
}

export function resolveTwitchEmbedUrl(rawEmbedUrl: string): string {
  try {
    const u = new URL(rawEmbedUrl);
    if (typeof window !== 'undefined' && window.location.hostname) {
      u.searchParams.delete('parent');
      u.searchParams.append('parent', window.location.hostname);
    }
    return u.toString();
  } catch {
    return rawEmbedUrl;
  }
}

export function detectVideoPlatform(video: {
  platform?: VideoPlatform;
  youtubeId?: string;
  embedUrl?: string;
  sourceUrl?: string;
}): VideoPlatform {
  if (video.platform) return video.platform;
  if (video.youtubeId && /^[a-zA-Z0-9_-]{11}$/.test(video.youtubeId)) return 'youtube';
  const parsed = parseUniversalVideoInput(video.embedUrl || video.sourceUrl || '');
  return parsed?.platform || 'youtube';
}
