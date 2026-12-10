import React, { useEffect, useRef, useState } from 'react';
import { Bookmark, Check, Eye, Film, Heart, Loader2, Play, Share2, Trash2, Volume2 } from 'lucide-react';
import { formatUSDate } from '../constants';
import type { VideoItem } from '../types';
import { detectVideoPlatform, isSafeHttpUrl, PLATFORM_LABELS } from '../utils/videoPlatform';
import { InlineYouTubePlayer } from './InlineYouTubePlayer';
import { UniversalVideoPlayer } from './UniversalVideoPlayer';

interface VideoCardProps {
  video: VideoItem;
  isPlaying: boolean;
  shouldPreload?: boolean;
  isLiked: boolean;
  isSaved: boolean;
  isAdmin?: boolean;
  colorIndex?: number;
  personalReason?: string;
  onPlay: (video: VideoItem) => void;
  onOpenSlug?: (video: VideoItem) => void;
  onEnded?: (video: VideoItem) => void;
  onToggleLike: (video: VideoItem) => void;
  onToggleSave: (video: VideoItem) => void;
  onAdminDelete?: (video: VideoItem) => Promise<void> | void;
  onUnavailable?: (videoId: string) => void;
}

const WARM_PASTEL_THEMES = [
  {
    panelBg: 'bg-[#FFE6D1] dark:bg-[#291E16]',
    cardBorder: 'border-[#D9772B] dark:border-[#DF8A43]',
    topBorder: 'border-t border-[#F4C9A4] dark:border-[#423022]',
    actionDivider: 'border-[#EAB98F]/70 dark:border-white/10',
  },
  {
    panelBg: 'bg-[#FFDCE4] dark:bg-[#2B1A20]',
    cardBorder: 'border-[#D64E74] dark:border-[#DE6B8A]',
    topBorder: 'border-t border-[#F4BAC7] dark:border-[#442831]',
    actionDivider: 'border-[#EAA6B6]/70 dark:border-white/10',
  },
  {
    panelBg: 'bg-[#FFF0C4] dark:bg-[#272315]',
    cardBorder: 'border-[#C9931B] dark:border-[#D9AA34]',
    topBorder: 'border-t border-[#EED794] dark:border-[#3F3821]',
    actionDivider: 'border-[#E2C67C]/70 dark:border-white/10',
  },
  {
    panelBg: 'bg-[#FFE0D5] dark:bg-[#2B1C18]',
    cardBorder: 'border-[#D95F3B] dark:border-[#E07A5B]',
    topBorder: 'border-t border-[#F4BFAE] dark:border-[#452C25]',
    actionDivider: 'border-[#EAAC98]/70 dark:border-white/10',
  },
  {
    panelBg: 'bg-[#ECE0FF] dark:bg-[#221B2E]',
    cardBorder: 'border-[#8A56DB] dark:border-[#A278E6]',
    topBorder: 'border-t border-[#D6C1F5] dark:border-[#362B4A]',
    actionDivider: 'border-[#C7AEEC]/70 dark:border-white/10',
  },
  {
    panelBg: 'bg-[#DCF2D9] dark:bg-[#19261B]',
    cardBorder: 'border-[#4D9E47] dark:border-[#66B560]',
    topBorder: 'border-t border-[#BCE0B7] dark:border-[#293E2C]',
    actionDivider: 'border-[#A7D3A1]/70 dark:border-white/10',
  },
  {
    panelBg: 'bg-[#F5E6D3] dark:bg-[#251F19]',
    cardBorder: 'border-[#A87740] dark:border-[#BF8F58]',
    topBorder: 'border-t border-[#E2CBB0] dark:border-[#3B3127]',
    actionDivider: 'border-[#D5BA9B]/70 dark:border-white/10',
  },
  {
    panelBg: 'bg-[#FFEBD2] dark:bg-[#292117]',
    cardBorder: 'border-[#D48224] dark:border-[#E09943]',
    topBorder: 'border-t border-[#F3D1A7] dark:border-[#423424]',
    actionDivider: 'border-[#E8BF8E]/70 dark:border-white/10',
  },
] as const;

function hashVideoIndex(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) % WARM_PASTEL_THEMES.length;
}

export const VideoCard: React.FC<VideoCardProps> = ({
  video,
  isPlaying,
  shouldPreload = false,
  isLiked,
  isSaved,
  isAdmin = false,
  colorIndex,
  personalReason,
  onPlay,
  onOpenSlug,
  onEnded,
  onToggleLike,
  onToggleSave,
  onAdminDelete,
  onUnavailable,
}) => {
  const [imgError, setImgError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [playerMuted, setPlayerMuted] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const cardRef = useRef<HTMLElement>(null);
  const unmuteRef = useRef<(() => void) | null>(null);
  const prevPlayingRef = useRef(isPlaying);
  const confirmTimerRef = useRef<number | null>(null);

  const platform = detectVideoPlatform(video);
  const isYouTube = platform === 'youtube' && Boolean(video.youtubeId);
  const platformLabel = PLATFORM_LABELS[platform];
  const cardTheme =
    WARM_PASTEL_THEMES[
      typeof colorIndex === 'number'
        ? Math.abs(colorIndex) % WARM_PASTEL_THEMES.length
        : hashVideoIndex(video.id)
    ];

  useEffect(() => {
    setImgError(false);
  }, [video.id, video.thumbnailUrl]);

  useEffect(() => {
    if (isPlaying && !prevPlayingRef.current) {
      cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    prevPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    if (!isAdmin) {
      setConfirmingDelete(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  const handleDeleteClick = async () => {
    if (!isAdmin || !onAdminDelete || deleting) return;
    if (!confirmingDelete) {
      setConfirmingDelete(true);
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
      confirmTimerRef.current = window.setTimeout(() => {
        setConfirmingDelete(false);
      }, 3500);
      return;
    }
    if (confirmTimerRef.current !== null) {
      window.clearTimeout(confirmTimerRef.current);
      confirmTimerRef.current = null;
    }
    setDeleting(true);
    try {
      await onAdminDelete(video);
    } finally {
      setDeleting(false);
      setConfirmingDelete(false);
    }
  };

  const triggerPlay = () => {
    onPlay(video);
    cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };

  const handleShare = async () => {
    const shareUrl =
      video.slug && typeof window !== 'undefined'
        ? `${window.location.origin}/${video.slug}/`
        : isYouTube
        ? `https://www.youtube.com/watch?v=${video.youtubeId}`
        : isSafeHttpUrl(video.sourceUrl)
        ? video.sourceUrl
        : typeof window !== 'undefined'
        ? window.location.href
        : '';
    if (navigator.share) {
      try {
        await navigator.share({
          title: video.title,
          text: `${video.title} — Popaholics TV`,
          url: shareUrl,
        });
        return;
      } catch {
        // User cancelled or share unsupported in iframe
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const playerFrameClass =
    isPlaying && (platform === 'tiktok' || platform === 'instagram' || platform === 'pinterest')
      ? 'relative w-full bg-zinc-950 flex justify-center overflow-hidden'
      : isPlaying && (platform === 'twitter' || platform === 'reddit')
      ? 'relative w-full min-h-[420px] sm:min-h-[460px] bg-zinc-950 overflow-hidden'
      : 'relative aspect-video w-full bg-zinc-900 overflow-hidden';

  const verticalEmbedWrapper =
    isPlaying && (platform === 'tiktok' || platform === 'instagram' || platform === 'pinterest')
      ? 'w-full max-w-[360px] h-[540px]'
      : isPlaying && (platform === 'twitter' || platform === 'reddit')
      ? 'w-full h-[420px] sm:h-[460px]'
      : 'w-full h-full';

  const hasValidThumbnail = Boolean(video.thumbnailUrl && isSafeHttpUrl(video.thumbnailUrl)) && !imgError;

  return (
    <article
      ref={cardRef}
      className={`scroll-mt-[76px] rounded-2xl bg-white dark:bg-[#151921] border-[3px] ${cardTheme.cardBorder} overflow-hidden shadow-sm transition-colors`}
    >
      {/* Inline Multi-Platform Video Player / Thumbnail Slot */}
      <div className={playerFrameClass}>
        {isYouTube ? (
          (isPlaying || shouldPreload) && (
            <div
              className={
                isPlaying
                  ? 'w-full h-full'
                  : 'absolute inset-0 opacity-0 pointer-events-none'
              }
              aria-hidden={!isPlaying}
            >
              <InlineYouTubePlayer
                youtubeId={video.youtubeId}
                title={video.title}
                thumbnailUrl={video.thumbnailUrl}
                active={isPlaying}
                onMutedChange={setPlayerMuted}
                onEnded={() => onEnded?.(video)}
                onError={() => onUnavailable?.(video.id)}
                exposeUnmuteRef={unmuteRef}
              />
            </div>
          )
        ) : (
          isPlaying && (
            <div className={verticalEmbedWrapper}>
              <UniversalVideoPlayer
                video={video}
                active={isPlaying}
                onEnded={() => onEnded?.(video)}
              />
            </div>
          )
        )}

        {!isPlaying && (
          <button
            type="button"
            onClick={triggerPlay}
            className="group relative w-full h-full block text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#E07E33]"
            aria-label={`Play: ${video.title}`}
          >
            {hasValidThumbnail ? (
              <img
                src={video.thumbnailUrl}
                alt={video.title}
                referrerPolicy="no-referrer"
                loading="lazy"
                onLoad={(e) => {
                  if (
                    isYouTube &&
                    e.currentTarget.naturalWidth > 0 &&
                    e.currentTarget.naturalWidth <= 120
                  ) {
                    onUnavailable?.(video.id);
                  }
                }}
                onError={() => {
                  if (isYouTube && onUnavailable) {
                    onUnavailable(video.id);
                  } else {
                    setImgError(true);
                  }
                }}
                className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-zinc-800 via-zinc-900 to-[#1f1712] flex flex-col items-center justify-center p-6 text-center">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400">
                  <Film className="w-3.5 h-3.5 text-[#EE8B42]" aria-hidden="true" />
                  <span>{platformLabel} · {video.categoryLabel}</span>
                </span>
                <p className="mt-1.5 text-sm font-semibold text-zinc-100 line-clamp-2 max-w-xs">
                  {video.title}
                </p>
              </div>
            )}

            {/* Measured bottom dark gradient scrim for overlay legibility */}
            <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/15 to-transparent" />

            {/* Tactile center play button */}
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="w-14 h-14 rounded-full bg-black/70 backdrop-blur-sm border border-white/25 flex items-center justify-center text-white transition-transform duration-200 group-hover:scale-105 group-active:scale-95">
                <Play className="w-6 h-6 fill-white translate-x-0.5" aria-hidden="true" />
              </span>
            </span>

            {/* Bottom-left brand & platform label */}
            <div className="absolute bottom-3 left-3.5 right-3.5 flex items-center justify-between gap-2">
              <span className="text-xs font-display font-bold tracking-tight text-white/95 drop-shadow-sm">
                Popaholics TV
              </span>
              {!isYouTube && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-black/60 text-white/90 border border-white/15">
                  {platformLabel}
                </span>
              )}
            </div>
          </button>
        )}
      </div>

      {/* Content & Unboxed Metadata */}
      <div className={`px-4 py-3 transition-colors ${cardTheme.panelBg} ${cardTheme.topBorder}`}>
        {personalReason && (
          <p className="text-xs font-medium text-[#B85814] dark:text-[#EE8B42] mb-1">
            For You · {personalReason}
          </p>
        )}

        <h2
          onClick={() => {
            if (onOpenSlug && video.slug) {
              onOpenSlug(video);
            } else if (!isPlaying) {
              triggerPlay();
            }
          }}
          className="text-base sm:text-[17px] font-semibold leading-snug text-zinc-900 dark:text-zinc-50 line-clamp-2 cursor-pointer hover:text-[#B85814] dark:hover:text-[#EE8B42] transition-colors"
        >
          {video.title}
        </h2>

        {video.description && (
          <p className="mt-1 text-[13px] text-zinc-700 dark:text-zinc-300 line-clamp-1 leading-snug">
            {video.description}
          </p>
        )}

        {/* Unboxed Metadata Line with typographic dot separators */}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] sm:text-sm text-zinc-700 dark:text-zinc-300">
          <span className="font-semibold text-zinc-900 dark:text-zinc-100">{video.categoryLabel}</span>
          <span aria-hidden="true">·</span>
          <time dateTime={video.publishedAt}>{formatUSDate(video.publishedAt)}</time>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
            <Eye className="w-4 h-4" aria-hidden="true" />
            <span>
              {(video.viewCount ?? 0) === 1
                ? '1 view'
                : `${(video.viewCount ?? 0).toLocaleString('en-US')} views`}
            </span>
          </span>
        </div>

        {/* Touch-first Compact Action Strip */}
        <div className={`mt-2 pt-1.5 border-t ${cardTheme.actionDivider} flex items-center justify-between gap-2`}>
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {isPlaying && playerMuted && (
              <button
                type="button"
                onClick={() => unmuteRef.current?.()}
                className="min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm font-semibold bg-[#E07E33]/20 text-[#A84D0C] dark:text-[#EE8B42] whitespace-nowrap shrink-0"
              >
                <Volume2 className="w-[18px] h-[18px]" aria-hidden="true" />
                <span>Unmute</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleLike(video)}
              aria-pressed={isLiked}
              className={`min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                isLiked
                  ? 'text-[#A84D0C] dark:text-[#EE8B42] bg-[#E07E33]/20'
                  : 'text-zinc-800 dark:text-zinc-200 hover:bg-black/8 dark:hover:bg-white/10'
              }`}
            >
              <Heart className={`w-[18px] h-[18px] ${isLiked ? 'fill-current' : ''}`} aria-hidden="true" />
              <span>{isLiked ? 'Liked' : 'Like'}</span>
            </button>

            <button
              type="button"
              onClick={() => onToggleSave(video)}
              aria-pressed={isSaved}
              className={`min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                isSaved
                  ? 'text-zinc-900 dark:text-zinc-50 bg-black/12 dark:bg-white/15'
                  : 'text-zinc-800 dark:text-zinc-200 hover:bg-black/8 dark:hover:bg-white/10'
              }`}
            >
              <Bookmark className={`w-[18px] h-[18px] ${isSaved ? 'fill-current' : ''}`} aria-hidden="true" />
              <span>{isSaved ? 'Saved' : 'Save'}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm font-medium text-zinc-800 dark:text-zinc-200 hover:bg-black/8 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            >
              {copied ? (
                <>
                  <Check className="w-[18px] h-[18px] text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Share2 className="w-[18px] h-[18px]" aria-hidden="true" />
                  <span>Share</span>
                </>
              )}
            </button>

            {isAdmin && onAdminDelete && (
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDeleteClick()}
                className={`min-h-[40px] px-3 rounded-xl inline-flex items-center gap-1.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  confirmingDelete
                    ? 'bg-red-600 text-white hover:bg-red-700'
                    : 'text-red-700 dark:text-red-400 hover:bg-red-600/10 dark:hover:bg-red-950/30'
                } disabled:opacity-50`}
                title={confirmingDelete ? 'Click again to permanently delete' : 'Delete video (Admin)'}
              >
                {deleting ? (
                  <Loader2 className="w-[18px] h-[18px] animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="w-[18px] h-[18px]" aria-hidden="true" />
                )}
                <span>{deleting ? 'Deleting...' : confirmingDelete ? 'Confirm Delete' : 'Delete'}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </article>
  );
};
