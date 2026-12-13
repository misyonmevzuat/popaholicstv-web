import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronDown,
  Eye,
  Film,
  Heart,
  Loader2,
  MessageCircle,
  Pencil,
  Play,
  Send,
  Share2,
  Trash2,
  User,
  Volume2,
} from 'lucide-react';
import { formatUSDate } from '../constants';
import { auth } from '../firebase';
import {
  addVideoComment,
  deleteVideoComment,
  fetchCommentsForVideo,
} from '../services/commentsApi';
import type { VideoComment, VideoItem } from '../types';
import {
  isRichHtmlEmpty,
  MAX_RICH_DESCRIPTION_LENGTH,
  sanitizeRichDescriptionHtml,
} from '../utils/richDescription';
import { detectVideoPlatform, isSafeHttpUrl, PLATFORM_LABELS } from '../utils/videoPlatform';
import { InlineYouTubePlayer } from './InlineYouTubePlayer';
import { RichDescriptionEditor } from './RichDescriptionEditor';
import { RichDescriptionView } from './RichDescriptionView';
import { UniversalVideoPlayer } from './UniversalVideoPlayer';

interface VideoCardProps {
  video: VideoItem;
  isPlaying: boolean;
  shouldPreload?: boolean;
  isLiked: boolean;
  isSaved: boolean;
  isAdmin?: boolean;
  adminToken?: string | null;
  colorIndex?: number;
  personalReason?: string;
  commentCount?: number;
  onPlay: (video: VideoItem) => void;
  onOpenSlug?: (video: VideoItem) => void;
  onEnded?: (video: VideoItem) => void;
  onToggleLike: (video: VideoItem) => void;
  onToggleSave: (video: VideoItem) => void;
  onShare?: (video: VideoItem) => void;
  onCommentCountChange?: (videoId: string, nextCount: number) => void;
  onAdminSaveDescription?: (video: VideoItem, nextDescription: string) => Promise<void> | void;
  onAdminDelete?: (video: VideoItem) => Promise<void> | void;
  onUnavailable?: (videoId: string) => void;
}

const COMMENTER_NAME_KEY = 'popaholics_commenter_name';

function loadSavedCommenterName(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(COMMENTER_NAME_KEY) || '';
  } catch {
    return '';
  }
}

function saveCommenterName(name: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (name.trim()) {
      window.localStorage.setItem(COMMENTER_NAME_KEY, name.trim().slice(0, 50));
    }
  } catch {
    // ignore storage limits
  }
}

function formatCommentTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 7 * 86400) return `${Math.floor(diffSec / 86400)}d ago`;
  return formatUSDate(iso);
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
  adminToken = null,
  colorIndex,
  personalReason,
  commentCount,
  onPlay,
  onOpenSlug,
  onEnded,
  onToggleLike,
  onToggleSave,
  onShare,
  onCommentCountChange,
  onAdminSaveDescription,
  onAdminDelete,
  onUnavailable,
}) => {
  const [imgError, setImgError] = useState(false);
  const [copied, setCopied] = useState(false);
  const [playerMuted, setPlayerMuted] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Expandable bottom Description drawer state
  const [descOpen, setDescOpen] = useState(false);
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState(video.description || '');
  const [savingDesc, setSavingDesc] = useState(false);
  const [descError, setDescError] = useState<string | null>(null);
  const [editorFocusKey, setEditorFocusKey] = useState(0);

  // Comments drawer state
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<VideoComment[]>([]);
  const [commentsLoaded, setCommentsLoaded] = useState(false);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [commentsError, setCommentsError] = useState<string | null>(null);
  const [postAnonymous, setPostAnonymous] = useState(() => !loadSavedCommenterName());
  const [authorInput, setAuthorInput] = useState(() => loadSavedCommenterName());
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const lastCommentPostAtRef = useRef<number>(0);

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
    setDescDraft(video.description || '');
  }, [video.id, video.description]);

  useEffect(() => {
    setComments([]);
    setCommentsLoaded(false);
    setCommentsError(null);
    setCommentsOpen(false);
    setDescOpen(false);
    setEditingDesc(false);
  }, [video.id]);

  useEffect(() => {
    if (isPlaying && !prevPlayingRef.current) {
      cardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    prevPlayingRef.current = isPlaying;
  }, [isPlaying]);

  useEffect(() => {
    if (!isAdmin) {
      setConfirmingDelete(false);
      setEditingDesc(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    return () => {
      if (confirmTimerRef.current !== null) {
        window.clearTimeout(confirmTimerRef.current);
      }
    };
  }, []);

  const handleToggleDescriptionDrawer = () => {
    const nextOpen = !descOpen;
    setDescOpen(nextOpen);
    if (nextOpen && isAdmin && onAdminSaveDescription) {
      setDescDraft(video.description || '');
      setEditingDesc(true);
      setDescError(null);
      setEditorFocusKey((n) => n + 1);
    } else if (!nextOpen) {
      setEditingDesc(false);
      setDescError(null);
    }
  };

  const saveDescriptionText = async (rawHtml: string) => {
    if (!isAdmin || !onAdminSaveDescription || savingDesc) return;
    setSavingDesc(true);
    setDescError(null);
    try {
      const sanitized = isRichHtmlEmpty(rawHtml)
        ? ''
        : sanitizeRichDescriptionHtml(rawHtml, MAX_RICH_DESCRIPTION_LENGTH);
      await onAdminSaveDescription(video, sanitized);
      setEditingDesc(false);
    } catch (err) {
      setDescError(err instanceof Error ? err.message : 'Could not save description.');
    } finally {
      setSavingDesc(false);
    }
  };

  const handleSaveDescription = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveDescriptionText(descDraft);
  };

  const handleToggleComments = async () => {
    const nextOpen = !commentsOpen;
    setCommentsOpen(nextOpen);
    if (nextOpen && !commentsLoaded && !commentsLoading) {
      setCommentsLoading(true);
      setCommentsError(null);
      try {
        const list = await fetchCommentsForVideo(video.id);
        setComments(list);
        setCommentsLoaded(true);
        onCommentCountChange?.(video.id, list.length);
      } catch {
        setCommentsError('Could not load comments right now.');
      } finally {
        setCommentsLoading(false);
      }
    }
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingComment) return;
    const trimmedText = commentText.trim();
    if (!trimmedText) {
      setCommentsError('Please write a comment before posting.');
      return;
    }
    if (!postAnonymous && !authorInput.trim()) {
      setCommentsError('Enter your name or switch to Anonymous.');
      return;
    }
    if (Date.now() - lastCommentPostAtRef.current < 4000) {
      setCommentsError('Please wait a few seconds before posting another comment.');
      return;
    }

    setSubmittingComment(true);
    setCommentsError(null);
    try {
      const created = await addVideoComment({
        videoId: video.id,
        authorName: postAnonymous ? 'Anonymous' : authorInput,
        isAnonymous: postAnonymous,
        text: trimmedText,
      });
      if (!postAnonymous && authorInput.trim()) {
        saveCommenterName(authorInput);
      }
      lastCommentPostAtRef.current = Date.now();
      const nextList = [created, ...comments];
      setComments(nextList);
      setCommentsLoaded(true);
      setCommentText('');
      onCommentCountChange?.(video.id, nextList.length);
    } catch (err) {
      setCommentsError(err instanceof Error ? err.message : 'Could not post comment.');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeleteComment = async (commentId: string) => {
    const freshToken =
      (await auth.currentUser?.getIdToken().catch(() => null)) || adminToken;
    if (!isAdmin || !freshToken || deletingCommentId) return;
    setDeletingCommentId(commentId);
    try {
      await deleteVideoComment(commentId, freshToken);
      const nextList = comments.filter((c) => c.id !== commentId);
      setComments(nextList);
      onCommentCountChange?.(video.id, nextList.length);
    } catch {
      setCommentsError('Failed to delete comment.');
    } finally {
      setDeletingCommentId(null);
    }
  };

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
    onShare?.(video);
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
  const displayedCommentCount = commentsLoaded
    ? comments.length
    : typeof commentCount === 'number'
      ? commentCount
      : 0;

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
      <div className={`px-4 pt-3 pb-1 transition-colors ${cardTheme.panelBg} ${cardTheme.topBorder}`}>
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

        {/* Touch-first Action Strip: Like · Save · Comments · Share */}
        <div className={`mt-2 pt-1.5 border-t ${cardTheme.actionDivider} flex items-center justify-between gap-2`}>
          <div className="flex items-center gap-0.5 sm:gap-1 overflow-x-auto no-scrollbar">
            {isPlaying && playerMuted && (
              <button
                type="button"
                onClick={() => unmuteRef.current?.()}
                className="min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-[13px] sm:text-sm font-semibold bg-[#E07E33]/20 text-[#A84D0C] dark:text-[#EE8B42] whitespace-nowrap shrink-0"
              >
                <Volume2 className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
                <span>Unmute</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => onToggleLike(video)}
              aria-pressed={isLiked}
              className={`min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-[13px] sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                isLiked
                  ? 'text-[#A84D0C] dark:text-[#EE8B42] bg-[#E07E33]/20'
                  : 'text-zinc-800 dark:text-zinc-200 hover:bg-black/8 dark:hover:bg-white/10'
              }`}
            >
              <Heart className={`w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] ${isLiked ? 'fill-current' : ''}`} aria-hidden="true" />
              <span>{isLiked ? 'Liked' : 'Like'}</span>
              {(video.likeCount ?? 0) > 0 && (
                <span className="font-mono text-xs tabular-nums opacity-80">
                  ({(video.likeCount ?? 0).toLocaleString('en-US')})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onToggleSave(video)}
              aria-pressed={isSaved}
              className={`min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-[13px] sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                isSaved
                  ? 'text-zinc-900 dark:text-zinc-50 bg-black/12 dark:bg-white/15'
                  : 'text-zinc-800 dark:text-zinc-200 hover:bg-black/8 dark:hover:bg-white/10'
              }`}
            >
              <Bookmark className={`w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] ${isSaved ? 'fill-current' : ''}`} aria-hidden="true" />
              <span>{isSaved ? 'Saved' : 'Save'}</span>
              {(video.saveCount ?? 0) > 0 && (
                <span className="font-mono text-xs tabular-nums opacity-80">
                  ({(video.saveCount ?? 0).toLocaleString('en-US')})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleToggleComments()}
              aria-expanded={commentsOpen}
              className={`min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-[13px] sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                commentsOpen
                  ? 'text-zinc-900 dark:text-zinc-50 bg-black/12 dark:bg-white/15'
                  : 'text-zinc-800 dark:text-zinc-200 hover:bg-black/8 dark:hover:bg-white/10'
              }`}
            >
              <MessageCircle className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
              <span>Comments</span>
              {displayedCommentCount > 0 && (
                <span className="font-mono text-xs tabular-nums opacity-80">
                  ({displayedCommentCount})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-[13px] sm:text-sm font-medium text-zinc-800 dark:text-zinc-200 hover:bg-black/8 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            >
              {copied ? (
                <>
                  <Check className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px] text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Share2 className="w-[17px] h-[17px] sm:w-[18px] sm:h-[18px]" aria-hidden="true" />
                  <span>Share</span>
                  {(video.shareCount ?? 0) > 0 && (
                    <span className="font-mono text-xs tabular-nums opacity-80">
                      ({(video.shareCount ?? 0).toLocaleString('en-US')})
                    </span>
                  )}
                </>
              )}
            </button>

            {isAdmin && onAdminDelete && (
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDeleteClick()}
                className={`min-h-[38px] sm:min-h-[40px] px-2.5 sm:px-3 rounded-xl inline-flex items-center gap-1.5 text-[13px] sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
                  confirmingDelete
                    ? 'bg-red-600 text-white hover:bg-red-700'
                    : 'text-red-700 dark:text-red-400 hover:bg-red-600/10 dark:hover:bg-red-950/30'
                } disabled:opacity-50`}
                title={confirmingDelete ? 'Click again to permanently delete' : 'Delete video (Admin)'}
              >
                {deleting ? (
                  <Loader2 className="w-[17px] h-[17px] animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="w-[17px] h-[17px]" aria-hidden="true" />
                )}
                <span>{deleting ? 'Deleting...' : confirmingDelete ? 'Confirm' : 'Delete'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Expandable Comments Section Drawer */}
        {commentsOpen && (
          <div className={`mt-2 pt-3 pb-2 border-t ${cardTheme.actionDivider} space-y-3`}>
            <form onSubmit={(e) => void handlePostComment(e)} className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl bg-black/8 dark:bg-white/10 p-0.5 text-xs font-medium">
                  <button
                    type="button"
                    onClick={() => {
                      setPostAnonymous(true);
                      setCommentsError(null);
                    }}
                    className={`px-2.5 py-1 rounded-lg transition-colors ${
                      postAnonymous
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white'
                    }`}
                  >
                    Anonymous
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPostAnonymous(false);
                      setCommentsError(null);
                    }}
                    className={`px-2.5 py-1 rounded-lg transition-colors ${
                      !postAnonymous
                        ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-50 shadow-xs'
                        : 'text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white'
                    }`}
                  >
                    With Name
                  </button>
                </div>

                {!postAnonymous && (
                  <input
                    type="text"
                    value={authorInput}
                    onChange={(e) => setAuthorInput(e.target.value)}
                    maxLength={50}
                    placeholder="Your display name"
                    aria-label="Your display name"
                    className="flex-1 min-w-[150px] h-8 px-2.5 rounded-lg bg-white/90 dark:bg-zinc-900/80 border border-black/15 dark:border-white/15 text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#E07E33]"
                  />
                )}
              </div>

              <div className="flex items-end gap-2">
                <textarea
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  maxLength={800}
                  rows={2}
                  placeholder={
                    postAnonymous
                      ? 'Add a comment anonymously...'
                      : `Comment as ${authorInput.trim() || 'your name'}...`
                  }
                  aria-label="Write a comment"
                  className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-white/90 dark:bg-zinc-900/80 border border-black/15 dark:border-white/15 text-xs sm:text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#E07E33] resize-y"
                />
                <button
                  type="submit"
                  disabled={submittingComment || !commentText.trim()}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#C8641B] dark:bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 disabled:opacity-50 transition-opacity shrink-0"
                >
                  {submittingComment ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>Post</span>
                </button>
              </div>
            </form>

            {commentsError && (
              <p className="text-xs font-medium text-red-700 dark:text-red-400">{commentsError}</p>
            )}

            {commentsLoading ? (
              <div className="flex items-center gap-2 py-2 text-xs text-zinc-600 dark:text-zinc-300">
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                <span>Loading comments...</span>
              </div>
            ) : comments.length === 0 ? (
              <p className="text-xs text-zinc-600 dark:text-zinc-400 py-1">
                No comments yet. Be the first to share your thoughts.
              </p>
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {comments.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-xl bg-white/75 dark:bg-black/25 border border-black/8 dark:border-white/10 px-3 py-2 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 flex-wrap text-xs">
                        <span className="inline-flex items-center gap-1 font-semibold text-zinc-900 dark:text-zinc-100">
                          <User className="w-3 h-3 opacity-70" aria-hidden="true" />
                          <span>{c.authorName}</span>
                        </span>
                        {c.isAnonymous && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-black/8 dark:bg-white/10 text-zinc-600 dark:text-zinc-300">
                            Anon
                          </span>
                        )}
                        <span aria-hidden="true" className="text-zinc-400">·</span>
                        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {formatCommentTime(c.createdAt)}
                        </span>
                      </div>
                      <p className="text-xs sm:text-[13px] text-zinc-800 dark:text-zinc-200 whitespace-pre-wrap break-words leading-relaxed">
                        {c.text}
                      </p>
                    </div>

                    {isAdmin && (
                      <button
                        type="button"
                        disabled={deletingCommentId === c.id}
                        onClick={() => void handleDeleteComment(c.id)}
                        className="p-1.5 rounded-lg text-red-700 dark:text-red-400 hover:bg-red-600/10 transition-colors shrink-0"
                        aria-label="Delete comment"
                        title="Delete comment (Admin)"
                      >
                        {deletingCommentId === c.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Expandable Description Panel (triggered by the bottom small arrow) */}
        {descOpen && (
          <div className={`mt-2 pt-3 pb-2 border-t ${cardTheme.actionDivider} space-y-2.5`}>
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                Video Description
              </span>
              {isAdmin && onAdminSaveDescription && !editingDesc && (
                <button
                  type="button"
                  onClick={() => {
                    setDescDraft(video.description || '');
                    setEditingDesc(true);
                    setDescError(null);
                    setEditorFocusKey((n) => n + 1);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-medium bg-black/8 dark:bg-white/10 text-zinc-800 dark:text-zinc-100 hover:bg-black/15 dark:hover:bg-white/20 transition-colors"
                >
                  <Pencil className="w-3 h-3" aria-hidden="true" />
                  <span>{video.description ? 'Edit' : 'Write Description'}</span>
                </button>
              )}
            </div>

            {editingDesc && isAdmin && onAdminSaveDescription ? (
              <form onSubmit={(e) => void handleSaveDescription(e)} className="space-y-2">
                <RichDescriptionEditor
                  key={`${video.id}-editor`}
                  value={descDraft}
                  onChange={setDescDraft}
                  onSubmitShortcut={() => void saveDescriptionText(descDraft)}
                  autoFocusTrigger={editorFocusKey}
                  minHeightClass="min-h-[140px]"
                  maxLength={MAX_RICH_DESCRIPTION_LENGTH}
                  ariaLabel="Video description editor"
                />
                {descError && (
                  <p className="text-xs font-medium text-red-700 dark:text-red-400">{descError}</p>
                )}
                <div className="flex items-center justify-end gap-2 flex-wrap">
                  {!isRichHtmlEmpty(descDraft) && (
                    <button
                      type="button"
                      onClick={() => setDescDraft('')}
                      className="min-h-[34px] px-2.5 rounded-lg text-xs font-medium text-red-700 dark:text-red-400 hover:bg-red-600/10"
                    >
                      Clear
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingDesc(false);
                      setDescDraft(video.description || '');
                      setDescError(null);
                    }}
                    className="min-h-[34px] px-3 rounded-lg text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-black/8 dark:hover:bg-white/10"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingDesc}
                    className="min-h-[34px] px-3.5 rounded-lg bg-[#C8641B] dark:bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 disabled:opacity-50"
                  >
                    {savingDesc && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                    <span>{savingDesc ? 'Saving...' : 'Save'}</span>
                  </button>
                </div>
              </form>
            ) : video.description && !isRichHtmlEmpty(video.description) ? (
              <RichDescriptionView html={video.description} />
            ) : (
              <p className="text-xs text-zinc-600 dark:text-zinc-400 italic">
                No description added for this video yet.
              </p>
            )}
          </div>
        )}

        {/* Small Bottom Expand Arrow Handle */}
        <button
          type="button"
          onClick={handleToggleDescriptionDrawer}
          aria-expanded={descOpen}
          aria-label={
            descOpen
              ? 'Hide video description'
              : isAdmin
                ? video.description
                  ? 'Edit video description'
                  : 'Add or paste video description'
                : 'Show video description'
          }
          title={
            descOpen
              ? 'Hide description'
              : isAdmin
                ? 'Click to paste or edit video description'
                : 'Show description'
          }
          className={`mt-1 w-full h-7 border-t ${cardTheme.actionDivider} flex items-center justify-center gap-1.5 text-[11px] font-medium text-zinc-700/85 dark:text-zinc-300/85 hover:text-zinc-900 dark:hover:text-white transition-colors`}
        >
          <ChevronDown
            className={`w-4 h-4 transition-transform duration-200 ${descOpen ? 'rotate-180' : ''}`}
            aria-hidden="true"
          />
          {isAdmin && !descOpen && (
            <span>{video.description ? 'Edit Description' : 'Add / Paste Description'}</span>
          )}
          {!isAdmin && video.description && !descOpen && (
            <span className="w-1.5 h-1.5 rounded-full bg-[#C8641B] dark:bg-[#EE8B42]" aria-hidden="true" />
          )}
        </button>
      </div>
    </article>
  );
};
