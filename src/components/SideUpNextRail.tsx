import React, { useState } from 'react';
import { Eye, Film, Play } from 'lucide-react';
import type { VideoItem } from '../types';
import { detectVideoPlatform, isSafeHttpUrl } from '../utils/videoPlatform';

interface SideUpNextRailProps {
  title: string;
  videos: VideoItem[];
  onSelectVideo: (video: VideoItem) => void;
}

const MINI_CARD_THEMES = [
  'border-[#D9772B]/70 dark:border-[#DF8A43]/60 bg-[#FFF3E8] dark:bg-[#241B14]',
  'border-[#D64E74]/70 dark:border-[#DE6B8A]/60 bg-[#FFEDF1] dark:bg-[#26181D]',
  'border-[#C9931B]/70 dark:border-[#D9AA34]/60 bg-[#FFF7DF] dark:bg-[#232014]',
  'border-[#8A56DB]/70 dark:border-[#A278E6]/60 bg-[#F3EBFF] dark:bg-[#1E1829]',
  'border-[#4D9E47]/70 dark:border-[#66B560]/60 bg-[#EBF7EA] dark:bg-[#162218]',
  'border-[#D95F3B]/70 dark:border-[#E07A5B]/60 bg-[#FFEDE7] dark:bg-[#261916]',
] as const;

interface MiniVideoCardProps {
  video: VideoItem;
  themeClass: string;
  onSelect: (video: VideoItem) => void;
}

const MiniVideoCard: React.FC<MiniVideoCardProps> = ({ video, themeClass, onSelect }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const hasThumb = Boolean(video.thumbnailUrl && isSafeHttpUrl(video.thumbnailUrl)) && !imgFailed;
  const platform = detectVideoPlatform(video);

  return (
    <button
      type="button"
      onClick={() => onSelect(video)}
      className={`group w-full text-left rounded-xl border-2 overflow-hidden shadow-xs hover:shadow-md hover:border-[#E07E33] dark:hover:border-[#EE8B42] transition-all focus-visible:outline-2 focus-visible:outline-[#E07E33] ${themeClass}`}
      aria-label={`Play next: ${video.title}`}
    >
      <div className="relative aspect-video w-full bg-zinc-900 overflow-hidden">
        {hasThumb ? (
          <img
            src={video.thumbnailUrl}
            alt={video.title}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center bg-zinc-800 text-zinc-400">
            <Film className="w-5 h-5" aria-hidden="true" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-black/65 via-black/10 to-transparent" />
        <span className="absolute inset-0 flex items-center justify-center">
          <span className="w-8 h-8 rounded-full bg-black/70 border border-white/25 flex items-center justify-center text-white transition-transform duration-200 group-hover:scale-110 group-hover:bg-[#E07E33]">
            <Play className="w-3.5 h-3.5 fill-white translate-x-0.5" aria-hidden="true" />
          </span>
        </span>
        {platform !== 'youtube' && (
          <span className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/65 text-[9px] font-medium text-white uppercase">
            {platform}
          </span>
        )}
      </div>

      <div className="p-2">
        <p className="text-[11px] min-[1640px]:text-xs font-semibold leading-snug text-zinc-900 dark:text-zinc-100 line-clamp-2 group-hover:text-[#B85814] dark:group-hover:text-[#EE8B42] transition-colors">
          {video.title}
        </p>
        <div className="mt-1 flex items-center justify-between gap-1 text-[10px] text-zinc-600 dark:text-zinc-400">
          <span className="truncate font-medium">{video.categoryLabel}</span>
          <span className="inline-flex items-center gap-0.5 font-mono tabular-nums shrink-0">
            <Eye className="w-2.5 h-2.5" aria-hidden="true" />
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
  onSelectVideo,
}) => {
  if (videos.length === 0) return null;

  return (
    <aside
      aria-label={title}
      className="hidden min-[1360px]:flex flex-col gap-2.5 w-[144px] min-[1480px]:w-[168px] min-[1640px]:w-[196px] min-[1800px]:w-[224px] shrink-0 sticky top-[78px] self-start max-h-[calc(100dvh-96px)] overflow-y-auto no-scrollbar pb-2"
    >
      <div className="flex items-center gap-1.5 px-1">
        <Play className="w-3 h-3 text-[#E07E33] fill-[#E07E33] shrink-0" aria-hidden="true" />
        <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-400 truncate">
          {title}
        </span>
      </div>

      <div className="flex flex-col gap-2.5">
        {videos.map((video, idx) => (
          <MiniVideoCard
            key={video.id}
            video={video}
            themeClass={MINI_CARD_THEMES[idx % MINI_CARD_THEMES.length]}
            onSelect={onSelectVideo}
          />
        ))}
      </div>
    </aside>
  );
};
