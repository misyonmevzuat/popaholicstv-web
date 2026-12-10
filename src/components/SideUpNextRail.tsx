import React, { useState } from 'react';
import { Eye, Film, Play } from 'lucide-react';
import type { VideoItem } from '../types';
import { detectVideoPlatform, isSafeHttpUrl } from '../utils/videoPlatform';

interface SideUpNextRailProps {
  title: string;
  videos: VideoItem[];
  playingVideoId?: string | null;
  loading?: boolean;
  loadingMore?: boolean;
  waitingLoadMore?: boolean;
  onSelectVideo: (video: VideoItem) => void;
}

const RIGHT_CARD_THEMES = [
  'border-[#D9772B] dark:border-[#DF8A43] bg-[#FFE6D1] dark:bg-[#291E16]',
  'border-[#D64E74] dark:border-[#DE6B8A] bg-[#FFDCE4] dark:bg-[#2B1A20]',
  'border-[#C9931B] dark:border-[#D9AA34] bg-[#FFF0C4] dark:bg-[#272315]',
  'border-[#D95F3B] dark:border-[#E07A5B] bg-[#FFE0D5] dark:bg-[#2B1C18]',
  'border-[#8A56DB] dark:border-[#A278E6] bg-[#ECE0FF] dark:bg-[#221B2E]',
  'border-[#4D9E47] dark:border-[#66B560] bg-[#DCF2D9] dark:bg-[#19261B]',
  'border-[#A87740] dark:border-[#BF8F58] bg-[#F5E6D3] dark:bg-[#251F19]',
  'border-[#D48224] dark:border-[#E09943] bg-[#FFEBD2] dark:bg-[#292117]',
] as const;

interface SideVideoCardProps {
  video: VideoItem;
  themeClass: string;
  isActive: boolean;
  onSelect: (video: VideoItem) => void;
}

const SideVideoCard: React.FC<SideVideoCardProps> = ({
  video,
  themeClass,
  isActive,
  onSelect,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const hasThumb = Boolean(video.thumbnailUrl && isSafeHttpUrl(video.thumbnailUrl)) && !imgFailed;
  const platform = detectVideoPlatform(video);

  return (
    <button
      type="button"
      onClick={() => onSelect(video)}
      className={`group w-full text-left rounded-2xl border-[2.5px] overflow-hidden shadow-xs hover:shadow-md transition-all focus-visible:outline-2 focus-visible:outline-[#E07E33] ${themeClass} ${
        isActive ? 'ring-2 ring-[#E07E33] ring-offset-2 ring-offset-[#FAFAFA] dark:ring-offset-[#0C0E12]' : ''
      }`}
      aria-label={`Watch: ${video.title}`}
    >
      <div className="relative aspect-video w-full bg-zinc-900 overflow-hidden">
        {hasThumb ? (
          <img
            src={video.thumbnailUrl}
            alt={video.title}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-zinc-800 text-zinc-400">
            <Film className="w-6 h-6" aria-hidden="true" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent" />
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="w-10 h-10 min-[1640px]:w-11 min-[1640px]:h-11 rounded-full bg-black/70 backdrop-blur-xs border border-white/25 flex items-center justify-center text-white transition-transform duration-200 group-hover:scale-110 group-hover:bg-[#E07E33]">
            <Play className="w-4 h-4 min-[1640px]:w-5 min-[1640px]:h-5 fill-white translate-x-0.5" aria-hidden="true" />
          </span>
        </span>
        {isActive && (
          <span className="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-[#E07E33] text-[10px] font-bold text-white shadow-xs">
            Playing
          </span>
        )}
        {platform !== 'youtube' && (
          <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/65 text-[10px] font-medium text-white uppercase">
            {platform}
          </span>
        )}
      </div>

      <div className="px-3 py-2.5">
        <p className="text-xs min-[1560px]:text-[13px] font-semibold leading-snug text-zinc-900 dark:text-zinc-50 line-clamp-2 group-hover:text-[#B85814] dark:group-hover:text-[#EE8B42] transition-colors">
          {video.title}
        </p>
        <div className="mt-1.5 flex items-center justify-between gap-1.5 text-[11px] text-zinc-700 dark:text-zinc-300">
          <span className="truncate font-semibold text-zinc-900 dark:text-zinc-100">
            {video.categoryLabel}
          </span>
          <span className="inline-flex items-center gap-1 font-mono tabular-nums shrink-0">
            <Eye className="w-3 h-3" aria-hidden="true" />
            {(video.viewCount ?? 0).toLocaleString('en-US')}
          </span>
        </div>
      </div>
    </button>
  );
};

export const SideUpNextRail: React.FC<SideUpNextRailProps> = ({
  title,
  videos,
  playingVideoId,
  loading = false,
  loadingMore = false,
  waitingLoadMore = false,
  onSelectVideo,
}) => {
  if (!loading && videos.length === 0) return null;

  return (
    <aside
      aria-label={title}
      className="hidden xl:flex flex-col gap-3.5 w-[200px] min-[1400px]:w-[248px] min-[1560px]:w-[288px] min-[1760px]:w-[332px] shrink-0"
    >
      <div className="flex items-center gap-1.5 px-1">
        <Play className="w-3.5 h-3.5 text-[#E07E33] fill-[#E07E33] shrink-0" aria-hidden="true" />
        <span className="text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 truncate">
          {title}
        </span>
      </div>

      {loading ? (
        <div className="flex flex-col gap-3.5">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 overflow-hidden animate-pulse"
            >
              <div className="aspect-video w-full bg-zinc-200 dark:bg-zinc-800" />
              <div className="p-3 space-y-2">
                <div className="h-3.5 w-4/5 rounded bg-zinc-200 dark:bg-zinc-800" />
                <div className="h-3 w-1/2 rounded bg-zinc-200 dark:bg-zinc-800" />
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {videos.map((video, idx) => (
            <SideVideoCard
              key={video.id}
              video={video}
              themeClass={RIGHT_CARD_THEMES[idx % RIGHT_CARD_THEMES.length]}
              isActive={playingVideoId === video.id}
              onSelect={onSelectVideo}
            />
          ))}

          {loadingMore ? (
            <div className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 overflow-hidden animate-pulse">
              <div className="aspect-video w-full bg-zinc-200 dark:bg-zinc-800" />
              <div className="p-3 space-y-2">
                <div className="h-3.5 w-4/5 rounded bg-zinc-200 dark:bg-zinc-800" />
                <div className="h-3 w-1/2 rounded bg-zinc-200 dark:bg-zinc-800" />
              </div>
            </div>
          ) : (
            waitingLoadMore && (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-zinc-200/80 dark:border-zinc-800/80 bg-white/80 dark:bg-[#151921]/80 px-3 py-2 text-[11px] text-zinc-600 dark:text-zinc-300">
                <span
                  className="inline-block w-3 h-3 rounded-full border-2 border-[#E07E33] border-t-transparent animate-spin"
                  aria-hidden="true"
                />
                <span>Loading more...</span>
              </div>
            )
          )}
        </div>
      )}
    </aside>
  );
};
