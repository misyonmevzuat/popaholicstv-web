import React, { useEffect, useMemo, useRef, useState } from 'react';
import Hls from 'hls.js';
import { ExternalLink, Film } from 'lucide-react';
import type { VideoItem } from '../types';
import {
  detectVideoPlatform,
  isSafeHttpUrl,
  PLATFORM_LABELS,
  resolveTwitchEmbedUrl,
} from '../utils/videoPlatform';

interface UniversalVideoPlayerProps {
  video: VideoItem;
  active: boolean;
  onEnded?: () => void;
  onError?: () => void;
}

export const UniversalVideoPlayer: React.FC<UniversalVideoPlayerProps> = ({
  video,
  active,
  onEnded,
  onError,
}) => {
  const platform = detectVideoPlatform(video);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [mediaError, setMediaError] = useState(false);

  const rawEmbedOrSource = useMemo(() => {
    const candidate = (video.embedUrl || video.sourceUrl || '').trim();
    if (!candidate || !isSafeHttpUrl(candidate)) return '';
    if (platform === 'twitch') {
      return resolveTwitchEmbedUrl(candidate);
    }
    return candidate;
  }, [platform, video.embedUrl, video.sourceUrl]);

  const isHlsStream = useMemo(() => {
    if (platform !== 'direct' || !rawEmbedOrSource) return false;
    try {
      const parsed = new URL(rawEmbedOrSource);
      return parsed.pathname.toLowerCase().endsWith('.m3u8');
    } catch {
      return /\.m3u8(\?|#|$)/i.test(rawEmbedOrSource);
    }
  }, [platform, rawEmbedOrSource]);

  useEffect(() => {
    setMediaError(false);
  }, [rawEmbedOrSource]);

  // Attach HLS.js for .m3u8 direct streams when native HLS isn't supported
  useEffect(() => {
    if (platform !== 'direct' || !rawEmbedOrSource) return;
    const videoEl = videoRef.current;
    if (!videoEl) return;

    let hls: Hls | null = null;

    if (isHlsStream) {
      if (videoEl.canPlayType('application/vnd.apple.mpegurl')) {
        videoEl.src = rawEmbedOrSource;
      } else if (Hls.isSupported()) {
        hls = new Hls({
          enableWorker: true,
          lowLatencyMode: true,
        });
        hls.loadSource(rawEmbedOrSource);
        hls.attachMedia(videoEl);
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal) {
            setMediaError(true);
            onError?.();
          }
        });
      } else {
        setMediaError(true);
      }
    }

    if (active) {
      const playPromise = videoEl.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          // Browser may block unmuted autoplay; controls remain visible
        });
      }
    } else {
      videoEl.pause();
    }

    return () => {
      if (hls) {
        hls.destroy();
      }
    };
  }, [active, isHlsStream, onError, platform, rawEmbedOrSource]);

  const safeExternalSource = isSafeHttpUrl(video.sourceUrl) ? video.sourceUrl : '';

  if (!rawEmbedOrSource || mediaError) {
    return (
      <div className="w-full h-full bg-zinc-900 text-zinc-200 flex flex-col items-center justify-center p-6 text-center gap-3">
        <Film className="w-8 h-8 text-zinc-400" aria-hidden="true" />
        <div className="space-y-1">
          <p className="text-sm font-semibold">{video.title}</p>
          <p className="text-xs text-zinc-400">
            Embedded {PLATFORM_LABELS[platform]} video preview is unavailable here.
          </p>
        </div>
        {safeExternalSource && (
          <a
            href={safeExternalSource}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[38px] px-4 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95"
          >
            <span>Watch on {PLATFORM_LABELS[platform]}</span>
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </a>
        )}
      </div>
    );
  }

  if (platform === 'direct') {
    const posterUrl = video.thumbnailUrl && isSafeHttpUrl(video.thumbnailUrl)
      ? video.thumbnailUrl
      : undefined;

    return (
      <video
        ref={videoRef}
        src={isHlsStream ? undefined : rawEmbedOrSource}
        poster={posterUrl}
        controls
        autoPlay={active}
        playsInline
        preload="metadata"
        onEnded={() => onEnded?.()}
        onError={() => {
          setMediaError(true);
          onError?.();
        }}
        className="w-full h-full object-contain bg-black"
      />
    );
  }

  return (
    <iframe
      src={rawEmbedOrSource}
      title={video.title}
      className="w-full h-full border-0 bg-black"
      allow="autoplay; clipboard-write; encrypted-media; picture-in-picture; web-share; fullscreen"
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups allow-popups-to-escape-sandbox allow-forms"
      referrerPolicy="strict-origin-when-cross-origin"
      allowFullScreen
    />
  );
};
