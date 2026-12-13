import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Eye,
  Heart,
  Play,
  Share2,
  Volume2,
} from 'lucide-react';
import type { ShortItem } from '../types';
import { InFeedAdSlot } from './InFeedAdSlot';
import { InlineYouTubePlayer } from './InlineYouTubePlayer';

interface ShortsFeedProps {
  shorts: ShortItem[];
  loading: boolean;
  likedIds?: string[];
  onToggleLike?: (shortId: string) => void;
  onShare?: (short: ShortItem) => void;
  onRecordView?: (youtubeId: string) => void;
}

type ShortsSlide =
  | { type: 'short'; key: string; short: ShortItem; shortIndex: number }
  | { type: 'ad'; key: string; placementIndex: number };

const ADSENSE_CLIENT = (import.meta.env.VITE_ADSENSE_CLIENT || '').trim();
const ADSENSE_SLOT = (import.meta.env.VITE_ADSENSE_SLOT || '').trim();

export const ShortsFeed: React.FC<ShortsFeedProps> = ({
  shorts,
  loading,
  likedIds = [],
  onToggleLike,
  onShare,
  onRecordView,
}) => {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const slideRefs = useRef<Array<HTMLDivElement | null>>([]);
  const unmuteRef = useRef<(() => void) | null>(null);
  const recordedViewsRef = useRef<Set<string>>(new Set());

  const [hiddenIds, setHiddenIds] = useState<Record<string, boolean>>({});
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [playerMuted, setPlayerMuted] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const availableShorts = useMemo(
    () => shorts.filter((s) => !hiddenIds[s.id]),
    [shorts, hiddenIds]
  );

  const hasAdProvider =
    (typeof window !== 'undefined' && Boolean(window.PopaholicsNativeAds)) ||
    Boolean(ADSENSE_CLIENT && ADSENSE_SLOT);

  const shortsListKey = useMemo(() => shorts.map((s) => s.id).join(','), [shorts]);

  const slides: ShortsSlide[] = useMemo(() => {
    const out: ShortsSlide[] = [];
    availableShorts.forEach((short, idx) => {
      out.push({
        type: 'short',
        key: short.id,
        short,
        shortIndex: idx + 1,
      });
      if (hasAdProvider && (idx + 1) % 6 === 0) {
        out.push({
          type: 'ad',
          key: `shorts-ad-${idx + 1}`,
          placementIndex: Math.floor((idx + 1) / 6),
        });
      }
    });
    return out;
  }, [availableShorts, hasAdProvider]);

  const slidesStructureKey = useMemo(() => slides.map((s) => s.key).join(','), [slides]);
  const slidesRef = useRef(slides);
  slidesRef.current = slides;
  const onRecordViewRef = useRef(onRecordView);
  onRecordViewRef.current = onRecordView;
  slideRefs.current.length = slides.length;

  useEffect(() => {
    setActiveSlideIndex(0);
    recordedViewsRef.current.clear();
    scrollerRef.current?.scrollTo({ top: 0 });
  }, [shortsListKey]);

  useEffect(() => {
    const root = scrollerRef.current;
    if (!root || slides.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
            const idx = Number((entry.target as HTMLElement).dataset.slideIndex);
            if (Number.isFinite(idx)) {
              setActiveSlideIndex(idx);
            }
          }
        }
      },
      {
        root,
        threshold: [0.6, 0.85],
      }
    );

    slideRefs.current.forEach((node) => {
      if (node) observer.observe(node);
    });

    return () => observer.disconnect();
  }, [slidesStructureKey, slides.length]);

  useEffect(() => {
    if (slides.length > 0 && activeSlideIndex >= slides.length) {
      setActiveSlideIndex(slides.length - 1);
    }
  }, [activeSlideIndex, slides.length]);

  useEffect(() => {
    const current = slidesRef.current[activeSlideIndex];
    if (current?.type === 'short') {
      const ytId = current.short.youtubeId;
      if (!recordedViewsRef.current.has(ytId)) {
        recordedViewsRef.current.add(ytId);
        onRecordViewRef.current?.(ytId);
      }
    }
  }, [activeSlideIndex, slidesStructureKey]);

  const scrollToSlide = useCallback(
    (targetIndex: number) => {
      const clamped = Math.max(0, Math.min(slides.length - 1, targetIndex));
      const targetNode = slideRefs.current[clamped];
      if (targetNode) {
        targetNode.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    },
    [slides.length]
  );

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        scrollToSlide(activeSlideIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        scrollToSlide(activeSlideIndex - 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeSlideIndex, scrollToSlide]);

  const handleShareShort = async (short: ShortItem) => {
    onShare?.(short);
    const shareUrl = `https://www.youtube.com/watch?v=${short.youtubeId}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: short.title,
          text: `${short.title} — Popaholics TV`,
          url: shareUrl,
        });
        return;
      } catch {
        // fallback to clipboard
      }
    }
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedId(short.id);
      setTimeout(() => setCopiedId((prev) => (prev === short.id ? null : prev)), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const nextShortSlideIndex = useMemo(
    () => slides.findIndex((s, i) => i > activeSlideIndex && s.type === 'short'),
    [activeSlideIndex, slides]
  );

  if (loading) {
    return (
      <div className="h-[calc(100dvh-132px)] md:h-[calc(100dvh-84px)] flex items-center justify-center">
        <div className="w-full h-full md:w-auto md:h-full md:aspect-[9/16] md:max-w-[430px] rounded-2xl bg-zinc-200 dark:bg-zinc-900 animate-pulse" />
      </div>
    );
  }

  if (slides.length === 0) {
    return (
      <div className="h-[calc(100dvh-132px)] md:h-[calc(100dvh-84px)] flex items-center justify-center">
        <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 p-8 text-center">
          <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            No Shorts available right now
          </p>
          <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
            Please try refreshing in a moment.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[calc(100dvh-132px)] md:h-[calc(100dvh-84px)] flex items-center justify-center gap-4">
      {/* Single Portrait YouTube Shorts Snap Container */}
      <div className="relative w-full h-full md:w-auto md:h-full md:aspect-[9/16] md:max-w-[430px] rounded-2xl overflow-hidden bg-black border border-zinc-200/30 dark:border-zinc-800 shadow-2xl">
        <div
          ref={scrollerRef}
          className="h-full w-full overflow-y-scroll snap-y snap-mandatory no-scrollbar overscroll-y-contain"
        >
          {slides.map((slide, idx) => {
            if (slide.type === 'ad') {
              return (
                <div
                  key={slide.key}
                  ref={(el) => {
                    slideRefs.current[idx] = el;
                  }}
                  data-slide-index={idx}
                  className="relative w-full h-full snap-start snap-always shrink-0 bg-zinc-950 flex flex-col items-center justify-center p-5 text-white"
                >
                  <div className="w-full">
                    <InFeedAdSlot
                      slotKey={slide.key}
                      placementIndex={slide.placementIndex}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => scrollToSlide(idx + 1)}
                    className="mt-5 min-h-[40px] px-4 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-medium text-zinc-200 transition-colors"
                  >
                    Next Short
                  </button>
                </div>
              );
            }

            const { short, shortIndex } = slide;
            const isActive = idx === activeSlideIndex;
            const isPreloadedNext = idx === nextShortSlideIndex;
            const isLiked = likedIds.includes(short.id);
            const isCopied = copiedId === short.id;

            return (
              <div
                key={slide.key}
                ref={(el) => {
                  slideRefs.current[idx] = el;
                }}
                data-slide-index={idx}
                className="relative w-full h-full snap-start snap-always shrink-0 bg-black flex flex-col overflow-hidden"
              >
                {/* Unobstructed Native YouTube Player Stage (Zero overlays above player) */}
                <div className="relative flex-1 min-h-0 w-full bg-black">
                  {(isActive || isPreloadedNext) && (
                    <div
                      className={
                        isActive
                          ? 'w-full h-full'
                          : 'absolute inset-0 opacity-0 pointer-events-none'
                      }
                      aria-hidden={!isActive}
                    >
                      <InlineYouTubePlayer
                        youtubeId={short.youtubeId}
                        title={short.title}
                        thumbnailUrl={short.thumbnailUrl}
                        active={isActive}
                        loop
                        onMutedChange={setPlayerMuted}
                        onError={() =>
                          setHiddenIds((prev) => ({ ...prev, [short.id]: true }))
                        }
                        exposeUnmuteRef={isActive ? unmuteRef : undefined}
                      />
                    </div>
                  )}
                  {!isActive && (
                    <div className="relative w-full h-full">
                      <img
                        src={short.thumbnailUrl}
                        alt={short.title}
                        referrerPolicy="no-referrer"
                        loading={idx <= activeSlideIndex + 2 ? 'eager' : 'lazy'}
                        onLoad={(e) => {
                          if (
                            e.currentTarget.naturalWidth > 0 &&
                            e.currentTarget.naturalWidth <= 120
                          ) {
                            setHiddenIds((prev) => ({ ...prev, [short.id]: true }));
                          }
                        }}
                        onError={() =>
                          setHiddenIds((prev) => ({ ...prev, [short.id]: true }))
                        }
                        className="w-full h-full object-cover"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                        <span className="w-14 h-14 rounded-full bg-black/65 backdrop-blur-sm border border-white/25 flex items-center justify-center text-white">
                          <Play className="w-6 h-6 fill-white translate-x-0.5" aria-hidden="true" />
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Compact Bottom Info & Controls Strip (sits below player, never blocks video) */}
                <div className="shrink-0 bg-zinc-950 border-t border-white/10 px-3.5 py-2 flex items-center justify-between gap-2 text-white">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-display font-bold tracking-tight truncate">
                        Popaholics Tv
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-zinc-400 shrink-0">
                        {shortIndex}/{availableShorts.length}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 font-mono tabular-nums mt-0.5">
                      <Eye className="w-3 h-3 shrink-0" aria-hidden="true" />
                      <span>
                        {(short.viewCount ?? 0) === 1
                          ? '1 view'
                          : `${(short.viewCount ?? 0).toLocaleString('en-US')} views`}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {isActive && playerMuted && (
                      <button
                        type="button"
                        onClick={() => unmuteRef.current?.()}
                        className="min-h-[38px] px-2.5 rounded-xl bg-[#E07E33] text-white inline-flex items-center gap-1 text-xs font-semibold active:scale-95 transition-transform"
                        aria-label="Turn sound on"
                      >
                        <Volume2 className="w-4 h-4" aria-hidden="true" />
                        <span>Sound</span>
                      </button>
                    )}

                    {onToggleLike && (
                      <button
                        type="button"
                        onClick={() => onToggleLike(short.id)}
                        aria-pressed={isLiked}
                        aria-label={isLiked ? 'Unlike Short' : 'Like Short'}
                        className={`min-h-[38px] px-2 rounded-xl inline-flex items-center justify-center gap-1 transition-colors ${
                          isLiked
                            ? 'bg-[#E07E33]/20 text-[#EE8B42]'
                            : 'text-zinc-300 hover:bg-white/10'
                        }`}
                      >
                        <Heart
                          className={`w-4 h-4 ${isLiked ? 'fill-current' : ''}`}
                          aria-hidden="true"
                        />
                        {(short.likeCount ?? 0) > 0 && (
                          <span className="text-[11px] font-mono tabular-nums">
                            {short.likeCount}
                          </span>
                        )}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleShareShort(short)}
                      aria-label="Share Short"
                      className="min-h-[38px] min-w-[38px] rounded-xl text-zinc-300 hover:bg-white/10 flex items-center justify-center transition-colors"
                    >
                      {isCopied ? (
                        <Check className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Share2 className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => scrollToSlide(idx - 1)}
                      disabled={idx <= 0}
                      aria-label="Previous Short"
                      className="md:hidden min-h-[38px] min-w-[38px] rounded-xl text-zinc-200 hover:bg-white/10 disabled:opacity-30 flex items-center justify-center transition-colors"
                    >
                      <ChevronUp className="w-5 h-5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => scrollToSlide(idx + 1)}
                      disabled={idx >= slides.length - 1}
                      aria-label="Next Short"
                      className="md:hidden min-h-[38px] min-w-[38px] rounded-xl text-zinc-200 hover:bg-white/10 disabled:opacity-30 flex items-center justify-center transition-colors"
                    >
                      <ChevronDown className="w-5 h-5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Desktop Previous / Next Vertical Navigation Arrows (YouTube Shorts style) */}
      <div className="hidden md:flex flex-col gap-3 shrink-0">
        <button
          type="button"
          onClick={() => scrollToSlide(activeSlideIndex - 1)}
          disabled={activeSlideIndex <= 0}
          aria-label="Previous Short"
          className="w-12 h-12 rounded-full bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-100 flex items-center justify-center shadow-sm hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:pointer-events-none transition-colors"
        >
          <ChevronUp className="w-6 h-6" />
        </button>
        <button
          type="button"
          onClick={() => scrollToSlide(activeSlideIndex + 1)}
          disabled={activeSlideIndex >= slides.length - 1}
          aria-label="Next Short"
          className="w-12 h-12 rounded-full bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 text-zinc-800 dark:text-zinc-100 flex items-center justify-center shadow-sm hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-35 disabled:pointer-events-none transition-colors"
        >
          <ChevronDown className="w-6 h-6" />
        </button>
      </div>
    </div>
  );
};
