import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  BookOpen,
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
import { preloadYouTubeIframeApi } from './components/InlineYouTubePlayer';
import { ShortsFeed } from './components/ShortsFeed';
import { SidebarAdBox } from './components/SidebarAdBox';
import { VideoCard } from './components/VideoCard';
import { SkincareGuidesView } from './components/SkincareGuidesView';
import { fetchBlogs } from './services/blogsApi';
import {
  auth,
  consumeGoogleRedirectPendingFlag,
  isExplicitAuthSessionActive,
  onIdTokenChanged,
  resolveGoogleRedirectResult,
  signOutGoogle,
} from './firebase';
import { usePersonalization } from './hooks/usePersonalization';
import { useTheme } from './hooks/useTheme';
import {
  fetchCommentCountsMap,
  normalizeCommentVideoId,
} from './services/commentsApi';
import {
  initVisitorAnalyticsSession,
  trackAnalyticsVideoWatch,
} from './services/analyticsTracker';
import {
  MAX_RICH_DESCRIPTION_LENGTH,
  plainTextFromRichHtml,
  sanitizeRichDescriptionHtml,
} from './utils/richDescription';
import { detectVideoPlatform } from './utils/videoPlatform';
import type {
  AdminAuthStatus,
  AdsConfig,
  BlogPostItem,
  PublicBootstrapResponse,
  ShortItem,
  ShortsApiResponse,
  SiteSettings,
  VideoCategoryId,
  VideoItem,
  VideosApiResponse,
} from './types';

type AppTab = 'home' | 'skincare-guides' | 'shorts' | 'saved';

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
    'As an Amazon Associate I earn from qualifying purchases. Content on this site is for informational purposes only and is not medical advice.',
  copyrightText: '© 2026 Popaholics TV. All rights reserved.',
};

const RESERVED_ROUTE_PREFIXES = new Set([
  'api',
  'assets',
  'src',
  'node_modules',
  '@vite',
  '@fs',
  'sitemap.xml',
]);

function readRouteFromLocation(): {
  tab: AppTab;
  routeSlug: string | null;
  blogSlug: string | null;
} {
  if (typeof window === 'undefined') {
    return { tab: 'home', routeSlug: null, blogSlug: null };
  }
  let cleaned = window.location.pathname.replace(/^\/+|\/+$/g, '');
  if (!cleaned || cleaned === 'sitemap.xml') {
    return { tab: 'home', routeSlug: null, blogSlug: null };
  }
  const firstSegment = cleaned.split('/')[0]?.toLowerCase() || '';
  if (RESERVED_ROUTE_PREFIXES.has(firstSegment)) {
    return { tab: 'home', routeSlug: null, blogSlug: null };
  }
  if (cleaned === 'guides') {
    return { tab: 'skincare-guides', routeSlug: null, blogSlug: null };
  }
  if (cleaned.startsWith('guides/')) {
    const rest = cleaned.slice('guides/'.length).replace(/\/+$/g, '');
    if (rest && !rest.includes('/')) {
      return { tab: 'skincare-guides', routeSlug: null, blogSlug: rest };
    }
    return { tab: 'skincare-guides', routeSlug: null, blogSlug: null };
  }
  // Strip legacy WordPress /video/ prefix and trailing slashes
  cleaned = cleaned.replace(/^video\/+/i, '').replace(/^\/+|\/+$/g, '');
  if (cleaned.includes('/')) {
    const parts = cleaned
      .split('/')
      .map((p) => p.trim())
      .filter(Boolean);
    cleaned = parts[parts.length - 1] || '';
  }
  if (!cleaned) {
    return { tab: 'home', routeSlug: null, blogSlug: null };
  }
  return { tab: 'home', routeSlug: cleaned, blogSlug: null };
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
    updateSavedVideoDescription,
    scoreVideo,
    getPersonalReason,
  } = usePersonalization();

  const initialRoute = useMemo(() => readRouteFromLocation(), []);
  const [activeTab, setActiveTab] = useState<AppTab>(initialRoute.tab);
  const [selectedCategory, setSelectedCategory] = useState<VideoCategoryId>('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [shorts, setShorts] = useState<ShortItem[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState(false);
  const [shortsLoading, setShortsLoading] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [playingVideoId, setPlayingVideoId] = useState<string | null>(null);
  const [shuffleSeed, setShuffleSeed] = useState<number>(() => Math.floor(Math.random() * 1_000_000_000) + 1);

  const [blogs, setBlogs] = useState<BlogPostItem[]>([]);
  const [blogsLoading, setBlogsLoading] = useState(false);
  const [blogSlug, setBlogSlug] = useState<string | null>(initialRoute.blogSlug);

  const loadBlogsFeed = useCallback(async () => {
    setBlogsLoading(true);
    try {
      const data = await fetchBlogs();
      setBlogs(data);
    } catch {
      setBlogs([]);
    } finally {
      setBlogsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadBlogsFeed();
  }, [loadBlogsFeed]);

  // Single-video /{slug}/ state
  const [routeSlug, setRouteSlug] = useState<string | null>(initialRoute.routeSlug);
  const [slugVideo, setSlugVideo] = useState<VideoItem | null>(null);
  const [slugRelated, setSlugRelated] = useState<VideoItem[]>([]);
  const [slugSuggestions, setSlugSuggestions] = useState<VideoItem[]>([]);
  const [slugMatchType, setSlugMatchType] = useState<'exact' | 'fuzzy' | 'suggestions' | null>(null);
  const [slugQueryText, setSlugQueryText] = useState('');
  const [slugLoading, setSlugLoading] = useState(false);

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
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [idleFocusIndex, setIdleFocusIndex] = useState(0);

  useEffect(() => {
    if (!adminNotice) return;
    const timer = window.setTimeout(() => setAdminNotice(null), 4000);
    return () => window.clearTimeout(timer);
  }, [adminNotice]);

  const setAdminToken = useCallback((nextToken: string | null, email?: string | null) => {
    setAdminTokenState(nextToken);
    setAdminVerified(Boolean(nextToken));
    if (!nextToken) {
      setAdminUserEmail(null);
    } else if (email !== undefined) {
      setAdminUserEmail(email);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const hadRedirectPending = consumeGoogleRedirectPendingFlag();

    void resolveGoogleRedirectResult()
      .then((user) => {
        if (!cancelled && (hadRedirectPending || user)) {
          setShowStudioModal(true);
        }
      })
      .catch(() => {
        if (!cancelled && hadRedirectPending) {
          setShowStudioModal(true);
        }
      });

    const unsubscribe = onIdTokenChanged(auth, async (user) => {
      if (cancelled) return;
      if (!user || !isExplicitAuthSessionActive()) {
        setAdminTokenState(null);
        setAdminVerified(false);
        setAdminUserEmail(null);
        return;
      }

      try {
        const idToken = await user.getIdToken();
        if (cancelled) return;
        const res = await fetch('/api/admin/status', {
          cache: 'no-store',
          headers: { Authorization: `Bearer ${idToken}` },
        });
        if (cancelled) return;
        if (res.ok) {
          const status = (await res.json()) as AdminAuthStatus;
          if (status.authenticated && status.authorized) {
            setAdminTokenState(idToken);
            setAdminVerified(true);
            setAdminUserEmail(status.email || user.email || null);
            return;
          }
        }
        setAdminTokenState(null);
        setAdminVerified(false);
        setAdminUserEmail(user.email || null);
      } catch {
        if (!cancelled) {
          setAdminTokenState(null);
          setAdminVerified(false);
        }
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const handleSignOutAdmin = useCallback(async () => {
    setAdminTokenState(null);
    setAdminVerified(false);
    setAdminUserEmail(null);
    try {
      await signOutGoogle();
    } catch {
      // ignore sign-out errors
    }
  }, []);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);
  const feedCardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const lastKeyNavRef = useRef<{ index: number; at: number } | null>(null);
  const fetchingMoreRef = useRef(false);
  const feedRequestSeqRef = useRef(0);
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

  useEffect(() => {
    preloadYouTubeIframeApi();
    void fetchPublicBootstrap();
    void fetchCommentCountsMap()
      .then((counts) => setCommentCounts(counts))
      .catch(() => {});
  }, [fetchPublicBootstrap]);

  useEffect(() => {
    return initVisitorAnalyticsSession();
  }, []);

  // Listen for browser back/forward navigation between /, /guides/, /guides/{slug}/, and /{slug}/
  useEffect(() => {
    const onPopState = () => {
      const next = readRouteFromLocation();
      setRouteSlug(next.routeSlug);
      setBlogSlug(next.blogSlug);
      if (next.routeSlug) {
        setActiveTab('home');
      } else if (next.tab === 'skincare-guides') {
        setActiveTab('skincare-guides');
      } else {
        setActiveTab((prev) => (prev === 'skincare-guides' ? 'home' : prev));
      }
      setPlayingVideoId(null);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Load single video (exact, fuzzy word-similarity match, or closest keyword suggestions) when on /{slug}/ route
  useEffect(() => {
    if (!routeSlug) {
      setSlugVideo(null);
      setSlugRelated([]);
      setSlugSuggestions([]);
      setSlugMatchType(null);
      setSlugQueryText('');
      return;
    }

    let cancelled = false;
    setSlugLoading(true);
    setSlugMatchType(null);

    fetch(`/api/video-by-slug/${encodeURIComponent(routeSlug)}`)
      .then((res) => {
        if (!res.ok) throw new Error('Failed to resolve permalink');
        return res.json() as Promise<{
          matchType?: 'exact' | 'fuzzy' | 'suggestions';
          cleanedSlug?: string;
          queryText?: string;
          video?: VideoItem | null;
          related?: VideoItem[];
          suggestions?: VideoItem[];
        }>;
      })
      .then((data) => {
        if (cancelled) return;
        const nextQuery = data.queryText || routeSlug.replace(/[-_]+/g, ' ');
        setSlugQueryText(nextQuery);
        if (data.video) {
          setSlugVideo(data.video);
          setSlugRelated(data.related || []);
          setSlugSuggestions([]);
          setSlugMatchType(data.matchType || 'exact');
          setPlayingVideoId(data.video.id);
          const slugViewKey = data.video.youtubeId || data.video.id;
          if (slugViewKey) {
            void fetch(`/api/videos/${encodeURIComponent(slugViewKey)}/view`, {
              method: 'POST',
            })
              .then((r) => (r.ok ? r.json() : null))
              .then((vData: { youtubeId?: string; viewCount?: number } | null) => {
                if (vData && typeof vData.viewCount === 'number') {
                  setSlugVideo((prev) =>
                    prev && (prev.youtubeId === vData.youtubeId || prev.id === vData.youtubeId)
                      ? { ...prev, viewCount: vData.viewCount }
                      : prev
                  );
                }
              })
              .catch(() => {});
          }
          trackAnalyticsVideoWatch({
            videoId: data.video.id || data.video.youtubeId,
            videoTitle: data.video.title,
            videoSlug: data.video.slug,
            categoryLabel: data.video.categoryLabel,
          });
          if (typeof window !== 'undefined' && data.video.slug) {
            const canonicalPath = `/${data.video.slug}/`;
            if (window.location.pathname !== canonicalPath) {
              window.history.replaceState({}, '', canonicalPath);
            }
          }
        } else {
          setSlugVideo(null);
          setSlugRelated([]);
          setSlugSuggestions(data.suggestions || []);
          setSlugMatchType('suggestions');
          setPlayingVideoId(null);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setSlugVideo(null);
        setSlugRelated([]);
        setSlugSuggestions([]);
        setSlugMatchType('suggestions');
        setSlugQueryText(routeSlug.replace(/[-_]+/g, ' '));
      })
      .finally(() => {
        if (!cancelled) setSlugLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [routeSlug]);

  // Dynamically sync <title>, <meta description>, og tags, and VideoObject/Article JSON-LD schema
  useEffect(() => {
    const activeGuide =
      !routeSlug && activeTab === 'skincare-guides' && blogSlug
        ? blogs.find((b) => b.slug === blogSlug) || null
        : null;

    const activeDocTitle = slugVideo
      ? `${slugVideo.title} — Popaholics TV`
      : routeSlug && slugMatchType === 'suggestions' && slugQueryText
      ? `Related Videos for "${slugQueryText}" — Popaholics TV`
      : activeGuide
      ? `${activeGuide.title} — Skincare Guides | Popaholics TV`
      : activeTab === 'skincare-guides' && !routeSlug
      ? 'Skincare Guides & Clinical Pore Care Library — Popaholics TV'
      : siteSettings.siteTitle;

    const slugPlainDesc = slugVideo ? plainTextFromRichHtml(slugVideo.description || '') : '';
    const activeDesc = slugVideo
      ? slugPlainDesc || `${slugVideo.title} · ${slugVideo.categoryLabel} video on Popaholics TV.`
      : routeSlug && slugMatchType === 'suggestions' && slugQueryText
      ? `Browse skincare and extraction videos related to ${slugQueryText} on Popaholics TV.`
      : activeGuide
      ? activeGuide.summary || activeGuide.subtitle || siteSettings.metaDescription
      : activeTab === 'skincare-guides' && !routeSlug
      ? 'Explore 50+ evidence-based dermatology guides covering safe blackhead extraction, pore science, cysts, acne treatments, and calming spa recovery.'
      : siteSettings.metaDescription;

    document.title = activeDocTitle;

    const setMeta = (selector: string, content: string) => {
      const el = document.querySelector(selector);
      if (el) el.setAttribute('content', content);
    };
    setMeta('meta[name="description"]', activeDesc);
    setMeta('meta[property="og:title"]', activeDocTitle);
    setMeta('meta[property="og:description"]', activeDesc);

    const existingVideoJsonLd = document.getElementById('video-jsonld');
    if (slugVideo) {
      const script = existingVideoJsonLd || document.createElement('script');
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
      if (!existingVideoJsonLd) {
        document.head.appendChild(script);
      }
    } else if (existingVideoJsonLd) {
      existingVideoJsonLd.remove();
    }

    const existingArticleJsonLd = document.getElementById('article-jsonld');
    if (activeGuide) {
      const script = existingArticleJsonLd || document.createElement('script');
      script.id = 'article-jsonld';
      script.setAttribute('type', 'application/ld+json');
      script.textContent = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: activeGuide.title,
        description: activeDesc,
        image: activeGuide.coverImageUrl
          ? [`${window.location.origin}${activeGuide.coverImageUrl.startsWith('/') ? '' : '/'}${activeGuide.coverImageUrl}`]
          : undefined,
        datePublished: activeGuide.publishedAt,
        author: {
          '@type': 'Person',
          name: activeGuide.authorName,
        },
        publisher: {
          '@type': 'Organization',
          name: 'Popaholics TV',
        },
        mainEntityOfPage: `${window.location.origin}/guides/${activeGuide.slug}/`,
      });
      if (!existingArticleJsonLd) {
        document.head.appendChild(script);
      }
    } else if (existingArticleJsonLd) {
      existingArticleJsonLd.remove();
    }
  }, [activeTab, blogSlug, blogs, routeSlug, siteSettings.metaDescription, siteSettings.siteTitle, slugMatchType, slugQueryText, slugVideo]);

  // Debounce search input
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 320);
    return () => clearTimeout(timer);
  }, [searchInput]);

  // Fetch main video feed whenever category/search/seed changes
  const fetchVideos = useCallback(
    async (targetPage: number, append: boolean, seedOverride?: number) => {
      if (append) {
        if (fetchingMoreRef.current) return;
        fetchingMoreRef.current = true;
        setLoadingMore(true);
        setLoadMoreError(false);
      } else {
        feedRequestSeqRef.current += 1;
        fetchingMoreRef.current = false;
        setLoading(true);
        setLoadingMore(false);
        setLoadMoreError(false);
      }
      const reqSeq = feedRequestSeqRef.current;
      setFetchError(null);

      try {
        const effectiveCategory = selectedCategory;
        const activeSeed =
          typeof seedOverride === 'number' && seedOverride > 0
            ? seedOverride
            : shuffleSeed > 0
            ? shuffleSeed
            : 1;

        const params = new URLSearchParams({
          page: String(targetPage),
          per_page: effectiveCategory === 'all' ? '12' : '16',
          category: effectiveCategory,
          seed: String(activeSeed),
        });
        if (debouncedSearch) {
          params.set('search', debouncedSearch);
        }

        const res = await fetch(`/api/videos?${params.toString()}`, { cache: 'no-store' });
        if (!res.ok) throw new Error('Failed to load videos');
        const data = (await res.json()) as VideosApiResponse;

        if (reqSeq !== feedRequestSeqRef.current) return;

        if (!append) {
          setVideos(data.videos);
          setTotalItems(data.totalItems);
        } else {
          setVideos((prev) => {
            const existingIds = new Set(prev.map((v) => v.id));
            return [...prev, ...data.videos.filter((v) => !existingIds.has(v.id))];
          });
          setTotalItems(data.totalItems);
        }
        setPage(data.page);
        setTotalPages(append && data.videos.length === 0 ? data.page : data.totalPages);
      } catch {
        if (reqSeq !== feedRequestSeqRef.current) return;
        if (!append) {
          setFetchError('Connection issue while loading videos.');
        } else {
          setLoadMoreError(true);
        }
      } finally {
        if (reqSeq === feedRequestSeqRef.current) {
          setLoading(false);
          setLoadingMore(false);
          fetchingMoreRef.current = false;
        }
      }
    },
    [debouncedSearch, selectedCategory, shuffleSeed]
  );

  useEffect(() => {
    if (!routeSlug && activeTab === 'home') {
      void fetchVideos(1, false);
    }
  }, [activeTab, debouncedSearch, fetchVideos, routeSlug, selectedCategory]);

  // Infinite scroll: trigger reliably via IntersectionObserver + viewport position fallback
  useEffect(() => {
    if (routeSlug || activeTab !== 'home') return;
    if (loading || loadingMore || loadMoreError || page >= totalPages) return;

    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return;

    let rafId: number | null = null;
    const triggerNextPage = () => {
      if (fetchingMoreRef.current) return;
      void fetchVideos(page + 1, true);
    };

    const checkPosition = () => {
      rafId = null;
      if (fetchingMoreRef.current) return;
      const rect = sentinel.getBoundingClientRect();
      const viewportHeight = window.innerHeight || document.documentElement.clientHeight || 800;
      if (rect.top <= viewportHeight + 650) {
        triggerNextPage();
      }
    };

    const scheduleCheck = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(checkPosition);
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          triggerNextPage();
        }
      },
      { rootMargin: '650px 0px', threshold: 0 }
    );

    observer.observe(sentinel);
    window.addEventListener('scroll', scheduleCheck, { passive: true });
    document.addEventListener('scroll', scheduleCheck, { passive: true, capture: true });
    window.addEventListener('resize', scheduleCheck, { passive: true });

    // Also evaluate immediately in case the user is already scrolled near the bottom after a batch append
    scheduleCheck();

    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', scheduleCheck);
      document.removeEventListener('scroll', scheduleCheck, true);
      window.removeEventListener('resize', scheduleCheck);
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [activeTab, fetchVideos, loadMoreError, loading, loadingMore, page, routeSlug, totalPages]);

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
        setShorts(data.shorts || []);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setShortsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, shorts.length, shuffleSeed]);

  const recordServerView = useCallback(
    async (viewKey: string) => {
      if (!viewKey) return;
      const matchesKey = (v: { id: string; youtubeId: string }) =>
        v.youtubeId === viewKey || v.id === viewKey;

      setVideos((prev) =>
        prev.map((v) => (matchesKey(v) ? { ...v, viewCount: (v.viewCount ?? 0) + 1 } : v))
      );
      setShorts((prev) =>
        prev.map((s) => (matchesKey(s) ? { ...s, viewCount: (s.viewCount ?? 0) + 1 } : s))
      );
      setSlugVideo((prev) =>
        prev && matchesKey(prev) ? { ...prev, viewCount: (prev.viewCount ?? 0) + 1 } : prev
      );
      setSlugRelated((prev) =>
        prev.map((v) => (matchesKey(v) ? { ...v, viewCount: (v.viewCount ?? 0) + 1 } : v))
      );
      setSlugSuggestions((prev) =>
        prev.map((v) => (matchesKey(v) ? { ...v, viewCount: (v.viewCount ?? 0) + 1 } : v))
      );

      try {
        const res = await fetch(`/api/videos/${encodeURIComponent(viewKey)}/view`, {
          method: 'POST',
        });
        if (!res.ok) return;
        const data = (await res.json()) as { youtubeId: string; viewCount: number };
        if (typeof data.viewCount === 'number') {
          const matchesServer = (v: { id: string; youtubeId: string }) =>
            v.youtubeId === data.youtubeId || v.id === data.youtubeId;
          setVideos((prev) =>
            prev.map((v) => (matchesServer(v) ? { ...v, viewCount: data.viewCount } : v))
          );
          setShorts((prev) =>
            prev.map((s) => (matchesServer(s) ? { ...s, viewCount: data.viewCount } : s))
          );
          setSlugVideo((prev) =>
            prev && matchesServer(prev) ? { ...prev, viewCount: data.viewCount } : prev
          );
          setSlugRelated((prev) =>
            prev.map((v) => (matchesServer(v) ? { ...v, viewCount: data.viewCount } : v))
          );
          setSlugSuggestions((prev) =>
            prev.map((v) => (matchesServer(v) ? { ...v, viewCount: data.viewCount } : v))
          );
          updateSavedVideoViewCount(data.youtubeId, data.viewCount);
        }
      } catch {
        // ignore transient network failure
      }
    },
    [updateSavedVideoViewCount]
  );

  const recordServerEngagement = useCallback(
    async (
      engageKey: string,
      action: 'like' | 'unlike' | 'save' | 'unsave' | 'share'
    ) => {
      if (!engageKey) return;
      const deltaPatch = <
        T extends {
          id: string;
          youtubeId: string;
          likeCount?: number;
          saveCount?: number;
          shareCount?: number;
        },
      >(
        item: T
      ): T => {
        if (item.youtubeId !== engageKey && item.id !== engageKey) return item;
        return {
          ...item,
          likeCount:
            action === 'like'
              ? (item.likeCount ?? 0) + 1
              : action === 'unlike'
                ? Math.max(0, (item.likeCount ?? 0) - 1)
                : item.likeCount,
          saveCount:
            action === 'save'
              ? (item.saveCount ?? 0) + 1
              : action === 'unsave'
                ? Math.max(0, (item.saveCount ?? 0) - 1)
                : item.saveCount,
          shareCount: action === 'share' ? (item.shareCount ?? 0) + 1 : item.shareCount,
        };
      };

      setVideos((prev) => prev.map(deltaPatch));
      setShorts((prev) => prev.map(deltaPatch));
      setSlugVideo((prev) => (prev ? deltaPatch(prev) : prev));
      setSlugRelated((prev) => prev.map(deltaPatch));
      setSlugSuggestions((prev) => prev.map(deltaPatch));

      try {
        const res = await fetch(`/api/videos/${encodeURIComponent(engageKey)}/engage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          key: string;
          likeCount: number;
          saveCount: number;
          shareCount: number;
        };
        const applyExact = <
          T extends {
            id: string;
            youtubeId: string;
            likeCount?: number;
            saveCount?: number;
            shareCount?: number;
          },
        >(
          item: T
        ): T =>
          item.youtubeId === data.key || item.id === data.key
            ? {
                ...item,
                likeCount: data.likeCount,
                saveCount: data.saveCount,
                shareCount: data.shareCount,
              }
            : item;

        setVideos((prev) => prev.map(applyExact));
        setShorts((prev) => prev.map(applyExact));
        setSlugVideo((prev) => (prev ? applyExact(prev) : prev));
        setSlugRelated((prev) => prev.map(applyExact));
        setSlugSuggestions((prev) => prev.map(applyExact));
      } catch {
        // ignore transient network failure
      }
    },
    []
  );

  const handleToggleLike = useCallback(
    (video: VideoItem) => {
      const wasLiked = likedIds.includes(video.id);
      toggleLike(video);
      void recordServerEngagement(video.youtubeId || video.id, wasLiked ? 'unlike' : 'like');
    },
    [likedIds, recordServerEngagement, toggleLike]
  );

  const handleToggleShortLike = useCallback(
    (shortId: string) => {
      const wasLiked = likedIds.includes(shortId);
      toggleLikeId(shortId);
      const matched = shorts.find((s) => s.id === shortId);
      void recordServerEngagement(
        matched?.youtubeId || shortId,
        wasLiked ? 'unlike' : 'like'
      );
    },
    [likedIds, recordServerEngagement, shorts, toggleLikeId]
  );

  const handleToggleSave = useCallback(
    (video: VideoItem) => {
      const wasSaved = savedVideos.some((v) => v.id === video.id);
      toggleSave(video);
      void recordServerEngagement(video.youtubeId || video.id, wasSaved ? 'unsave' : 'save');
    },
    [recordServerEngagement, savedVideos, toggleSave]
  );

  const handleShareVideo = useCallback(
    (video: VideoItem) => {
      void recordServerEngagement(video.youtubeId || video.id, 'share');
    },
    [recordServerEngagement]
  );

  const handleShareShort = useCallback(
    (short: ShortItem) => {
      void recordServerEngagement(short.youtubeId || short.id, 'share');
    },
    [recordServerEngagement]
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
      trackAnalyticsVideoWatch({
        videoId: video.id || video.youtubeId,
        videoTitle: video.title,
        videoSlug: video.slug,
        categoryLabel: video.categoryLabel,
      });
    },
    [recordServerView, recordWatch]
  );

  const handleRecordShortView = useCallback(
    (viewKey: string) => {
      void recordServerView(viewKey);
      const matchedShort = shorts.find((s) => s.youtubeId === viewKey || s.id === viewKey);
      trackAnalyticsVideoWatch({
        videoId: matchedShort?.id || viewKey,
        videoTitle: matchedShort?.title,
        categoryLabel: matchedShort?.categoryLabel || 'Shorts',
      });
    },
    [recordServerView, shorts]
  );

  const navigateToHome = useCallback(
    (tab: AppTab) => {
      const targetPath = tab === 'skincare-guides' ? '/guides/' : '/';
      if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
        window.history.pushState({}, '', targetPath);
      }
      setRouteSlug(null);
      setActiveTab(tab);
      setPlayingVideoId(null);
      if (tab === 'skincare-guides') {
        setBlogSlug(null);
      }
      setShuffleSeed(Math.floor(Math.random() * 1_000_000_000) + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  const navigateToGuideSlug = useCallback((slug: string | null) => {
    const clean = slug ? slug.replace(/^\/+|\/+$/g, '') : null;
    const targetPath = clean ? `/guides/${clean}/` : '/guides/';
    if (typeof window !== 'undefined' && window.location.pathname !== targetPath) {
      window.history.pushState({}, '', targetPath);
    }
    setRouteSlug(null);
    setActiveTab('skincare-guides');
    setBlogSlug(clean);
    setPlayingVideoId(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const navigateToSlug = useCallback((slug: string) => {
    const clean = slug.replace(/^\/+|\/+$/g, '');
    if (!clean) return;
    if (typeof window !== 'undefined') {
      window.history.pushState({}, '', `/${clean}/`);
    }
    setRouteSlug(clean);
    setBlogSlug(null);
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

    return videos;
  }, [activeTab, debouncedSearch, savedVideos, shuffleSeed, videos]);

  const isPersonalizedView = false;

  // Keyboard ArrowDown / ArrowUp: step through feed videos one-by-one like Shorts
  feedCardRefs.current.length = displayedVideos.length;
  useEffect(() => {
    if (routeSlug || (activeTab !== 'home' && activeTab !== 'saved')) {
      return;
    }

    const getCurrentFeedIndex = (): number => {
      const now = Date.now();
      if (lastKeyNavRef.current && now - lastKeyNavRef.current.at < 750) {
        return Math.max(0, Math.min(displayedVideos.length - 1, lastKeyNavRef.current.index));
      }
      const targetY = window.innerHeight * 0.42;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < displayedVideos.length; i++) {
        const el = feedCardRefs.current[i];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const centerY = rect.top + rect.height / 2;
        const dist = Math.abs(centerY - targetY);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      return bestIdx;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (showStudioModal || legalModal !== null) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      if (displayedVideos.length === 0) return;

      e.preventDefault();
      const currentIdx = getCurrentFeedIndex();
      const delta = e.key === 'ArrowDown' ? 1 : -1;
      const nextIdx = Math.max(0, Math.min(displayedVideos.length - 1, currentIdx + delta));
      lastKeyNavRef.current = { index: nextIdx, at: Date.now() };

      const targetEl = feedCardRefs.current[nextIdx];
      targetEl?.scrollIntoView({ behavior: 'smooth', block: 'center' });

      if (playingVideoId !== null && nextIdx !== currentIdx) {
        const nextVideo = displayedVideos[nextIdx];
        if (nextVideo) handlePlayVideo(nextVideo);
      }

      if (
        e.key === 'ArrowDown' &&
        activeTab !== 'saved' &&
        nextIdx >= displayedVideos.length - 3 &&
        !loading &&
        !loadingMore &&
        page < totalPages
      ) {
        void fetchVideos(page + 1, true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeTab,
    displayedVideos,
    fetchVideos,
    handlePlayVideo,
    legalModal,
    loading,
    loadingMore,
    page,
    playingVideoId,
    routeSlug,
    showStudioModal,
    totalPages,
  ]);

  // Track viewport card focus while idle so scrolling to lower videos also preloads them immediately
  useEffect(() => {
    if (routeSlug || activeTab === 'shorts' || playingVideoId || displayedVideos.length === 0) {
      return;
    }
    let timer: number | null = null;
    const updateFocus = () => {
      const targetY = window.innerHeight * 0.42;
      let bestIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < displayedVideos.length; i++) {
        const el = feedCardRefs.current[i];
        if (!el) continue;
        const rect = el.getBoundingClientRect();
        const dist = Math.abs(rect.top + rect.height / 2 - targetY);
        if (dist < bestDist) {
          bestDist = dist;
          bestIdx = i;
        }
      }
      setIdleFocusIndex((prev) => (prev === bestIdx ? prev : bestIdx));
    };
    const onScroll = () => {
      if (timer !== null) return;
      timer = window.setTimeout(() => {
        timer = null;
        updateFocus();
      }, 150);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [activeTab, displayedVideos.length, playingVideoId, routeSlug]);

  // Always preload the next 2 YouTube videos below the active video (or top 2 visible when idle)
  const preloadVideoIds = useMemo(() => {
    const ids = new Set<string>();
    if (routeSlug || activeTab === 'shorts' || displayedVideos.length === 0) return ids;

    let startIdx = Math.max(0, Math.min(idleFocusIndex, displayedVideos.length - 1));
    if (playingVideoId) {
      const playingIdx = displayedVideos.findIndex((v) => v.id === playingVideoId);
      if (playingIdx < 0) return ids;
      startIdx = playingIdx + 1;
    }

    for (let i = startIdx; i < displayedVideos.length && ids.size < 2 && i < startIdx + 5; i++) {
      const candidate = displayedVideos[i];
      if (candidate && candidate.id !== playingVideoId && detectVideoPlatform(candidate) === 'youtube') {
        ids.add(candidate.id);
      }
    }
    return ids;
  }, [activeTab, displayedVideos, idleFocusIndex, playingVideoId, routeSlug]);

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
        if (slugVideo && slugRelated.length > 0) {
          handlePlayVideo(slugRelated[0]);
        } else if (!slugVideo && slugSuggestions.length > 0) {
          const idx = slugSuggestions.findIndex((v) => v.id === finishedVideo.id);
          const next = idx >= 0 ? slugSuggestions[idx + 1] : slugSuggestions[0];
          if (next) handlePlayVideo(next);
          else setPlayingVideoId(null);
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
    [displayedVideos, handlePlayVideo, routeSlug, slugRelated, slugSuggestions, slugVideo]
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
    },
    [displayedVideos, handlePlayVideo, playingVideoId]
  );

  const handleAdminDeleteVideo = useCallback(
    async (video: VideoItem) => {
      const freshToken =
        (await auth.currentUser?.getIdToken().catch(() => null)) || adminToken;
      if (!adminVerified || !freshToken) return;
      try {
        const res = await fetch(`/api/videos/${encodeURIComponent(video.id)}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${freshToken}` },
        });
        if (res.status === 401 || res.status === 403) {
          setAdminToken(null);
          setAdminNotice({ kind: 'error', text: 'Admin session expired. Sign in via + Studio.' });
          return;
        }
        if (!res.ok && res.status !== 404) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          setAdminNotice({ kind: 'error', text: data?.error || 'Could not delete video from server.' });
          return;
        }

        if (playingVideoId === video.id) {
          setPlayingVideoId(null);
        }
        setVideos((prev) => prev.filter((v) => v.id !== video.id));
        setSlugRelated((prev) => prev.filter((v) => v.id !== video.id));
        setSlugSuggestions((prev) => prev.filter((v) => v.id !== video.id));
        setTotalItems((prev) => Math.max(0, prev - 1));
        setAdminNotice({ kind: 'success', text: `Permanently deleted "${video.title}".` });
        if (routeSlug && slugVideo?.id === video.id) {
          navigateToHome('home');
        }
      } catch {
        setAdminNotice({ kind: 'error', text: 'Error while deleting video from server.' });
      }
    },
    [adminToken, adminVerified, navigateToHome, playingVideoId, routeSlug, setAdminToken, slugVideo]
  );

  const handleCommentCountChange = useCallback((videoId: string, nextCount: number) => {
    const key = normalizeCommentVideoId(videoId);
    setCommentCounts((prev) => (prev[key] === nextCount ? prev : { ...prev, [key]: nextCount }));
  }, []);

  const handleAdminSaveDescription = useCallback(
    async (video: VideoItem, nextDescription: string) => {
      const freshToken =
        (await auth.currentUser?.getIdToken().catch(() => null)) || adminToken;
      if (!adminVerified || !freshToken) {
        throw new Error('Admin session required to save description.');
      }
      const cleanDesc = sanitizeRichDescriptionHtml(
        nextDescription,
        MAX_RICH_DESCRIPTION_LENGTH
      );

      const res = await fetch(`/api/admin/catalog/video/${encodeURIComponent(video.id)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${freshToken}`,
        },
        body: JSON.stringify({ description: cleanDesc }),
      });
      if (res.status === 401 || res.status === 403) {
        setAdminToken(null);
        throw new Error('Admin session expired. Please sign in again via + Studio.');
      }
      const data = (await res.json().catch(() => null)) as {
        video?: VideoItem;
        error?: string;
      } | null;
      if (!res.ok || !data?.video) {
        throw new Error(data?.error || 'Could not save description on server.');
      }

      const saved = data.video;
      setVideos((prev) =>
        prev.map((v) => (v.id === video.id ? { ...v, description: saved.description } : v))
      );
      setSlugVideo((prev) =>
        prev && prev.id === video.id ? { ...prev, description: saved.description } : prev
      );
      setSlugRelated((prev) =>
        prev.map((v) => (v.id === video.id ? { ...v, description: saved.description } : v))
      );
      setSlugSuggestions((prev) =>
        prev.map((v) => (v.id === video.id ? { ...v, description: saved.description } : v))
      );
      updateSavedVideoDescription(video.id, saved.description);
      setAdminNotice({
        kind: 'success',
        text: cleanDesc ? 'Video description saved.' : 'Video description cleared.',
      });
    },
    [adminToken, adminVerified, setAdminToken, updateSavedVideoDescription]
  );

  const adInterval = Math.max(1, adsState.inFeedInterval || 4);

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-clip flex flex-col bg-[#FAFAFA] dark:bg-[#0C0E12] text-zinc-900 dark:text-zinc-100 transition-colors">
      {/* Compact Single-Row Top Bar */}
      <header className="sticky top-0 z-30 w-full max-w-full overflow-x-clip h-[58px] md:h-[64px] bg-white/95 dark:bg-[#0C0E12]/95 backdrop-blur-md border-b border-zinc-200/80 dark:border-zinc-800/80">
        <div className="max-w-[1520px] mx-auto h-full px-2.5 sm:px-4 flex items-center justify-between gap-1.5 sm:gap-3 lg:gap-4">
          {/* Zone 1: Custom Transparent Popaholics TV Logo */}
          <button
            type="button"
            onClick={() => navigateToHome('home')}
            className="min-w-0 shrink flex items-center bg-transparent p-0 border-0 rounded-lg hover:opacity-95 transition-opacity focus-visible:outline-2 focus-visible:outline-[#E07E33]"
            aria-label="Popaholics TV Home"
          >
            <img
              src="/assets/aistudio/logo_transparent.png"
              alt="Popaholics TV — The Ultimate Acne Community"
              className="h-[46px] sm:h-[52px] md:h-[58px] w-auto max-w-full object-contain object-left select-none"
            />
          </button>

          {/* Zone 2: Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-4 lg:gap-6 text-sm font-medium shrink-0" aria-label="Main navigation">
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
              onClick={() => navigateToHome('skincare-guides')}
              className={`py-1 whitespace-nowrap shrink-0 transition-colors ${
                !routeSlug && activeTab === 'skincare-guides' && legalModal !== 'contact'
                  ? 'text-zinc-900 dark:text-zinc-50 border-b-2 border-[#E07E33]'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              Skincare Guides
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
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setLegalModal('contact')}
              className="md:hidden min-h-[36px] px-1.5 sm:px-2 flex items-center gap-1 rounded-lg text-[11px] font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 transition-colors whitespace-nowrap shrink-0"
              aria-label="Contact Us"
            >
              <Heart className="w-3 h-3 text-red-500 fill-red-500 shrink-0" aria-hidden="true" />
              <span>
                Contact<span className="hidden min-[380px]:inline"> Us</span>
              </span>
              <Heart className="w-3 h-3 text-red-500 fill-red-500 shrink-0" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="min-h-[36px] min-w-[36px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-xl text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 transition-colors shrink-0"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              title={theme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            >
              {theme === 'dark' ? (
                <Sun className="w-[18px] h-[18px] sm:w-5 sm:h-5" aria-hidden="true" />
              ) : (
                <Moon className="w-[18px] h-[18px] sm:w-5 sm:h-5" aria-hidden="true" />
              )}
            </button>

            {adminVerified && (
              <button
                type="button"
                onClick={() => void handleSignOutAdmin()}
                className="min-h-[36px] sm:min-h-[40px] px-2 sm:px-3 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/80 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-red-100/80 dark:hover:bg-red-900/40 transition-colors whitespace-nowrap shrink-0"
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
              className="min-h-[36px] sm:min-h-[40px] px-2.5 sm:px-3.5 rounded-xl bg-[#E07E33] text-white text-[11px] sm:text-xs font-semibold inline-flex items-center gap-1 sm:gap-1.5 hover:opacity-95 transition-opacity whitespace-nowrap shrink-0"
              aria-label="Open + Studio Admin Dashboard"
            >
              <Plus className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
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
      <main className="flex-1 w-full min-w-0 overflow-x-clip">
        {activeTab === 'shorts' && !routeSlug ? (
          <div className="max-w-[1320px] mx-auto px-3 sm:px-4 pt-3 pb-16 md:pb-6 overflow-hidden">
            <ShortsFeed
              shorts={shorts}
              loading={shortsLoading}
              likedIds={likedIds}
              onToggleLike={handleToggleShortLike}
              onShare={handleShareShort}
              onRecordView={handleRecordShortView}
            />
          </div>
        ) : activeTab === 'skincare-guides' && !routeSlug ? (
          <div className="w-full pb-16 md:pb-6">
            <SkincareGuidesView
              blogs={blogs}
              loading={blogsLoading}
              selectedSlug={blogSlug}
              onSelectSlug={navigateToGuideSlug}
            />
          </div>
        ) : (
          /* Centered Symmetrical 3-Column Layout: 300px + gap + 820px + gap + 300px */
          <div className="w-full max-w-[1520px] mx-auto px-3 sm:px-4 pt-4 sm:pt-6 pb-8 flex justify-center items-start gap-5 xl:gap-7">
            {/* Left Sidebar: 2 Sticky 300x250 Ad Boxes (hidden below 1280px) */}
            <div className="hidden xl:flex flex-col gap-5 w-[300px] shrink-0 sticky top-[80px] self-start">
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

            {/* Center Column: Enlarged Main Video Feed (up to 820px wide) */}
            <div className="w-full min-w-0 max-w-[820px] xl:flex-1 xl:min-w-[540px] xl:max-w-[820px] space-y-5">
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
                  ) : !slugVideo ? (
                    <div className="space-y-5">
                      <div className="rounded-2xl bg-amber-50/75 dark:bg-[#1E1A16] border border-[#E07E33]/35 px-5 py-4 space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h1 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-50">
                            Showing related videos for &ldquo;{slugQueryText || routeSlug.replace(/[-_]+/g, ' ')}&rdquo;
                          </h1>
                          <button
                            type="button"
                            onClick={() => navigateToHome('home')}
                            className="text-xs font-semibold text-[#C8641B] dark:text-[#EE8B42] hover:underline"
                          >
                            Browse All Videos →
                          </button>
                        </div>
                        <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
                          The exact archive link <span className="font-mono break-all">/{routeSlug}/</span> could not be found, so we curated the closest matching videos from our library below.
                        </p>
                      </div>

                      {slugSuggestions.length > 0 ? (
                        <div className="flex flex-col gap-5">
                          {slugSuggestions.map((sug, idx) => (
                            <React.Fragment key={sug.id}>
                              <VideoCard
                                video={sug}
                                colorIndex={idx}
                                isPlaying={playingVideoId === sug.id}
                                shouldPreload={idx === 0 && detectVideoPlatform(sug) === 'youtube'}
                                isLiked={likedIds.includes(sug.id)}
                                isSaved={savedVideos.some((v) => v.id === sug.id)}
                                isAdmin={adminVerified}
                                adminToken={adminVerified ? adminToken : null}
                                commentCount={commentCounts[normalizeCommentVideoId(sug.id)]}
                                onPlay={handlePlayVideo}
                                onOpenSlug={(v) => navigateToSlug(v.slug)}
                                onEnded={handleVideoEnded}
                                onToggleLike={handleToggleLike}
                                onToggleSave={handleToggleSave}
                                onShare={handleShareVideo}
                                onCommentCountChange={handleCommentCountChange}
                                onAdminSaveDescription={adminVerified ? handleAdminSaveDescription : undefined}
                                onAdminDelete={adminVerified ? handleAdminDeleteVideo : undefined}
                              />
                              {(idx + 1) % adInterval === 0 && adsState.inFeedAds.length > 0 && (
                                <InFeedAdSlot
                                  slotKey={`sug-${routeSlug}-${idx + 1}`}
                                  placementIndex={Math.floor((idx + 1) / adInterval)}
                                  activeAds={adsState.inFeedAds}
                                  onTrackView={trackAdView}
                                  onTrackClick={trackAdClick}
                                />
                              )}
                            </React.Fragment>
                          ))}
                        </div>
                      ) : (
                        <div className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 p-8 text-center space-y-3">
                          <p className="text-sm text-zinc-500 dark:text-zinc-400">
                            No matching videos are currently available.
                          </p>
                          <button
                            type="button"
                            onClick={() => navigateToHome('home')}
                            className="min-h-[40px] px-5 rounded-xl bg-[#E07E33] text-white text-xs font-semibold"
                          >
                            Browse Full Feed
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <>
                      {slugMatchType === 'fuzzy' && slugQueryText && (
                        <div className="rounded-xl bg-amber-50/75 dark:bg-[#1E1A16] border border-[#E07E33]/30 px-4 py-2.5 text-xs text-zinc-700 dark:text-zinc-200 flex flex-wrap items-center justify-between gap-2">
                          <span>
                            Matched from link <strong className="font-semibold">&ldquo;{slugQueryText}&rdquo;</strong> — showing the closest video in our archive.
                          </span>
                        </div>
                      )}
                      <VideoCard
                        video={slugVideo}
                        isPlaying={playingVideoId === slugVideo.id}
                        shouldPreload
                        isLiked={likedIds.includes(slugVideo.id)}
                        isSaved={savedVideos.some((v) => v.id === slugVideo.id)}
                        isAdmin={adminVerified}
                        adminToken={adminVerified ? adminToken : null}
                        commentCount={commentCounts[normalizeCommentVideoId(slugVideo.id)]}
                        onPlay={handlePlayVideo}
                        onEnded={handleVideoEnded}
                        onToggleLike={handleToggleLike}
                        onToggleSave={handleToggleSave}
                        onShare={handleShareVideo}
                        onCommentCountChange={handleCommentCountChange}
                        onAdminSaveDescription={adminVerified ? handleAdminSaveDescription : undefined}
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
                              shouldPreload={idx === 0 && detectVideoPlatform(rel) === 'youtube'}
                              isLiked={likedIds.includes(rel.id)}
                              isSaved={savedVideos.some((v) => v.id === rel.id)}
                              isAdmin={adminVerified}
                              adminToken={adminVerified ? adminToken : null}
                              commentCount={commentCounts[normalizeCommentVideoId(rel.id)]}
                              onPlay={handlePlayVideo}
                              onOpenSlug={(v) => navigateToSlug(v.slug)}
                              onEnded={handleVideoEnded}
                              onToggleLike={handleToggleLike}
                              onToggleSave={handleToggleSave}
                              onShare={handleShareVideo}
                              onCommentCountChange={handleCommentCountChange}
                              onAdminSaveDescription={adminVerified ? handleAdminSaveDescription : undefined}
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
                            setShuffleSeed(Math.floor(Math.random() * 1_000_000_000) + 1);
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
                          <div
                            ref={(el) => {
                              feedCardRefs.current[idx] = el;
                            }}
                          >
                            <VideoCard
                              video={video}
                              colorIndex={idx}
                              isPlaying={playingVideoId === video.id}
                              shouldPreload={preloadVideoIds.has(video.id)}
                              isLiked={likedIds.includes(video.id)}
                              isSaved={savedVideos.some((v) => v.id === video.id)}
                              isAdmin={adminVerified}
                              adminToken={adminVerified ? adminToken : null}
                              commentCount={commentCounts[normalizeCommentVideoId(video.id)]}
                              personalReason={isPersonalizedView ? getPersonalReason(video) : undefined}
                              onPlay={handlePlayVideo}
                              onOpenSlug={(v) => navigateToSlug(v.slug)}
                              onEnded={handleVideoEnded}
                              onToggleLike={handleToggleLike}
                              onToggleSave={handleToggleSave}
                              onShare={handleShareVideo}
                              onCommentCountChange={handleCommentCountChange}
                              onAdminSaveDescription={adminVerified ? handleAdminSaveDescription : undefined}
                              onAdminDelete={adminVerified ? handleAdminDeleteVideo : undefined}
                              onUnavailable={activeTab === 'saved' ? undefined : handleVideoUnavailable}
                            />
                          </div>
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
                        <div ref={loadMoreSentinelRef} className="py-4" aria-live="polite">
                          {loadingMore ? (
                            <div className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 overflow-hidden animate-pulse">
                              <div className="aspect-video w-full bg-zinc-200 dark:bg-zinc-800" />
                              <div className="p-5 space-y-3">
                                <div className="h-5 w-3/4 rounded bg-zinc-200 dark:bg-zinc-800" />
                                <div className="h-3.5 w-1/2 rounded bg-zinc-200 dark:bg-zinc-800" />
                              </div>
                            </div>
                          ) : loadMoreError ? (
                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#151921] px-4 py-3 text-xs text-zinc-600 dark:text-zinc-300">
                              <span>Could not load more videos right now.</span>
                              <button
                                type="button"
                                onClick={() => void fetchVideos(page + 1, true)}
                                className="min-h-[36px] px-4 rounded-lg bg-[#C8641B] dark:bg-[#E07E33] text-white font-semibold"
                              >
                                Try Again
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => void fetchVideos(page + 1, true)}
                              className="w-full min-h-[44px] rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white/80 dark:bg-[#151921]/80 hover:bg-zinc-50 dark:hover:bg-zinc-800/80 text-xs font-medium text-zinc-600 dark:text-zinc-300 transition-colors"
                            >
                              Load More Videos
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Right Sidebar: 2 Sticky 300x250 Ad Boxes (hidden below 1280px) */}
            <div className="hidden xl:flex flex-col gap-5 w-[300px] shrink-0 sticky top-[80px] self-start">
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
          onClick={() => navigateToHome('skincare-guides')}
          className={`h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
            !routeSlug && activeTab === 'skincare-guides'
              ? 'text-[#C8641B] dark:text-[#EE8B42]'
              : 'text-zinc-500 dark:text-zinc-400'
          }`}
        >
          <BookOpen className="w-5 h-5" aria-hidden="true" />
          <span className="text-[10px] font-medium tracking-tight">Guides</span>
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

      {/* + Studio Dashboard Modal */}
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
        onBlogsUpdated={() => {
          void loadBlogsFeed();
        }}
        onCatalogUpdated={() => {
          lastShortsSeedRef.current = null;
          const freshSeed = Math.floor(Math.random() * 1_000_000_000) + 1;
          setShuffleSeed(freshSeed);
          fetch(`/api/shorts?seed=${freshSeed}`, { cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((data: ShortsApiResponse | null) => {
              if (data?.shorts) {
                setShorts(data.shorts);
              }
            })
            .catch(() => {});
        }}
      />
    </div>
  );
}
