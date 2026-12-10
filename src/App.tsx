import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Film,
  Heart,
  Home,
  Lock,
  Moon,
  Plus,
  Search,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import { AdminStudioModal } from './components/AdminStudioModal';
import { FooterSection, type LegalModalKind } from './components/FooterSection';
import { InFeedAdSlot } from './components/InFeedAdSlot';
import { ShortsFeed } from './components/ShortsFeed';
import { SidebarAdBox } from './components/SidebarAdBox';
import { SideUpNextRail } from './components/SideUpNextRail';
import { VideoCard } from './components/VideoCard';
import { usePersonalization } from './hooks/usePersonalization';
import { useTheme } from './hooks/useTheme';
import {
  auth,
  consumeGoogleRedirectPendingFlag,
  isExplicitAuthSessionActive,
  onIdTokenChanged,
  resolveGoogleRedirectResult,
  signOutGoogle,
} from './firebase';
import {
  type CloudCatalogState,
  fetchCloudCatalogState,
  isVideoDeletedInCloud,
  markVideoDeletedInCloud,
  mergeShortsWithCloud,
  mergeVideosWithCloud,
} from './services/firestoreCatalog';
import { detectVideoPlatform } from './utils/videoPlatform';
import type {
  AdsConfig,
  PublicBootstrapResponse,
  ShortItem,
  ShortsApiResponse,
  SiteSettings,
  VideoCategoryId,
  VideoItem,
  VideosApiResponse,
} from './types';

type AppTab = 'home' | 'for-you' | 'shorts' | 'saved';

const DEFAULT_SIDEBAR_ADS: AdsConfig['sidebar'] = {
  left1: {
    id: 'left1',
    label: 'Left Ad 1 - Top',
    mode: 'media',
    htmlCode: '',
    mediaUrl: '',
    mediaType: 'image',
    targetUrl: '',
    active: true,
    views: 0,
    clicks: 0,
  },
  left2: {
    id: 'left2',
    label: 'Left Ad 2 - Bottom',
    mode: 'media',
    htmlCode: '',
    mediaUrl: '',
    mediaType: 'image',
    targetUrl: '',
    active: true,
    views: 0,
    clicks: 0,
  },
  right1: {
    id: 'right1',
    label: 'Right Ad 1 - Top',
    mode: 'media',
    htmlCode: '',
    mediaUrl: '',
    mediaType: 'image',
    targetUrl: '',
    active: true,
    views: 0,
    clicks: 0,
  },
  right2: {
    id: 'right2',
    label: 'Right Ad 2 - Bottom',
    mode: 'media',
    htmlCode: '',
    mediaUrl: '',
    mediaType: 'image',
    targetUrl: '',
    active: true,
    views: 0,
    clicks: 0,
  },
};

const DEFAULT_SITE_SETTINGS: SiteSettings = {
  siteTitle: 'Popaholics TV — US Skincare & Extraction Video Feed',
  metaDescription:
    'Discover curated skincare, blackhead extraction, cyst removal, and relaxing spa videos.',
  footerDisclosure:
    'As an Amazon Associate, Popaholics TV earns from qualifying purchases. All embedded videos remain property of their respective creators.',
  copyrightText: '© 2026 Popaholics TV. All rights reserved.',
};

function readSlugFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const cleaned = window.location.pathname.replace(/^\/+|\/+$/g, '');
  if (!cleaned || cleaned.includes('/') || cleaned === 'sitemap.xml') return null;
  return cleaned;
}

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const {
    preferredCategories,
    likedIds,
    savedVideos,
    recordWatch,
    toggleLike,
    toggleLikeId,
    toggleSave,
    updateSavedVideoViewCount,
    scoreVideo,
    getPersonalReason,
  } = usePersonalization();

  const [activeTab, setActiveTab] = useState<AppTab>('home');
  const [selectedCategory, setSelectedCategory] = useState<VideoCategoryId>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [rightVideos, setRightVideos] = useState<VideoItem[]>([]);
  const [shorts, setShorts] = useState<ShortItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [waitingLoadMore, setWaitingLoadMore] = useState(false);
  const [shortsLoading, setShortsLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);
  const [shuffleSeed, setShuffleSeed] = useState<number>(() => Math.floor(Math.random() * 1_000_000_000) + 1);

  // Single-video /{slug}/ state
  const [routeSlug, setRouteSlug] = useState<string | null>(() => readSlugFromLocation());
  const [slugVideo, setSlugVideo] = useState<VideoItem | null>(null);
  const [slugRelated, setSlugRelated] = useState<VideoItem[]>([]);
  const [slugLoading, setSlugLoading] = useState(false);
  const [slugNotFound, setSlugNotFound] = useState(false);

  // Ads & Site SEO Settings state
  const [adsState, setAdsState] = useState<PublicBootstrapResponse['ads']>({
    sidebar: DEFAULT_SIDEBAR_ADS,
    inFeedInterval: 4,
    inFeedAds: [],
  });
  const [siteSettings, setSiteSettings] = useState<SiteSettings>(DEFAULT_SITE_SETTINGS);

  const [showStudioModal, setShowStudioModal] = useState(false);
  const [adminToken, setAdminTokenState] = useState<string | null>(null);
  const [adminVerified, setAdminVerified] = useState(false);
  const [adminUserEmail, setAdminUserEmail] = useState<string | null>(null);
  const [adminNotice, setAdminNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null
  );
  const [legalModal, setLegalModal] = useState<LegalModalKind>(null);
  const [cloudState, setCloudState] = useState<CloudCatalogState>(() => ({
    cloudVideos: [],
    deletedIds: new Set<string>(),
    cloudVideoIds: new Set<string>(),
  }));
  const cloudStateRef = useRef<CloudCatalogState>(cloudState);
  cloudStateRef.current = cloudState;

  useEffect(() => {
    try {
      window.sessionStorage.removeItem('popaholics_admin_token');
    } catch {
      // ignore storage restrictions
    }
  }, []);

  useEffect(() => {
    if (!adminNotice) return;
    const timer = window.setTimeout(() => setAdminNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [adminNotice]);

  const setAdminToken = useCallback((nextToken: string | null) => {
    setAdminTokenState(nextToken);
    setAdminVerified(Boolean(nextToken));
  }, []);

  const handleSignOutAdmin = useCallback(async () => {
    try {
      await signOutGoogle();
    } catch {
      // ignore sign-out errors
    } finally {
      setAdminTokenState(null);
      setAdminVerified(false);
      setAdminUserEmail(null);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const isRedirectReturn = consumeGoogleRedirectPendingFlag();
    if (isRedirectReturn) {
      setShowStudioModal(true);
      void resolveGoogleRedirectResult().catch(() => null);
    }

    const unsubscribe = onIdTokenChanged(auth, async (user) => {
      if (!active) return;
      if (!user) {
        setAdminTokenState(null);
        setAdminVerified(false);
        setAdminUserEmail(null);
        return;
      }

      if (!isExplicitAuthSessionActive()) {
        setAdminTokenState(null);
        setAdminVerified(false);
        setAdminUserEmail(null);
        void signOutGoogle().catch(() => {});
        return;
      }

      setAdminUserEmail(user.email || null);
      try {
        const token = await user.getIdToken();
        const res = await fetch('/api/admin/status', {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!active) return;
        const data = (res.ok ? await res.json() : null) as {
          authenticated?: boolean;
          authorized?: boolean;
          email?: string | null;
        } | null;
        if (data?.email) {
          setAdminUserEmail(data.email);
        }
        if (data?.authorized) {
          setAdminTokenState(token);
          setAdminVerified(true);
        } else {
          setAdminTokenState(null);
          setAdminVerified(false);
        }
      } catch {
        if (!active) return;
        setAdminTokenState(null);
        setAdminVerified(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);
  const fetchingMoreRef = useRef(false);
  const loadMoreTimerRef = useRef<number | null>(null);
  const lastShortsSeedRef = useRef<number | null>(null);

  const fetchPublicBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/public/bootstrap');
      if (!res.ok) return;
      const data = (await res.json()) as PublicBootstrapResponse;
      if (data.ads) setAdsState(data.ads);
      if (data.settings) setSiteSettings(data.settings);
    } catch {
      // ignore network failure
    }
  }, []);

  const refreshCloudState = useCallback(async (): Promise<CloudCatalogState> => {
    try {
      const next = await fetchCloudCatalogState();
      cloudStateRef.current = next;
      setCloudState(next);
      return next;
    } catch {
      return cloudStateRef.current;
    }
  }, []);

  useEffect(() => {
    void fetchPublicBootstrap();
    void refreshCloudState();
  }, [fetchPublicBootstrap, refreshCloudState]);

  // Listen for browser back/forward navigation between / and /{slug}/
  useEffect(() => {
    const onPopState = () => {
      setRouteSlug(readSlugFromLocation());
      setPlayingVideoId(null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Load single video when on /{slug}/ route
  useEffect(() => {
    if (!routeSlug) {
      setSlugVideo(null);
      setSlugRelated([]);
      setSlugNotFound(false);
      return;
    }

    let cancelled = false;
    setSlugLoading(true);
    setSlugNotFound(false);
    const cloudSnapshot = cloudStateRef.current;
    const cloudMatch = cloudSnapshot.cloudVideos.find(
      (v) => v.slug === routeSlug && !isVideoDeletedInCloud(v, cloudSnapshot.deletedIds)
    );

    fetch(`/api/video-by-slug/${encodeURIComponent(routeSlug)}`)
      .then((res) => {
        if (!res.ok) throw new Error('Not found');
        return res.json() as Promise<{ video: VideoItem; related: VideoItem[] }>;
      })
      .then((data) => {
        if (cancelled) return;
        const activeCloud = cloudStateRef.current;
        if (isVideoDeletedInCloud(data.video, activeCloud.deletedIds)) {
          if (cloudMatch) {
            setSlugVideo(cloudMatch);
            setSlugRelated([]);
            setPlayingVideoId(cloudMatch.id);
            return;
          }
          setSlugVideo(null);
          setSlugNotFound(true);
          return;
        }
        const cloudOverride = activeCloud.cloudVideos.find((cv) => cv.id === data.video.id);
        const resolvedVideo = cloudOverride
          ? {
              ...cloudOverride,
              viewCount: Math.max(cloudOverride.viewCount ?? 0, data.video.viewCount ?? 0),
            }
          : data.video;
        const resolvedRelated = mergeVideosWithCloud(data.related || [], activeCloud);
        setSlugVideo(resolvedVideo);
        setSlugRelated(resolvedRelated);
        setPlayingVideoId(resolvedVideo.id);
      })
      .catch(() => {
        if (cancelled) return;
        const activeCloud = cloudStateRef.current;
        const fallbackCloudVideo = activeCloud.cloudVideos.find(
          (v) => v.slug === routeSlug && !isVideoDeletedInCloud(v, activeCloud.deletedIds)
        );
        if (fallbackCloudVideo) {
          const relatedFromCloud = activeCloud.cloudVideos
            .filter(
              (v) =>
                v.id !== fallbackCloudVideo.id &&
                v.category === fallbackCloudVideo.category &&
                !isVideoDeletedInCloud(v, activeCloud.deletedIds)
            )
            .slice(0, 4);
          setSlugVideo(fallbackCloudVideo);
          setSlugRelated(relatedFromCloud);
          setPlayingVideoId(fallbackCloudVideo.id);
          return;
        }
        setSlugVideo(null);
        setSlugNotFound(true);
      })
      .finally(() => {
        if (!cancelled) setSlugLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cloudState, routeSlug]);

  // Dynamically sync <title>, <meta description>, og tags, and VideoObject JSON-LD schema
  useEffect(() => {
    const activeDocTitle = slugVideo
      ? `${slugVideo.title} — Popaholics TV`
      : siteSettings.siteTitle;
    const activeDesc = slugVideo
      ? slugVideo.description || `${slugVideo.title} · ${slugVideo.categoryLabel} video on Popaholics TV.`
      : siteSettings.metaDescription;

    document.title = activeDocTitle;

    const setMeta = (selector: string, content: string) => {
      const el = document.querySelector(selector);
      if (el) el.setAttribute('content', content);
    };
    setMeta('meta[name="description"]', activeDesc);
    setMeta('meta[property="og:title"]', activeDocTitle);
    setMeta('meta[property="og:description"]', activeDesc);

    const existingJsonLd = document.getElementById('video-jsonld');
    if (slugVideo) {
      const script = existingJsonLd || document.createElement('script');
      script.id = 'video-jsonld';
      script.setAttribute('type', 'application/ld+json');
      const embedUrl =
        slugVideo.embedUrl ||
        (slugVideo.youtubeId
          ? `https://www.youtube.com/embed/${slugVideo.youtubeId}`
          : slugVideo.sourceUrl);
      script.textContent = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'VideoObject',
        name: slugVideo.title,
        description: activeDesc,
        thumbnailUrl: slugVideo.thumbnailUrl ? [slugVideo.thumbnailUrl] : undefined,
        uploadDate: slugVideo.publishedAt,
        embedUrl,
        url: `${window.location.origin}/${slugVideo.slug}/`,
      });
      if (!existingJsonLd) {
        document.head.appendChild(script);
      }
    } else if (existingJsonLd) {
      existingJsonLd.remove();
    }
  }, [siteSettings.metaDescription, siteSettings.siteTitle, slugVideo]);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 320);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch main video feed whenever category/search changes
  const fetchVideos = useCallback(
    async (targetPage: number, append: boolean, seedOverride?: number) => {
      if (append) {
        if (fetchingMoreRef.current) return;
        fetchingMoreRef.current = true;
        setLoadingMore(true);
      } else {
        setLoading(true);
      }
      setFetchError(null);

      try {
        const effectiveCategory =
          activeTab === 'for-you' ? 'all' : selectedCategory === 'for-you' ? 'all' : selectedCategory;
        const effectiveSeed = seedOverride ?? shuffleSeed;
        const effectiveRightSeed = ((effectiveSeed ^ 0x9e3779b9) >>> 0) || 7919;
        const mainPerPage = effectiveCategory === 'all' && activeTab !== 'for-you' ? '12' : '16';
        const rightPerPage = effectiveCategory === 'all' && activeTab !== 'for-you' ? '24' : '28';

        const params = new URLSearchParams({
          page: String(targetPage),
          per_page: mainPerPage,
          category: effectiveCategory,
          seed: String(effectiveSeed),
        });
        const rightParams = new URLSearchParams({
          page: String(targetPage),
          per_page: rightPerPage,
          category: effectiveCategory,
          seed: String(effectiveRightSeed),
        });
        if (debouncedSearch) {
          params.set('search', debouncedSearch);
          rightParams.set('search', debouncedSearch);
        }

        const [res, rightRes] = await Promise.all([
          fetch(`/api/videos?${params.toString()}`),
          fetch(`/api/videos?${rightParams.toString()}`).catch(() => null),
        ]);
        if (!res.ok) throw new Error('Failed to load videos');
        const data = (await res.json()) as VideosApiResponse;
        const rightData =
          rightRes && rightRes.ok ? ((await rightRes.json()) as VideosApiResponse) : null;
        const activeCloud = cloudStateRef.current;

        if (!append) {
          const merged = mergeVideosWithCloud(data.videos, activeCloud, {
            prependCloud: true,
            category: effectiveCategory,
            search: debouncedSearch,
            seed: effectiveSeed,
          });
          setVideos(merged);
          setTotalItems(Math.max(data.totalItems, merged.length));

          if (rightData) {
            const mergedRight = mergeVideosWithCloud(rightData.videos, activeCloud, {
              prependCloud: false,
              category: effectiveCategory,
              search: debouncedSearch,
              seed: effectiveRightSeed,
            });
            const mainIdSet = new Set(merged.map((v) => v.id));
            const filteredRight =
              rightData.totalItems > merged.length + 8
                ? mergedRight.filter((v) => !mainIdSet.has(v.id))
                : mergedRight;
            setRightVideos(filteredRight);
          } else {
            setRightVideos([]);
          }
        } else {
          setVideos((prev) => {
            const mergedChunk = mergeVideosWithCloud(data.videos, activeCloud);
            const existingIds = new Set(prev.map((v) => v.id));
            return [...prev, ...mergedChunk.filter((v) => !existingIds.has(v.id))];
          });
          if (rightData && rightData.videos.length > 0) {
            setRightVideos((prev) => {
              const mergedRightChunk = mergeVideosWithCloud(rightData.videos, activeCloud);
              const existingRightIds = new Set(prev.map((v) => v.id));
              return [...prev, ...mergedRightChunk.filter((v) => !existingRightIds.has(v.id))];
            });
          }
          setTotalItems(data.totalItems);
        }
        setPage(data.page);
        setTotalPages(append && data.videos.length === 0 ? data.page : data.totalPages);
      } catch {
        if (!append) {
          const activeCloud = cloudStateRef.current;
          const effectiveSeed = seedOverride ?? shuffleSeed;
          if (activeCloud.cloudVideos.length > 0) {
            const effectiveCategory =
              activeTab === 'for-you' ? 'all' : selectedCategory === 'for-you' ? 'all' : selectedCategory;
            const fallbackMerged = mergeVideosWithCloud([], activeCloud, {
              prependCloud: true,
              category: effectiveCategory,
              search: debouncedSearch,
              seed: effectiveSeed,
            });
            setVideos(fallbackMerged);
            setRightVideos(fallbackMerged.slice(1));
            setTotalItems(fallbackMerged.length);
            setTotalPages(1);
          } else {
            setFetchError('Connection issue while loading videos.');
          }
        }
      } finally {
        setLoading(false);
        setLoadingMore(false);
        fetchingMoreRef.current = false;
      }
    },
    [activeTab, debouncedSearch, selectedCategory, shuffleSeed]
  );

  // Re-merge visible feed whenever cloud state updates (e.g. initial Firestore fetch completes)
  useEffect(() => {
    if (routeSlug || activeTab === 'shorts' || activeTab === 'saved') return;
    const effectiveCategory =
      activeTab === 'for-you' ? 'all' : selectedCategory === 'for-you' ? 'all' : selectedCategory;
    const effectiveRightSeed = ((shuffleSeed ^ 0x9e3779b9) >>> 0) || 7919;
    setVideos((prev) => {
      if (prev.length === 0 && cloudState.cloudVideos.length === 0) return prev;
      return mergeVideosWithCloud(prev, cloudState, {
        prependCloud: true,
        category: effectiveCategory,
        search: debouncedSearch,
        seed: shuffleSeed,
      });
    });
    setRightVideos((prev) => {
      if (prev.length === 0) return prev;
      return mergeVideosWithCloud(prev, cloudState, {
        prependCloud: false,
        category: effectiveCategory,
        search: debouncedSearch,
        seed: effectiveRightSeed,
      });
    });
  }, [activeTab, cloudState, debouncedSearch, routeSlug, selectedCategory, shuffleSeed]);

  useEffect(() => {
    if (!routeSlug && (activeTab === 'home' || activeTab === 'for-you')) {
      void fetchVideos(1, false);
    }
  }, [activeTab, debouncedSearch, fetchVideos, routeSlug, selectedCategory]);

  // Infinite scroll sentinel: wait 2 seconds at the bottom so the footer is clearly visible before loading more
  useEffect(() => {
    if (routeSlug || (activeTab !== 'home' && activeTab !== 'for-you')) return;
    if (loading || loadingMore || page >= totalPages) return;

    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return;

    const clearPendingTimer = () => {
      if (loadMoreTimerRef.current !== null) {
        window.clearTimeout(loadMoreTimerRef.current);
        loadMoreTimerRef.current = null;
      }
      setWaitingLoadMore(false);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const isVisible = Boolean(entries[0]?.isIntersecting);
        if (isVisible && !fetchingMoreRef.current) {
          if (loadMoreTimerRef.current === null) {
            setWaitingLoadMore(true);
            loadMoreTimerRef.current = window.setTimeout(() => {
              loadMoreTimerRef.current = null;
              setWaitingLoadMore(false);
              if (!fetchingMoreRef.current) {
                void fetchVideos(page + 1, true);
              }
            }, 2000);
          }
        } else if (!isVisible) {
          clearPendingTimer();
        }
      },
      { rootMargin: '0px', threshold: 0.1 }
    );

    observer.observe(sentinel);
    return () => {
      observer.disconnect();
      clearPendingTimer();
    };
  }, [activeTab, fetchVideos, loading, loadingMore, page, routeSlug, totalPages]);

  // Load Shorts when Shorts tab is active
  useEffect(() => {
    if (activeTab !== 'shorts') return;
    if (lastShortsSeedRef.current === shuffleSeed && shorts.length > 0) return;

    let cancelled = false;
    setShortsLoading(true);
    fetch(`/api/shorts?seed=${shuffleSeed}`)
      .then((r) => {
        if (!r.ok) throw new Error('Failed to load shorts');
        return r.json() as Promise<ShortsApiResponse>;
      })
      .then((data) => {
        if (cancelled) return;
        lastShortsSeedRef.current = shuffleSeed;
        setShorts(mergeShortsWithCloud(data.shorts || [], cloudStateRef.current, shuffleSeed));
      })
      .catch(() => {
        const cloudOnly = mergeShortsWithCloud([], cloudStateRef.current, shuffleSeed);
        if (!cancelled && cloudOnly.length > 0) {
          setShorts(cloudOnly);
        }
      })
      .finally(() => {
        if (!cancelled) setShortsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, shorts.length, shuffleSeed]);

  // Re-merge visible shorts when Firestore cloud state loads
  useEffect(() => {
    if (activeTab !== 'shorts') return;
    setShorts((prev) => {
      if (prev.length === 0 && !cloudState.cloudVideos.some((v) => v.isShort)) return prev;
      return mergeShortsWithCloud(prev, cloudState, shuffleSeed);
    });
  }, [activeTab, cloudState, shuffleSeed]);

  const recordServerView = useCallback(
    async (viewKey: string) => {
      if (!viewKey) return;
      setVideos((prev) =>
        prev.map((v) =>
          v.youtubeId === viewKey || v.id === viewKey
            ? { ...v, viewCount: (v.viewCount ?? 0) + 1 }
            : v
        )
      );
      setRightVideos((prev) =>
        prev.map((v) =>
          v.youtubeId === viewKey || v.id === viewKey
            ? { ...v, viewCount: (v.viewCount ?? 0) + 1 }
            : v
        )
      );
      setShorts((prev) =>
        prev.map((s) => (s.youtubeId === viewKey ? { ...s, viewCount: (s.viewCount ?? 0) + 1 } : s))
      );
      try {
        const res = await fetch(`/api/videos/${encodeURIComponent(viewKey)}/view`, {
          method: 'POST',
        });
        if (!res.ok) return;
        const data = (await res.json()) as { youtubeId: string; viewCount: number };
        if (typeof data.viewCount === 'number') {
          setVideos((prev) =>
            prev.map((v) =>
              v.youtubeId === data.youtubeId || v.id === data.youtubeId
                ? { ...v, viewCount: data.viewCount }
                : v
            )
          );
          setRightVideos((prev) =>
            prev.map((v) =>
              v.youtubeId === data.youtubeId || v.id === data.youtubeId
                ? { ...v, viewCount: data.viewCount }
                : v
            )
          );
          setShorts((prev) =>
            prev.map((s) => (s.youtubeId === data.youtubeId ? { ...s, viewCount: data.viewCount } : s))
          );
          updateSavedVideoViewCount(data.youtubeId, data.viewCount);
        }
      } catch {
        // ignore transient network failure
      }
    },
    [updateSavedVideoViewCount]
  );

  const trackAdView = useCallback((adId: string) => {
    void fetch(`/api/ads/${encodeURIComponent(adId)}/view`, { method: 'POST' }).catch(() => {});
  }, []);

  const trackAdClick = useCallback((adId: string) => {
    void fetch(`/api/ads/${encodeURIComponent(adId)}/click`, { method: 'POST' }).catch(() => {});
  }, []);

  const handlePlayVideo = useCallback(
    (video: VideoItem) => {
      setPlayingVideoId(video.id);
      recordWatch(video);
      void recordServerView(video.youtubeId || video.id);
    },
    [recordServerView, recordWatch]
  );

  const navigateToHome = useCallback(
    (tab: AppTab) => {
      if (typeof window !== 'undefined' && window.location.pathname !== '/') {
        window.history.pushState({}, '', '/');
      }
      setRouteSlug(null);
      setActiveTab(tab);
      setPlayingVideoId(null);
      if (tab === 'for-you') {
        setSelectedCategory('for-you');
      } else if (tab === 'home' && selectedCategory === 'for-you') {
        setSelectedCategory('all');
      }
      setShuffleSeed(Math.floor(Math.random() * 1_000_000_000) + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [selectedCategory]
  );

  const navigateToSlug = useCallback((slug: string) => {
    const clean = slug.replace(/^\/+|\/+$/g, '');
    if (!clean) return;
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', `/${clean}/`);
    }
    setRouteSlug(clean);
    setActiveTab('home');
    setPlayingVideoId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const displayedVideos = useMemo(() => {
    if (activeTab === 'saved') {
      if (!debouncedSearch) return savedVideos;
      const q = debouncedSearch.toLowerCase();
      return savedVideos.filter(
        (v) =>
          v.title.toLowerCase().includes(q) ||
          v.categoryLabel.toLowerCase().includes(q) ||
          v.channelHint.toLowerCase().includes(q)
      );
    }

    if (activeTab === 'for-you' || selectedCategory === 'for-you') {
      const seededJitter = (id: string) => {
        let h = shuffleSeed >>> 0;
        for (let i = 0; i < id.length; i++) {
          h = Math.imul(h ^ id.charCodeAt(i), 2654435761) >>> 0;
        }
        return (h % 9) - 4;
      };
      return [...videos].sort(
        (a, b) => scoreVideo(b) + seededJitter(b.id) - (scoreVideo(a) + seededJitter(a.id))
      );
    }

    return videos;
  }, [activeTab, debouncedSearch, savedVideos, scoreVideo, selectedCategory, shuffleSeed, videos]);

  const isPersonalizedView = activeTab === 'for-you' || selectedCategory === 'for-you';

  const displayedRightVideos = useMemo(() => {
    if (activeTab === 'shorts') return [] as VideoItem[];

    if (routeSlug) {
      const seen = new Set<string>(slugVideo ? [slugVideo.id] : []);
      const out: VideoItem[] = [];
      for (const item of [...slugRelated, ...rightVideos, ...videos]) {
        if (!seen.has(item.id)) {
          seen.add(item.id);
          out.push(item);
        }
        if (out.length >= 10) break;
      }
      return out;
    }

    if (activeTab === 'saved') {
      if (displayedVideos.length <= 4) return [] as VideoItem[];
      return displayedVideos.slice(Math.ceil(displayedVideos.length / 2));
    }

    if (rightVideos.length > 0) {
      return rightVideos;
    }

    if (displayedVideos.length > 2) {
      return displayedVideos.slice(1);
    }

    return [] as VideoItem[];
  }, [activeTab, displayedVideos, rightVideos, routeSlug, slugRelated, slugVideo, videos]);

  const handleSelectSideVideo = useCallback(
    (video: VideoItem) => {
      if (routeSlug) {
        navigateToSlug(video.slug);
        return;
      }
      if (displayedVideos.some((v) => v.id === video.id)) {
        handlePlayVideo(video);
        return;
      }
      setVideos((prev) => (prev.some((v) => v.id === video.id) ? prev : [video, ...prev]));
      handlePlayVideo(video);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [displayedVideos, handlePlayVideo, navigateToSlug, routeSlug]
  );

  const preloadVideoId = useMemo(() => {
    if (routeSlug || activeTab === 'shorts' || displayedVideos.length === 0) return null;
    if (!playingVideoId) {
      const first = displayedVideos[0];
      return first && detectVideoPlatform(first) === 'youtube' ? first.id : null;
    }
    const idx = displayedVideos.findIndex((v) => v.id === playingVideoId);
    if (idx >= 0 && idx + 1 < displayedVideos.length) {
      const next = displayedVideos[idx + 1];
      return next && detectVideoPlatform(next) === 'youtube' ? next.id : null;
    }
    return null;
  }, [activeTab, displayedVideos, playingVideoId, routeSlug]);

  // Proactively fetch next page when playing near end
  useEffect(() => {
    if (routeSlug || activeTab === 'shorts' || activeTab === 'saved') return;
    if (!playingVideoId || loading || loadingMore || page >= totalPages) return;
    const idx = displayedVideos.findIndex((v) => v.id === playingVideoId);
    if (idx >= 0 && idx + 3 >= displayedVideos.length) {
      void fetchVideos(page + 1, true);
    }
  }, [activeTab, displayedVideos, fetchVideos, loading, loadingMore, page, playingVideoId, routeSlug, totalPages]);

  const handleVideoEnded = useCallback(
    (finishedVideo: VideoItem) => {
      if (routeSlug) {
        if (slugRelated.length > 0) {
          handlePlayVideo(slugRelated[0]);
        } else {
          setPlayingVideoId(null);
        }
        return;
      }
      const idx = displayedVideos.findIndex((v) => v.id === finishedVideo.id);
      if (idx < 0) return;
      const nextVideo = displayedVideos[idx + 1];
      if (nextVideo) {
        handlePlayVideo(nextVideo);
      } else {
        setPlayingVideoId(null);
      }
    },
    [displayedVideos, handlePlayVideo, routeSlug, slugRelated]
  );

  const handleVideoUnavailable = useCallback(
    (videoId: string) => {
      if (playingVideoId === videoId) {
        const idx = displayedVideos.findIndex((v) => v.id === videoId);
        const nextVideo = idx >= 0 ? displayedVideos[idx + 1] : undefined;
        if (nextVideo) {
          handlePlayVideo(nextVideo);
        } else {
          setPlayingVideoId(null);
        }
      }
      setVideos((prev) => prev.filter((v) => v.id !== videoId));
      setRightVideos((prev) => prev.filter((v) => v.id !== videoId));
    },
    [displayedVideos, handlePlayVideo, playingVideoId]
  );

  const handleAdminDeleteVideo = useCallback(
    async (video: VideoItem) => {
      if (!adminVerified) return;
      try {
        const freshToken = auth.currentUser ? await auth.currentUser.getIdToken() : adminToken;
        if (!freshToken) {
          setAdminToken(null);
          return;
        }

        // Persist tombstone in Firestore so deletion survives GitHub pushes and server restarts
        await markVideoDeletedInCloud(video);

        const res = await fetch(`/api/videos/${encodeURIComponent(video.id)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${freshToken}` },
        });
        if (res.status === 401 || res.status === 403) {
          setAdminToken(null);
          setAdminNotice({ kind: 'error', text: 'Admin authorization required. Sign in via + Studio.' });
          return;
        }
        if (!res.ok && res.status !== 404) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          setAdminNotice({ kind: 'error', text: data?.error || 'Could not delete video from server.' });
          return;
        }

        setCloudState((prev) => {
          const nextDeleted = new Set(prev.deletedIds);
          nextDeleted.add(video.id);
          if (video.youtubeId) {
            nextDeleted.add(video.youtubeId);
            nextDeleted.add(`yt-${video.youtubeId}`);
          }
          const nextCloudIds = new Set(prev.cloudVideoIds);
          nextCloudIds.delete(video.id);
          return {
            cloudVideos: prev.cloudVideos.filter((v) => v.id !== video.id),
            deletedIds: nextDeleted,
            cloudVideoIds: nextCloudIds,
          };
        });

        if (playingVideoId === video.id) {
          setPlayingVideoId(null);
        }
        setVideos((prev) => prev.filter((v) => v.id !== video.id));
        setRightVideos((prev) => prev.filter((v) => v.id !== video.id));
        setSlugRelated((prev) => prev.filter((v) => v.id !== video.id));
        setTotalItems((prev) => Math.max(0, prev - 1));
        setAdminNotice({ kind: 'success', text: `Permanently deleted "${video.title}" (cloud + server).` });
        if (routeSlug && slugVideo?.id === video.id) {
          navigateToHome('home');
        }
      } catch {
        setAdminNotice({ kind: 'error', text: 'Error while deleting video from cloud/server.' });
      }
    },
    [adminToken, adminVerified, navigateToHome, playingVideoId, routeSlug, setAdminToken, slugVideo]
  );

  const adInterval = Math.max(1, adsState.inFeedInterval || 4);

  return (
    <div className="min-h-screen flex flex-col bg-[#FAFAFA] dark:bg-[#0C0E12] text-zinc-900 dark:text-zinc-100 transition-colors">
      {/* Compact Single-Row Top Bar (58px) */}
      <header className="sticky top-0 z-30 h-[58px] bg-white/95 dark:bg-[#0C0E12]/95 backdrop-blur-md border-b border-zinc-200/80 dark:border-zinc-800/80">
        <div className="max-w-[1920px] mx-auto h-full px-3 sm:px-5 flex items-center justify-between gap-4">
          {/* Zone 1: Custom Popaholics TV Logo Banner */}
          <button
            type="button"
            onClick={() => navigateToHome('home')}
            className="shrink-0 flex items-center rounded-xl bg-[#101018] px-2 py-1 border border-zinc-800/70 hover:opacity-95 transition-opacity focus-visible:outline-2 focus-visible:outline-[#E07E33]"
            aria-label="Popaholics TV Home"
          >
            <img
              src="/assets/aistudio/icon_82316362.png"
              alt="Popaholics TV — The Ultimate Acne Community"
              className="h-8 sm:h-9 w-auto object-contain select-none"
            />
          </button>

          {/* Zone 2: Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium" aria-label="Main navigation">
            <button
              type="button"
              onClick={() => navigateToHome('home')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors ${
                !routeSlug && activeTab === 'home' && legalModal !== 'contact'
                  ? 'text-zinc-900 dark:text-zinc-50 border-b-2 border-[#E07E33]'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => navigateToHome('for-you')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors ${
                !routeSlug && activeTab === 'for-you' && legalModal !== 'contact'
                  ? 'text-zinc-900 dark:text-zinc-50 border-b-2 border-[#E07E33]'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              For You
            </button>
            <button
              type="button"
              onClick={() => navigateToHome('shorts')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors ${
                !routeSlug && activeTab === 'shorts' && legalModal !== 'contact'
                  ? 'text-zinc-900 dark:text-zinc-50 border-b-2 border-[#E07E33]'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              Shorts
            </button>
            <button
              type="button"
              onClick={() => navigateToHome('saved')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors ${
                !routeSlug && activeTab === 'saved' && legalModal !== 'contact'
                  ? 'text-zinc-900 dark:text-zinc-50 border-b-2 border-[#E07E33]'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              Saved
            </button>
            <button
              type="button"
              onClick={() => setLegalModal('contact')}
              className={`py-1 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                legalModal === 'contact'
                  ? 'text-zinc-900 dark:text-zinc-50 border-b-2 border-[#E07E33]'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <Heart className="w-3.5 h-3.5 text-red-500 fill-red-500 shrink-0" aria-hidden="true" />
              <span>Contact Us</span>
              <Heart className="w-3.5 h-3.5 text-red-500 fill-red-500 shrink-0" aria-hidden="true" />
            </button>
          </nav>

          {/* Zone 3: Contact (mobile), Theme Toggle & + Studio Button */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLegalModal('contact')}
              className="md:hidden min-h-[38px] px-2.5 flex items-center gap-1 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 transition-colors whitespace-nowrap"
              aria-label="Contact Us"
            >
              <Heart className="w-3 h-3 text-red-500 fill-red-500 shrink-0" aria-hidden="true" />
              <span>Contact Us</span>
              <Heart className="w-3 h-3 text-red-500 fill-red-500 shrink-0" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 transition-colors"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            >
              {theme === 'dark' ? (
                <Sun className="w-5 h-5" aria-hidden="true" />
              ) : (
                <Moon className="w-5 h-5" aria-hidden="true" />
              )}
            </button>

            {adminVerified && (
              <button
                type="button"
                onClick={() => void handleSignOutAdmin()}
                className="min-h-[40px] px-2.5 sm:px-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-red-100/80 dark:hover:bg-red-900/40 transition-colors whitespace-nowrap shrink-0"
                title="Sign out Admin & hide Delete buttons"
                aria-label="Sign out Admin"
              >
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Lock Admin</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setShowStudioModal(true)}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
              aria-label="Open + Studio Admin Dashboard"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              <span>Studio</span>
            </button>
          </div>
        </div>
      </header>

      {adminNotice && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-16 md:bottom-5 right-4 z-40 max-w-sm rounded-xl px-4 py-2.5 text-xs font-medium shadow-lg border ${
            adminNotice.kind === 'error'
              ? 'bg-red-50 dark:bg-red-950/95 border-red-200 dark:border-red-800 text-red-700 dark:text-red-200'
              : 'bg-emerald-50 dark:bg-emerald-950/95 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200'
          }`}
        >
          {adminNotice.text}
        </div>
      )}

      {/* Main Content Container */}
      <main className="flex-1 w-full">
        {activeTab === 'shorts' && !routeSlug ? (
          <div className="max-w-[1320px] mx-auto px-3 sm:px-4 pt-3 pb-16 md:pb-6 overflow-hidden">
            <ShortsFeed
              shorts={shorts}
              loading={shortsLoading}
              likedIds={likedIds}
              onToggleLike={toggleLikeId}
              onRecordView={recordServerView}
            />
          </div>
        ) : (
          /* Full-Width 4-Column Layout: Left Ads | Center Big Feed | Right Scrollable Feed | Right Ads */
          <div className="w-full max-w-[1920px] mx-auto px-3 sm:px-5 pt-6 pb-8 flex justify-center xl:justify-between items-start gap-2.5 min-[1400px]:gap-3.5 min-[1640px]:gap-5">
            {/* Far Left Sidebar: 2 Sticky 300x250 Ad Boxes (hidden below 1280px) */}
            <div className="hidden xl:flex flex-col gap-5 w-[300px] shrink-0 sticky top-[78px] self-start">
              <SidebarAdBox
                ad={adsState.sidebar.left1}
                onTrackView={trackAdView}
                onTrackClick={trackAdClick}
              />
              <SidebarAdBox
                ad={adsState.sidebar.left2}
                onTrackView={trackAdView}
                onTrackClick={trackAdClick}
              />
            </div>

            {/* Center Column: Main Big Video Feed (scrolls freely up & down) */}
            <div className="w-full max-w-[660px] xl:flex-1 xl:min-w-[390px] xl:max-w-[680px] space-y-5">
              {routeSlug ? (
                /* Dedicated Root-Level /{slug}/ Video Page */
                <div className="space-y-5">
                  <button
                    type="button"
                    onClick={() => navigateToHome('home')}
                    className="min-h-[38px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#151921] text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
                  >
                    <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                    <span>Back to All Videos</span>
                  </button>

                  {slugLoading ? (
                    <div className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 overflow-hidden animate-pulse">
                      <div className="aspect-video w-full bg-zinc-200 dark:bg-zinc-800" />
                      <div className="p-5 space-y-3">
                        <div className="h-5 w-4/5 rounded bg-zinc-200 dark:bg-zinc-800" />
                        <div className="h-3.5 w-1/2 rounded bg-zinc-200 dark:bg-zinc-800" />
                      </div>
                    </div>
                  ) : slugNotFound || !slugVideo ? (
                    <div className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 p-8 text-center space-y-3">
                      <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                        Video Not Found
                      </h1>
                      <p className="text-sm text-zinc-500 dark:text-zinc-400">
                        The requested video permalink <span className="font-mono">/{routeSlug}/</span> could not be found.
                      </p>
                      <button
                        type="button"
                        onClick={() => navigateToHome('home')}
                        className="min-h-[40px] px-5 rounded-xl bg-[#E07E33] text-white text-xs font-semibold"
                      >
                        Browse Feed
                      </button>
                    </div>
                  ) : (
                    <>
                      <VideoCard
                        video={slugVideo}
                        isPlaying={playingVideoId === slugVideo.id}
                        shouldPreload
                        isLiked={likedIds.includes(slugVideo.id)}
                        isSaved={savedVideos.some((v) => v.id === slugVideo.id)}
                        isAdmin={adminVerified}
                        onPlay={handlePlayVideo}
                        onEnded={handleVideoEnded}
                        onToggleLike={toggleLike}
                        onToggleSave={toggleSave}
                        onAdminDelete={adminVerified ? handleAdminDeleteVideo : undefined}
                      />

                      {adsState.inFeedAds.length > 0 && (
                        <InFeedAdSlot
                          slotKey={`slug-${slugVideo.slug}`}
                          placementIndex={1}
                          activeAds={adsState.inFeedAds}
                          onTrackView={trackAdView}
                          onTrackClick={trackAdClick}
                        />
                      )}

                      {slugRelated.length > 0 && (
                        <section className="space-y-4 pt-2">
                          <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                            More in {slugVideo.categoryLabel}
                          </h2>
                          {slugRelated.map((rel, idx) => (
                            <VideoCard
                              key={rel.id}
                              video={rel}
                              colorIndex={idx + 1}
                              isPlaying={playingVideoId === rel.id}
                              isLiked={likedIds.includes(rel.id)}
                              isSaved={savedVideos.some((v) => v.id === rel.id)}
                              isAdmin={adminVerified}
                              onPlay={handlePlayVideo}
                              onOpenSlug={(v) => navigateToSlug(v.slug)}
                              onEnded={handleVideoEnded}
                              onToggleLike={toggleLike}
                              onToggleSave={toggleSave}
                              onAdminDelete={adminVerified ? handleAdminDeleteVideo : undefined}
                            />
                          ))}
                        </section>
                      )}
                    </>
                  )}
                </div>
              ) : (
                /* Main Infinite Feed */
                <>
                  {/* Prominent Search Bar */}
                  <section aria-label="Search videos" className="space-y-3">
                    <div className="relative">
                      <Search
                        className="w-5 h-5 text-zinc-400 dark:text-zinc-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        ref={searchInputRef}
                        type="search"
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder="Search videos (e.g., Blackhead, Cyst, Acne)..."
                        className="w-full min-h-[48px] pl-11 pr-11 rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 text-sm sm:text-base text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-[#E07E33] dark:focus:border-[#EE8B42] transition-colors"
                        aria-label="Search videos"
                      />
                      {searchInput && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchInput('');
                            searchInputRef.current?.focus();
                          }}
                          className="min-h-[44px] min-w-[44px] flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                          aria-label="Clear search"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </section>

                  {/* Contextual Header */}
                  {(activeTab === 'saved' || isPersonalizedView || Boolean(debouncedSearch)) && (
                    <div>
                      <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50 text-balance">
                        {activeTab === 'saved'
                          ? 'Saved Videos'
                          : isPersonalizedView
                          ? 'For You Feed'
                          : `Results for "${debouncedSearch}"`}
                      </h1>
                      <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 mt-0.5">
                        {activeTab === 'saved'
                          ? `${savedVideos.length} ${savedVideos.length === 1 ? 'video' : 'videos'} saved in your library`
                          : isPersonalizedView
                          ? `Ranked by ${preferredCategories.length} selected topics and watch history`
                          : 'Search results'}
                        {activeTab !== 'saved' && totalItems > 0 && (
                          <span className="font-mono tabular-nums">
                            {' '}· {totalItems.toLocaleString('en-US')} {totalItems === 1 ? 'video' : 'videos'}
                          </span>
                        )}
                      </p>
                    </div>
                  )}

                  {/* Feed Content */}
                  {loading ? (
                    <div className="flex flex-col gap-5">
                      {[1, 2, 3].map((n) => (
                        <div
                          key={n}
                          className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 overflow-hidden animate-pulse"
                        >
                          <div className="aspect-video w-full bg-zinc-200 dark:bg-zinc-800" />
                          <div className="p-5 space-y-3">
                            <div className="h-5 w-4/5 rounded bg-zinc-200 dark:bg-zinc-800" />
                            <div className="h-3.5 w-1/2 rounded bg-zinc-200 dark:bg-zinc-800" />
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : fetchError ? (
                    <div className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 p-8 text-center space-y-3">
                      <p className="text-sm text-zinc-600 dark:text-zinc-300">{fetchError}</p>
                      <button
                        type="button"
                        onClick={() => void fetchVideos(1, false)}
                        className="min-h-[44px] px-5 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-medium"
                      >
                        Try Again
                      </button>
                    </div>
                  ) : displayedVideos.length === 0 ? (
                    <div className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 p-8 text-center space-y-3">
                      <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
                        {activeTab === 'saved' ? 'No saved videos yet' : 'No videos matched your search'}
                      </p>
                      <p className="text-sm text-zinc-500 dark:text-zinc-400">
                        {activeTab === 'saved'
                          ? 'Tap Save under any video to keep it in your library.'
                          : 'Try a different keyword or clear your search.'}
                      </p>
                      {(debouncedSearch || selectedCategory !== 'all') && activeTab !== 'saved' && (
                        <button
                          type="button"
                          onClick={() => {
                            setSearchInput('');
                            setSelectedCategory('all');
                            setActiveTab('home');
                          }}
                          className="min-h-[44px] px-5 rounded-xl bg-[#C8641B] dark:bg-[#E07E33] text-white text-sm font-medium"
                        >
                          Show All Videos
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-5">
                      {displayedVideos.map((video, idx) => (
                        <React.Fragment key={video.id}>
                          <VideoCard
                            video={video}
                            colorIndex={idx}
                            isPlaying={playingVideoId === video.id}
                            shouldPreload={preloadVideoId === video.id}
                            isLiked={likedIds.includes(video.id)}
                            isSaved={savedVideos.some((v) => v.id === video.id)}
                            isAdmin={adminVerified}
                            personalReason={isPersonalizedView ? getPersonalReason(video) : undefined}
                            onPlay={handlePlayVideo}
                            onOpenSlug={(v) => navigateToSlug(v.slug)}
                            onEnded={handleVideoEnded}
                            onToggleLike={toggleLike}
                            onToggleSave={toggleSave}
                            onAdminDelete={adminVerified ? handleAdminDeleteVideo : undefined}
                            onUnavailable={activeTab === 'saved' ? undefined : handleVideoUnavailable}
                          />
                          {(idx + 1) % adInterval === 0 && (
                            <InFeedAdSlot
                              slotKey={`feed-${activeTab}-${idx + 1}`}
                              placementIndex={Math.floor((idx + 1) / adInterval)}
                              activeAds={adsState.inFeedAds}
                              onTrackView={trackAdView}
                              onTrackClick={trackAdClick}
                            />
                          )}
                        </React.Fragment>
                      ))}

                      {activeTab !== 'saved' && page < totalPages && (
                        <div ref={loadMoreSentinelRef} className="py-3" aria-live="polite">
                          {loadingMore ? (
                            <div className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 overflow-hidden animate-pulse">
                              <div className="aspect-video w-full bg-zinc-200 dark:bg-zinc-800" />
                              <div className="p-5 space-y-3">
                                <div className="h-5 w-3/4 rounded bg-zinc-200 dark:bg-zinc-800" />
                                <div className="h-3.5 w-1/2 rounded bg-zinc-200 dark:bg-zinc-800" />
                              </div>
                            </div>
                          ) : waitingLoadMore ? (
                            <div className="flex items-center justify-center gap-3 rounded-xl border border-zinc-200/80 dark:border-zinc-800/80 bg-white/80 dark:bg-[#151921]/80 px-4 py-2.5 text-xs text-zinc-600 dark:text-zinc-300">
                              <span className="inline-block w-3.5 h-3.5 rounded-full border-2 border-[#E07E33] border-t-transparent animate-spin" aria-hidden="true" />
                              <span>Loading more videos...</span>
                            </div>
                          ) : (
                            <div className="h-2" />
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Right Scrollable Video Feed (between Center Video & Right Ads; scrolls and loads more with page) */}
            <SideUpNextRail
              title="More Videos"
              videos={displayedRightVideos}
              playingVideoId={playingVideoId}
              loading={loading && !routeSlug}
              loadingMore={loadingMore}
              waitingLoadMore={waitingLoadMore}
              onSelectVideo={handleSelectSideVideo}
            />

            {/* Far Right Sidebar: 2 Sticky 300x250 Ad Boxes (hidden below 1280px) */}
            <div className="hidden xl:flex flex-col gap-5 w-[300px] shrink-0 sticky top-[78px] self-start">
              <SidebarAdBox
                ad={adsState.sidebar.right1}
                onTrackView={trackAdView}
                onTrackClick={trackAdClick}
              />
              <SidebarAdBox
                ad={adsState.sidebar.right2}
                onTrackView={trackAdView}
                onTrackClick={trackAdClick}
              />
            </div>
          </div>
        )}
      </main>

      {/* Clean SEO Footer (Privacy Policy, Terms, Contact Us, Sitemap, Affiliate Disclosure) */}
      <FooterSection
        settings={siteSettings}
        activeModal={legalModal}
        onOpenModal={setLegalModal}
        hideFooter={activeTab === 'shorts'}
      />

      {/* Mobile Bottom Navigation Bar (hidden on md+ desktop so zero sticky bottom clutter on desktop) */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-14 pb-safe bg-white/95 dark:bg-[#0C0E12]/95 backdrop-blur-md border-t border-zinc-200/80 dark:border-zinc-800/80 grid grid-cols-4 items-center"
      >
        <button
          type="button"
          onClick={() => navigateToHome('home')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
            !routeSlug && activeTab === 'home'
              ? 'text-[#C8641B] dark:text-[#EE8B42]'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Home className="w-5 h-5" aria-hidden="true" />
          <span className="text-[10px] font-medium tracking-tight">Home</span>
        </button>

        <button
          type="button"
          onClick={() => navigateToHome('for-you')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
            !routeSlug && activeTab === 'for-you'
              ? 'text-[#C8641B] dark:text-[#EE8B42]'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Sparkles className="w-5 h-5" aria-hidden="true" />
          <span className="text-[10px] font-medium tracking-tight">For You</span>
        </button>

        <button
          type="button"
          onClick={() => navigateToHome('shorts')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
            !routeSlug && activeTab === 'shorts'
              ? 'text-[#C8641B] dark:text-[#EE8B42]'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Film className="w-5 h-5" aria-hidden="true" />
          <span className="text-[10px] font-medium tracking-tight">Shorts</span>
        </button>

        <button
          type="button"
          onClick={() => navigateToHome('saved')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
            !routeSlug && activeTab === 'saved'
              ? 'text-[#C8641B] dark:text-[#EE8B42]'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <Bookmark className="w-5 h-5" aria-hidden="true" />
          <span className="text-[10px] font-medium tracking-tight">Saved</span>
        </button>
      </nav>

      {/* Google-Authenticated + Studio Dashboard Modal */}
      <AdminStudioModal
        open={showStudioModal}
        adminToken={adminToken}
        signedInEmail={adminUserEmail}
        onSetAdminToken={setAdminToken}
        onSignOutAdmin={handleSignOutAdmin}
        onClose={() => setShowStudioModal(false)}
        onNavigateSlug={(slug) => navigateToSlug(slug)}
        onConfigUpdated={() => {
          void fetchPublicBootstrap();
        }}
        onCatalogUpdated={() => {
          void refreshCloudState().then(() => {
            lastShortsSeedRef.current = null;
            if (shuffleSeed !== 0) {
              setShuffleSeed(0);
            } else {
              void fetchVideos(1, false, 0);
            }
            fetch('/api/shorts?seed=0')
              .then((r) => (r.ok ? r.json() : null))
              .then((data: ShortsApiResponse | null) => {
                if (data?.shorts) {
                  setShorts(mergeShortsWithCloud(data.shorts, cloudStateRef.current, 0));
                }
              })
              .catch(() => {});
          });
        }}
      />
    </div>
  );
}
