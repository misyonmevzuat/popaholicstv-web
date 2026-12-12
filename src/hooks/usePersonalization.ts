import { useCallback, useEffect, useState } from 'react';
import type { VideoCategoryId, VideoItem } from '../types';

export type NicheCategory = Exclude<VideoCategoryId, 'all' | 'for-you'>;

interface PersonalizationState {
  preferredCategories: NicheCategory[];
  categoryAffinity: Record<NicheCategory, number>;
  likedIds: string[];
  savedVideos: VideoItem[];
  watchedIds: string[];
}

const STORAGE_KEY = 'popaholics_personalization_v1';

const DEFAULT_STATE: PersonalizationState = {
  preferredCategories: ['blackheads', 'spa'],
  categoryAffinity: {
    blackheads: 2,
    cysts: 1,
    acne: 1,
    spa: 2,
    pores: 1,
  },
  likedIds: [],
  savedVideos: [],
  watchedIds: [],
};

function loadState(): PersonalizationState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<PersonalizationState>;
    return {
      preferredCategories: Array.isArray(parsed.preferredCategories)
        ? parsed.preferredCategories
        : DEFAULT_STATE.preferredCategories,
      categoryAffinity: { ...DEFAULT_STATE.categoryAffinity, ...(parsed.categoryAffinity || {}) },
      likedIds: Array.isArray(parsed.likedIds) ? parsed.likedIds : [],
      savedVideos: Array.isArray(parsed.savedVideos) ? parsed.savedVideos : [],
      watchedIds: Array.isArray(parsed.watchedIds) ? parsed.watchedIds : [],
    };
  } catch {
    return DEFAULT_STATE;
  }
}

export function usePersonalization() {
  const [state, setState] = useState<PersonalizationState>(loadState);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
  }, [state]);

  const togglePreferredCategory = useCallback((cat: NicheCategory) => {
    setState((prev) => {
      const exists = prev.preferredCategories.includes(cat);
      const nextPreferred = exists
        ? prev.preferredCategories.filter((c) => c !== cat)
        : [...prev.preferredCategories, cat];
      return {
        ...prev,
        preferredCategories: nextPreferred.length > 0 ? nextPreferred : [cat],
      };
    });
  }, []);

  const recordWatch = useCallback((video: VideoItem) => {
    setState((prev) => {
      const nextWatched = [video.id, ...prev.watchedIds.filter((id) => id !== video.id)].slice(0, 60);
      return {
        ...prev,
        watchedIds: nextWatched,
        categoryAffinity: {
          ...prev.categoryAffinity,
          [video.category]: (prev.categoryAffinity[video.category] || 0) + 1,
        },
      };
    });
  }, []);

  const toggleLike = useCallback((video: VideoItem) => {
    setState((prev) => {
      const isLiked = prev.likedIds.includes(video.id);
      const nextLiked = isLiked
        ? prev.likedIds.filter((id) => id !== video.id)
        : [...prev.likedIds, video.id];
      const delta = isLiked ? -2 : 3;
      return {
        ...prev,
        likedIds: nextLiked,
        categoryAffinity: {
          ...prev.categoryAffinity,
          [video.category]: Math.max(0, (prev.categoryAffinity[video.category] || 0) + delta),
        },
      };
    });
  }, []);

  const toggleLikeId = useCallback((id: string) => {
    setState((prev) => {
      const isLiked = prev.likedIds.includes(id);
      const nextLiked = isLiked
        ? prev.likedIds.filter((item) => item !== id)
        : [...prev.likedIds, id];
      return {
        ...prev,
        likedIds: nextLiked,
      };
    });
  }, []);

  const toggleSave = useCallback((video: VideoItem) => {
    setState((prev) => {
      const isSaved = prev.savedVideos.some((v) => v.id === video.id);
      const nextSaved = isSaved
        ? prev.savedVideos.filter((v) => v.id !== video.id)
        : [video, ...prev.savedVideos];
      const delta = isSaved ? -1 : 2;
      return {
        ...prev,
        savedVideos: nextSaved,
        categoryAffinity: {
          ...prev.categoryAffinity,
          [video.category]: Math.max(0, (prev.categoryAffinity[video.category] || 0) + delta),
        },
      };
    });
  }, []);

  const updateSavedVideoViewCount = useCallback((youtubeId: string, viewCount: number) => {
    setState((prev) => {
      if (!prev.savedVideos.some((v) => v.youtubeId === youtubeId)) return prev;
      return {
        ...prev,
        savedVideos: prev.savedVideos.map((v) =>
          v.youtubeId === youtubeId ? { ...v, viewCount } : v
        ),
      };
    });
  }, []);

  const updateSavedVideoDescription = useCallback((videoId: string, description?: string) => {
    setState((prev) => {
      if (!prev.savedVideos.some((v) => v.id === videoId)) return prev;
      return {
        ...prev,
        savedVideos: prev.savedVideos.map((v) =>
          v.id === videoId ? { ...v, description } : v
        ),
      };
    });
  }, []);

  const resetPersonalization = useCallback(() => {
    setState(DEFAULT_STATE);
  }, []);

  const scoreVideo = useCallback(
    (video: VideoItem): number => {
      let score = 0;
      if (state.preferredCategories.includes(video.category)) score += 12;
      score += (state.categoryAffinity[video.category] || 0) * 2.5;
      if (state.likedIds.includes(video.id)) score += 4;
      // Slightly demote already-watched videos in "Sana Özel" so fresh content surfaces first
      if (state.watchedIds.includes(video.id)) score -= 6;
      // Recency bonus
      const ageDays = Math.max(0, (Date.now() - new Date(video.publishedAt).getTime()) / (1000 * 3600 * 24));
      score += Math.max(0, 8 - Math.min(8, ageDays / 30));
      return score;
    },
    [state]
  );

  const getPersonalReason = useCallback(
    (video: VideoItem): string => {
      if (state.preferredCategories.includes(video.category)) {
        return `Recommended for your ${video.categoryLabel} interest`;
      }
      if ((state.categoryAffinity[video.category] || 0) >= 3) {
        return 'Matched with your watch history';
      }
      return 'Popaholics TV featured pick';
    },
    [state]
  );

  return {
    preferredCategories: state.preferredCategories,
    likedIds: state.likedIds,
    savedVideos: state.savedVideos,
    watchedIds: state.watchedIds,
    categoryAffinity: state.categoryAffinity,
    togglePreferredCategory,
    recordWatch,
    toggleLike,
    toggleLikeId,
    toggleSave,
    updateSavedVideoViewCount,
    updateSavedVideoDescription,
    resetPersonalization,
    scoreVideo,
    getPersonalReason,
  };
}
