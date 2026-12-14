import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  CheckSquare,
  Clock,
  Download,
  ExternalLink,
  FileCode2,
  Film,
  Globe,
  KeyRound,
  Link2,
  ListVideo,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MapPin,
  Megaphone,
  Monitor,
  Pencil,
  Pin,
  PlayCircle,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Smartphone,
  Square,
  Trash2,
  Tv,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { NICHE_CATEGORIES } from '../constants';
import {
  auth,
  FIREBASE_AUTH_SETTINGS_URL,
  isEmbeddedInIframe,
  signInWithGooglePopup,
  signInWithGoogleRedirect,
  signOutGoogle,
} from '../firebase';
import {
  detectVideoPlatform,
  parseUniversalVideoInput,
  PLATFORM_LABELS,
  SUPPORTED_NETWORK_BADGES,
} from '../utils/videoPlatform';
import {
  MAX_RICH_DESCRIPTION_LENGTH,
  plainTextFromRichHtml,
  sanitizeRichDescriptionHtml,
} from '../utils/richDescription';
import { RichDescriptionEditor } from './RichDescriptionEditor';
import type {
  AdminAuthStatus,
  AdsConfig,
  AffiliateProduct,
  BlogPostItem,
  CatalogVerifyResponse,
  CatalogVerifyResult,
  ContactMessage,
  InFeedAdItem,
  ShortItem,
  SidebarSlotId,
  SiteSettings,
  VideoCategoryId,
  VideoItem,
  VisitorAnalyticsStats,
  YouTubeCandidateItem,
  YouTubeChannelMatch,
  YouTubeChannelResponse,
  YouTubeSearchResponse,
} from '../types';

interface AdminStudioModalProps {
  open: boolean;
  adminToken: string | null;
  signedInEmail?: string | null;
  onSetAdminToken: (token: string | null, email?: string | null) => void;
  onSignOutAdmin?: () => Promise<void> | void;
  onClose: () => void;
  onCatalogUpdated: () => void;
  onConfigUpdated: () => void;
  onBlogsUpdated?: () => void;
  onNavigateSlug?: (slug: string) => void;
}

type StudioTab =
  | 'add-video'
  | 'manage-videos'
  | 'blog-manager'
  | 'ad-manager'
  | 'analytics'
  | 'wordpress'
  | 'messages'
  | 'settings';
type AddSubMode = 'single' | 'search' | 'channel' | 'urls';
type CategoryOption = Exclude<VideoCategoryId, 'all' | 'for-you'> | 'auto';

function slugifyClient(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
}

function formatCtr(views: number, clicks: number): string {
  if (!views || views <= 0) return '0.00%';
  return `${((clicks / views) * 100).toFixed(2)}%`;
}

function parseCsvAds(csvText: string): Array<Partial<InFeedAdItem>> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const splitRow = (line: string): string[] => {
    const out: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    out.push(current.trim());
    return out;
  };

  const firstCols = splitRow(lines[0]).map((c) => c.toLowerCase());
  const hasHeader =
    firstCols.includes('headline') ||
    firstCols.includes('mediaurl') ||
    firstCols.includes('targeturl') ||
    firstCols.includes('htmlcode');

  const dataRows = hasHeader ? lines.slice(1) : lines;
  return dataRows
    .map((row) => {
      const cols = splitRow(row);
      if (hasHeader) {
        const obj: Record<string, string> = {};
        firstCols.forEach((h, i) => {
          obj[h] = cols[i] ?? '';
        });
        const hasHtml = Boolean(obj.htmlcode);
        return {
          headline: obj.headline || 'Sponsored Feature',
          mediaUrl: obj.mediaurl || obj.url || '',
          mediaType: (obj.mediatype === 'image' ? 'image' : 'video') as 'video' | 'image',
          htmlCode: obj.htmlcode || '',
          mode: (hasHtml ? 'html' : 'media') as 'media' | 'html',
          targetUrl: obj.targeturl || obj.link || '',
          ctaLabel: obj.ctalabel || obj.cta || 'Learn More',
          active: obj.active ? obj.active.toLowerCase() !== 'false' && obj.active !== '0' : true,
        };
      }
      const [headline, mediaUrl, targetUrl, mediaType, ctaLabel] = cols;
      return {
        headline: headline || 'Sponsored Feature',
        mediaUrl: mediaUrl || '',
        mediaType: (mediaType === 'image' ? 'image' : 'video') as 'video' | 'image',
        mode: 'media' as const,
        targetUrl: targetUrl || '',
        ctaLabel: ctaLabel || 'Learn More',
        active: true,
      };
    })
    .filter((item) => item.headline || item.mediaUrl || item.htmlCode);
}

export const AdminStudioModal: React.FC<AdminStudioModalProps> = ({
  open,
  adminToken,
  signedInEmail,
  onSetAdminToken,
  onSignOutAdmin,
  onClose,
  onCatalogUpdated,
  onConfigUpdated,
  onBlogsUpdated,
  onNavigateSlug,
}) => {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingInGoogle, setSigningInGoogle] = useState(false);
  const [showDomainHelp, setShowDomainHelp] = useState(false);
  const embeddedInIframe = useMemo(() => isEmbeddedInIframe(), []);

  const [activeTab, setActiveTab] = useState<StudioTab>('add-video');
  const [addSubMode, setAddSubMode] = useState<AddSubMode>('single');
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Single Video Add state
  const [singleTitle, setSingleTitle] = useState('');
  const [singleVideoUrl, setSingleVideoUrl] = useState('');
  const [singleCustomThumbnail, setSingleCustomThumbnail] = useState('');
  const [singleSlug, setSingleSlug] = useState('');
  const [singleSlugTouched, setSingleSlugTouched] = useState(false);
  const [singleCategory, setSingleCategory] = useState<Exclude<VideoCategoryId, 'all' | 'for-you'>>('blackheads');
  const [singleTags, setSingleTags] = useState('');
  const [singleDescription, setSingleDescription] = useState('');
  const [singlePinned, setSinglePinned] = useState(false);
  const [savingSingleVideo, setSavingSingleVideo] = useState(false);

  const detectedSingleSource = useMemo(
    () => parseUniversalVideoInput(singleVideoUrl),
    [singleVideoUrl]
  );

  // Search YouTube sub-mode state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchType, setSearchType] = useState<'auto' | 'video' | 'short'>('auto');
  const [searchOrder, setSearchOrder] = useState<'relevance' | 'viewCount' | 'date'>('relevance');
  const [searchResults, setSearchResults] = useState<YouTubeCandidateItem[]>([]);
  const [searchSelected, setSearchSelected] = useState<Record<string, boolean>>({});
  const [searchNextToken, setSearchNextToken] = useState<string | null>(null);
  const [searchTotalResults, setSearchTotalResults] = useState<number | null>(null);
  const [searchSource, setSearchSource] = useState<'youtube-api-v3' | 'fallback' | null>(null);
  const [searching, setSearching] = useState(false);
  const [loadingMoreSearch, setLoadingMoreSearch] = useState(false);

  // Channel sub-mode state
  const [channelInput, setChannelInput] = useState('');
  const [channelMode, setChannelMode] = useState<'both' | 'videos' | 'shorts'>('both');
  const [channelName, setChannelName] = useState('');
  const [resolvedChannelPath, setResolvedChannelPath] = useState('');
  const [channelUploadsPlaylistId, setChannelUploadsPlaylistId] = useState('');
  const [matchedChannels, setMatchedChannels] = useState<YouTubeChannelMatch[]>([]);
  const [channelResults, setChannelResults] = useState<YouTubeCandidateItem[]>([]);
  const [channelSelected, setChannelSelected] = useState<Record<string, boolean>>({});
  const [channelNextToken, setChannelNextToken] = useState<string | null>(null);
  const [channelTotalResults, setChannelTotalResults] = useState<number | null>(null);
  const [channelSource, setChannelSource] = useState<'youtube-api-v3' | 'fallback' | null>(null);
  const [channelFilterQuery, setChannelFilterQuery] = useState('');
  const [channelFilterKind, setChannelFilterKind] = useState<'all' | 'videos' | 'shorts'>('all');
  const [fetchingChannel, setFetchingChannel] = useState(false);
  const [loadingMoreChannel, setLoadingMoreChannel] = useState(false);

  // Bulk URL sub-mode state
  const [urlInput, setUrlInput] = useState('');
  const [urlTargetType, setUrlTargetType] = useState<'auto' | 'video' | 'short'>('auto');
  const [urlCategory, setUrlCategory] = useState<CategoryOption>('auto');
  const [urlResults, setUrlResults] = useState<YouTubeCandidateItem[]>([]);
  const [urlSelected, setUrlSelected] = useState<Record<string, boolean>>({});
  const [lookingUpUrls, setLookingUpUrls] = useState(false);
  const [importing, setImporting] = useState(false);

  // Manage Videos state
  const [libVideos, setLibVideos] = useState<VideoItem[]>([]);
  const [libShorts, setLibShorts] = useState<ShortItem[]>([]);
  const [libFilter, setLibFilter] = useState('');
  const [libCategoryFilter, setLibCategoryFilter] = useState<string>('all');
  const [libVerifyFilter, setLibVerifyFilter] = useState<'all' | 'verified' | 'issues'>('all');
  const [loadingLibrary, setLoadingLibrary] = useState(false);
  const [editingVideoId, setEditingVideoId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    title: string;
    description: string;
    category: Exclude<VideoCategoryId, 'all' | 'for-you'>;
    slug: string;
    videoUrl: string;
    customThumbnailUrl: string;
  }>({
    title: '',
    description: '',
    category: 'blackheads',
    slug: '',
    videoUrl: '',
    customThumbnailUrl: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  // Verification state
  const [verifyingCatalog, setVerifyingCatalog] = useState(false);
  const [verifyById, setVerifyById] = useState<Record<string, CatalogVerifyResult>>({});
  const [lastVerifyReport, setLastVerifyReport] = useState<CatalogVerifyResponse | null>(null);
  const [removingBroken, setRemovingBroken] = useState(false);

  // Ad Manager state
  const [adsDraft, setAdsDraft] = useState<AdsConfig | null>(null);
  const [loadingAds, setLoadingAds] = useState(false);
  const [savingAds, setSavingAds] = useState(false);
  const [showBulkAdsBox, setShowBulkAdsBox] = useState(false);
  const [bulkAdsText, setBulkAdsText] = useState('');
  const [importingBulkAds, setImportingBulkAds] = useState(false);

  // WordPress Import state
  const [wpContent, setWpContent] = useState('');
  const [wpFormat, setWpFormat] = useState<'json' | 'xml'>('xml');
  const [wpFileName, setWpFileName] = useState('');
  const [importingWp, setImportingWp] = useState(false);

  // Site & SEO Settings state
  const [settingsDraft, setSettingsDraft] = useState<SiteSettings>({
    siteTitle: '',
    metaDescription: '',
    footerDisclosure: '',
    copyrightText: '',
  });
  const [youtubeApiKeyInput, setYoutubeApiKeyInput] = useState('');
  const [clearingApiKey, setClearingApiKey] = useState(false);
  const [loadingSettings, setLoadingSettings] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Inbox Messages state
  const [inboxMessages, setInboxMessages] = useState<ContactMessage[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messagesFilter, setMessagesFilter] = useState<'all' | 'unread'>('all');

  // Visitor Analytics state (data/analytics.json)
  const [analyticsStats, setAnalyticsStats] = useState<VisitorAnalyticsStats | null>(null);
  const [loadingAnalytics, setLoadingAnalytics] = useState(false);

  // Blog Manager state (Skincare Guides)
  const [libBlogs, setLibBlogs] = useState<BlogPostItem[]>([]);
  const [loadingBlogs, setLoadingBlogs] = useState(false);
  const [blogSearchFilter, setBlogSearchFilter] = useState('');
  const [blogCategoryFilter, setBlogCategoryFilter] = useState<string>('all');
  const [editingBlogId, setEditingBlogId] = useState<string | null>(null); // 'new' or blog.id
  const [blogSlugTouched, setBlogSlugTouched] = useState(false);
  const [savingBlog, setSavingBlog] = useState(false);
  const [blogDraft, setBlogDraft] = useState<{
    title: string;
    subtitle: string;
    slug: string;
    category: Exclude<VideoCategoryId, 'all' | 'for-you'>;
    authorName: string;
    readTimeMinutes: number;
    coverImageUrl: string;
    summary: string;
    contentHtml: string;
    pinned: boolean;
    affiliateProducts: AffiliateProduct[];
  }>({
    title: '',
    subtitle: '',
    slug: '',
    category: 'blackheads',
    authorName: 'Dr. Elena Rostova, Clinical Esthetician',
    readTimeMinutes: 5,
    coverImageUrl: '/src/assets/images/academic_comedone_anatomy_1797082622912.jpg',
    summary: '',
    contentHtml: '',
    pinned: false,
    affiliateProducts: [],
  });

  const authHeaders = useMemo<Record<string, string>>(() => {
    const headers: Record<string, string> = {};
    if (adminToken) headers.Authorization = `Bearer ${adminToken}`;
    return headers;
  }, [adminToken]);

  const checkAuthStatus = useCallback(async () => {
    setAuthLoading(true);
    try {
      const res = await fetch('/api/admin/status', {
        cache: 'no-store',
        headers: adminToken ? { Authorization: `Bearer ${adminToken}` } : {},
      });
      if (res.ok) {
        const data = (await res.json()) as AdminAuthStatus;
        setAuthStatus(data);
        if ((!data.authenticated || !data.authorized) && adminToken) {
          onSetAdminToken(null);
        }
      }
    } catch {
      // ignore
    } finally {
      setAuthLoading(false);
    }
  }, [adminToken, onSetAdminToken]);

  const loadLibrary = useCallback(async () => {
    if (!adminToken) return;
    setLoadingLibrary(true);
    try {
      const res = await fetch('/api/admin/catalog', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (!res.ok) throw new Error('Failed');
      const data = (await res.json()) as { videos: VideoItem[]; shorts: ShortItem[] };
      setLibVideos(data.videos || []);
      setLibShorts(data.shorts || []);
    } catch {
      setErrorBanner('Could not load video library.');
    } finally {
      setLoadingLibrary(false);
    }
  }, [adminToken, onSetAdminToken]);

  const loadAds = useCallback(async () => {
    if (!adminToken) return;
    setLoadingAds(true);
    try {
      const res = await fetch('/api/admin/ads', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (res.ok) {
        setAdsDraft((await res.json()) as AdsConfig);
      }
    } catch {
      setErrorBanner('Could not load Ad Manager settings.');
    } finally {
      setLoadingAds(false);
    }
  }, [adminToken, onSetAdminToken]);

  const loadSiteSettings = useCallback(async () => {
    if (!adminToken) return;
    setLoadingSettings(true);
    try {
      const res = await fetch('/api/admin/settings', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (res.ok) {
        setSettingsDraft((await res.json()) as SiteSettings);
      }
    } catch {
      setErrorBanner('Could not load Site & SEO settings.');
    } finally {
      setLoadingSettings(false);
    }
  }, [adminToken, onSetAdminToken]);

  const loadMessages = useCallback(async () => {
    if (!adminToken) return;
    setLoadingMessages(true);
    try {
      const res = await fetch('/api/admin/messages', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as {
          messages?: ContactMessage[];
          unreadCount?: number;
        };
        setInboxMessages(data.messages || []);
        setUnreadCount(data.unreadCount ?? 0);
      }
    } catch {
      setErrorBanner('Could not load inbox messages.');
    } finally {
      setLoadingMessages(false);
    }
  }, [adminToken, onSetAdminToken]);

  const loadBlogs = useCallback(async () => {
    if (!adminToken) return;
    setLoadingBlogs(true);
    try {
      const res = await fetch('/api/admin/blogs', {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as { blogs?: BlogPostItem[] };
        setLibBlogs(Array.isArray(data.blogs) ? data.blogs : []);
      }
    } catch {
      setErrorBanner('Could not load Skincare Guides.');
    } finally {
      setLoadingBlogs(false);
    }
  }, [adminToken, onSetAdminToken]);

  const loadAnalyticsStats = useCallback(async () => {
    const freshToken =
      (await auth.currentUser?.getIdToken().catch(() => null)) || adminToken;
    if (!freshToken) return;
    setLoadingAnalytics(true);
    try {
      const res = await fetch('/api/analytics/stats', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${freshToken}` },
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as VisitorAnalyticsStats;
        setAnalyticsStats(data);
      } else {
        setErrorBanner('Ziyaretçi istatistikleri yüklenemedi.');
      }
    } catch {
      setErrorBanner('Ziyaretçi istatistikleri yüklenirken ağ hatası oluştu.');
    } finally {
      setLoadingAnalytics(false);
    }
  }, [adminToken, onSetAdminToken]);

  useEffect(() => {
    if (!open) return;
    setAuthError(null);
    setShowDomainHelp(false);
    setErrorBanner(null);
    setStatusBanner(null);
    void checkAuthStatus();
  }, [open, checkAuthStatus]);

  useEffect(() => {
    if (!open || !adminToken) return;
    void loadLibrary();
    void loadBlogs();
    void loadAds();
    void loadSiteSettings();
    void loadMessages();
    void loadAnalyticsStats();
  }, [
    open,
    adminToken,
    loadLibrary,
    loadBlogs,
    loadAds,
    loadSiteSettings,
    loadMessages,
    loadAnalyticsStats,
  ]);

  const kpiStats = useMemo(() => {
    let totalViews = 0;
    let totalClicks = 0;
    if (adsDraft) {
      (['left1', 'left2', 'right1', 'right2'] as SidebarSlotId[]).forEach((slotId) => {
        totalViews += adsDraft.sidebar[slotId]?.views || 0;
        totalClicks += adsDraft.sidebar[slotId]?.clicks || 0;
      });
      adsDraft.inFeedAds.forEach((ad) => {
        totalViews += ad.views || 0;
        totalClicks += ad.clicks || 0;
      });
    }
    return {
      totalVideos: libVideos.length,
      totalAdViews: totalViews,
      totalAdClicks: totalClicks,
      overallCtr: formatCtr(totalViews, totalClicks),
    };
  }, [adsDraft, libVideos.length]);

  const handleGoogleSignIn = async () => {
    if (signingInGoogle) return;
    setAuthError(null);
    setShowDomainHelp(false);
    setSigningInGoogle(true);
    try {
      const user = await signInWithGooglePopup();
      const idToken = await user.getIdToken(true);
      const res = await fetch('/api/admin/status', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const status = (await res.json().catch(() => null)) as AdminAuthStatus | null;
      if (!res.ok || !status) {
        setAuthError('Could not verify your Google session with the server.');
        return;
      }
      setAuthStatus(status);
      if (status.authenticated && status.authorized) {
        onSetAdminToken(idToken, status.email || user.email || null);
      } else {
        await signOutGoogle().catch(() => {});
        onSetAdminToken(null, null);
        setAuthError(
          status.reason === 'email_unverified'
            ? 'Your Google account email must be verified.'
            : `Access denied for ${status.email || user.email || 'this account'}. Only authorized admin emails can open + Studio.`
        );
      }
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/unauthorized-domain') {
        setShowDomainHelp(true);
        setAuthError(
          `This domain (${typeof window !== 'undefined' ? window.location.hostname : ''}) is not listed in Firebase Authentication Authorized Domains.`
        );
      } else if (code === 'auth/popup-blocked') {
        setAuthError(
          'Popup was blocked by your browser. Click "Continue via Google Redirect" below or allow popups.'
        );
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setAuthError('Google sign-in popup was closed before completing.');
      } else {
        setAuthError(
          err instanceof Error ? err.message : 'Google Sign-In failed. Please try again.'
        );
      }
    } finally {
      setSigningInGoogle(false);
    }
  };

  const handleGoogleRedirectSignIn = async () => {
    setAuthError(null);
    setSigningInGoogle(true);
    try {
      await signInWithGoogleRedirect();
    } catch (err) {
      setSigningInGoogle(false);
      setAuthError(
        err instanceof Error ? err.message : 'Could not start Google Redirect sign-in.'
      );
    }
  };

  const handleGoogleSignOut = async () => {
    setAuthError(null);
    if (onSignOutAdmin) {
      await onSignOutAdmin();
    } else {
      await signOutGoogle().catch(() => {});
      onSetAdminToken(null, null);
    }
    setAuthStatus({
      mode: 'google',
      authenticated: false,
      authorized: false,
      email: null,
      reason: null,
    });
  };

  // Single Video Add handler
  const handleAddSingleVideo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken || !singleVideoUrl.trim()) return;
    setSavingSingleVideo(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/admin/videos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          title: singleTitle.trim(),
          videoUrl: singleVideoUrl.trim(),
          customThumbnailUrl: singleCustomThumbnail.trim(),
          slug: singleSlug.trim(),
          category: singleCategory,
          tags: singleTags,
          description: sanitizeRichDescriptionHtml(singleDescription, MAX_RICH_DESCRIPTION_LENGTH),
          pinned: singlePinned,
        }),
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      const data = (await res.json()) as { video?: VideoItem; error?: string };
      if (!res.ok || !data.video) {
        setErrorBanner(data.error || 'Could not add video.');
        return;
      }
      const saved = data.video;
      setLibVideos((prev) => [saved, ...prev.filter((v) => v.id !== saved.id)]);
      setSingleTitle('');
      setSingleVideoUrl('');
      setSingleCustomThumbnail('');
      setSingleSlug('');
      setSingleSlugTouched(false);
      setSingleTags('');
      setSingleDescription('');
      setSinglePinned(false);
      setStatusBanner(`Published "${saved.title}" at /${saved.slug}/ (VPS sunucusuna kaydedildi)`);
      onCatalogUpdated();
    } catch {
      setErrorBanner('Network error while adding video to VPS.');
    } finally {
      setSavingSingleVideo(false);
    }
  };

  // Verification helpers
  const runVerification = useCallback(
    async (youtubeIds?: string[]) => {
      if (!adminToken) return;
      setVerifyingCatalog(true);
      try {
        const res = await fetch('/api/admin/catalog/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify(youtubeIds && youtubeIds.length > 0 ? { youtubeIds } : {}),
        });
        if (res.status === 401) {
          onSetAdminToken(null);
          return;
        }
        if (!res.ok) {
          setErrorBanner('Could not verify video load status right now.');
          return;
        }
        const data = (await res.json()) as CatalogVerifyResponse;
        setVerifyById((prev) => {
          const next = youtubeIds && youtubeIds.length > 0 ? { ...prev } : {};
          for (const item of data.results || []) {
            next[item.youtubeId] = item;
          }
          return next;
        });
        setLastVerifyReport(data);
      } catch {
        setErrorBanner('Connection error while checking embedded videos.');
      } finally {
        setVerifyingCatalog(false);
      }
    },
    [adminToken, onSetAdminToken]
  );

  const handleRemoveUnplayable = useCallback(
    async (youtubeIds: string[]) => {
      if (!adminToken || youtubeIds.length === 0) return;
      setRemovingBroken(true);
      try {
        const res = await fetch('/api/admin/catalog/remove-batch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ youtubeIds }),
        });
        if (res.status === 401) {
          onSetAdminToken(null);
          return;
        }
        if (!res.ok) {
          setErrorBanner('Could not remove unplayable videos.');
          return;
        }
        const removedSet = new Set(youtubeIds);
        setLibVideos((prev) => prev.filter((v) => !removedSet.has(v.youtubeId)));
        setLibShorts((prev) => prev.filter((s) => !removedSet.has(s.youtubeId)));
        setLastVerifyReport((prev) => {
          if (!prev) return null;
          const remaining = prev.results.filter((r) => !removedSet.has(r.youtubeId));
          const verifiedCount = remaining.filter((r) => r.status === 'verified').length;
          return {
            ...prev,
            totalChecked: remaining.length,
            verifiedCount,
            issueCount: remaining.length - verifiedCount,
            results: remaining,
          };
        });
        setStatusBanner(`Removed ${youtubeIds.length} unplayable item(s) permanently.`);
        onCatalogUpdated();
      } catch {
        setErrorBanner('Connection error while removing unplayable videos.');
      } finally {
        setRemovingBroken(false);
      }
    },
    [adminToken, onCatalogUpdated, onSetAdminToken]
  );

  // Batch candidate importer
  const importCandidateItems = async (
    items: YouTubeCandidateItem[],
    markImportedInList: (ids: Set<string>) => void
  ) => {
    if (!adminToken || items.length === 0) return;
    setImporting(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/admin/catalog/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ items }),
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      const data = (await res.json()) as {
        addedVideos?: number;
        addedShorts?: number;
        videos?: VideoItem[];
        shorts?: ShortItem[];
        importedIds?: string[];
        totalVideos?: number;
        totalShorts?: number;
        error?: string;
      };
      if (!res.ok) {
        setErrorBanner(data.error || 'Import failed.');
        return;
      }
      const importedSet = new Set(items.map((i) => i.youtubeId));
      markImportedInList(importedSet);
      setStatusBanner(
        `Saved ${data.addedVideos ?? 0} videos and ${data.addedShorts ?? 0} Shorts to VPS. Total library: ${data.totalVideos ?? 0} videos.`
      );
      void loadLibrary();
      onCatalogUpdated();
      if (data.importedIds && data.importedIds.length > 0) {
        void runVerification(data.importedIds.slice(0, 60));
      }
    } catch {
      setErrorBanner('Network error while saving embedded videos.');
    } finally {
      setImporting(false);
    }
  };

  const runYoutubeSearch = async (isLoadMore = false) => {
    if (!searchQuery.trim() || !adminToken) return;
    if (isLoadMore && !searchNextToken) return;

    if (isLoadMore) {
      setLoadingMoreSearch(true);
    } else {
      setSearching(true);
      setSearchResults([]);
      setSearchSelected({});
      setSearchNextToken(null);
      setSearchTotalResults(null);
      setSearchSource(null);
    }
    setErrorBanner(null);
    setStatusBanner(null);

    try {
      const res = await fetch('/api/admin/youtube/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          query: searchQuery.trim(),
          targetType: searchType,
          order: searchOrder,
          pageToken: isLoadMore ? searchNextToken : undefined,
        }),
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      const data = (await res.json()) as YouTubeSearchResponse;
      if (!res.ok) {
        setErrorBanner(data.error || 'Search failed.');
        return;
      }
      const incoming = data.items || [];
      if (isLoadMore) {
        setSearchResults((prev) => {
          const seen = new Set(prev.map((p) => p.youtubeId));
          const uniqueNew = incoming.filter((it) => !seen.has(it.youtubeId));
          return [...prev, ...uniqueNew];
        });
      } else {
        setSearchResults(incoming);
        setSearchSelected({});
      }
      setSearchNextToken(data.nextPageToken ?? null);
      setSearchTotalResults(
        typeof data.totalResults === 'number' ? data.totalResults : null
      );
      setSearchSource(data.source || null);
    } catch {
      setErrorBanner('Could not reach YouTube search.');
    } finally {
      setSearching(false);
      setLoadingMoreSearch(false);
    }
  };

  const handleYoutubeSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    await runYoutubeSearch(false);
  };

  const fetchChannelByTarget = async (
    targetQuery: string,
    options?: {
      keepMatchedList?: boolean;
      pageToken?: string;
      uploadsPlaylistIdOverride?: string;
      channelNameOverride?: string;
    }
  ) => {
    const cleanTarget = targetQuery.trim();
    const isLoadMore = Boolean(options?.pageToken);
    if ((!cleanTarget && !options?.uploadsPlaylistIdOverride) || !adminToken) return;

    if (isLoadMore) {
      setLoadingMoreChannel(true);
    } else {
      setFetchingChannel(true);
      setChannelResults([]);
      setChannelSelected({});
      setChannelNextToken(null);
      setChannelTotalResults(null);
      setChannelSource(null);
      setChannelFilterQuery('');
      setChannelFilterKind('all');
      if (!options?.keepMatchedList) {
        setMatchedChannels([]);
      }
    }
    setErrorBanner(null);
    setStatusBanner(null);

    try {
      const res = await fetch('/api/admin/youtube/channel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          channel: cleanTarget,
          mode: channelMode,
          pageToken: options?.pageToken,
          uploadsPlaylistId: options?.uploadsPlaylistIdOverride,
          channelName: options?.channelNameOverride,
        }),
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      const data = (await res.json()) as YouTubeChannelResponse;
      if (!res.ok) {
        setErrorBanner(data.error || 'Channel fetch failed.');
        return;
      }
      const list = data.items || [];
      setChannelName(data.channelName || cleanTarget);
      setResolvedChannelPath(data.resolvedPath || '');
      setChannelUploadsPlaylistId(data.uploadsPlaylistId || '');
      if (!options?.keepMatchedList && !isLoadMore) {
        setMatchedChannels(data.matchedChannels || []);
      }
      if (isLoadMore) {
        setChannelResults((prev) => {
          const seen = new Set(prev.map((p) => p.youtubeId));
          const uniqueNew = list.filter((it) => !seen.has(it.youtubeId));
          return [...prev, ...uniqueNew];
        });
      } else {
        setChannelResults(list);
        setChannelSelected({});
      }
      setChannelNextToken(data.nextPageToken ?? null);
      setChannelTotalResults(
        typeof data.totalResults === 'number' ? data.totalResults : null
      );
      setChannelSource(data.source || null);

      if (!isLoadMore) {
        setStatusBanner(
          list.length > 0
            ? `Loaded ${list.length} items from ${data.channelName || 'channel'}${
                typeof data.totalResults === 'number'
                  ? ` (~${data.totalResults.toLocaleString('en-US')} total in uploads archive)`
                  : ''
              }.`
            : `No videos found for "${cleanTarget}".`
        );
      }
    } catch {
      setErrorBanner('Could not fetch channel videos.');
    } finally {
      setFetchingChannel(false);
      setLoadingMoreChannel(false);
    }
  };

  const handleLookupUrls = async (e: React.FormEvent) => {
    e.preventDefault();
    const lines = urlInput
      .split(/[\n,\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (lines.length === 0 || !adminToken) return;
    setLookingUpUrls(true);
    setErrorBanner(null);
    try {
      const res = await fetch('/api/admin/youtube/lookup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          inputs: lines,
          targetType: urlTargetType,
          category: urlCategory === 'auto' ? undefined : urlCategory,
        }),
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      const data = (await res.json()) as { items?: YouTubeCandidateItem[]; error?: string };
      if (!res.ok) {
        setErrorBanner(data.error || 'URL lookup failed.');
        return;
      }
      const list = data.items || [];
      setUrlResults(list);
      const nextSel: Record<string, boolean> = {};
      list.forEach((it) => {
        if (!it.alreadyInApp) nextSel[it.youtubeId] = true;
      });
      setUrlSelected(nextSel);
    } catch {
      setErrorBanner('Could not verify YouTube URLs.');
    } finally {
      setLookingUpUrls(false);
    }
  };

  // Manage Videos handlers
  const startEditingVideo = (video: VideoItem) => {
    setEditingVideoId(video.id);
    setEditDraft({
      title: video.title,
      description: video.description || '',
      category: video.category,
      slug: video.slug,
      videoUrl:
        video.sourceUrl ||
        video.embedUrl ||
        (video.youtubeId ? `https://www.youtube.com/watch?v=${video.youtubeId}` : ''),
      customThumbnailUrl: video.customThumbnailUrl || '',
    });
  };

  const handleSaveVideoEdit = async (videoId: string) => {
    if (!adminToken) return;
    setSavingEdit(true);
    setErrorBanner(null);
    try {
      const res = await fetch(`/api/admin/catalog/video/${encodeURIComponent(videoId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          ...editDraft,
          description: sanitizeRichDescriptionHtml(
            editDraft.description,
            MAX_RICH_DESCRIPTION_LENGTH
          ),
        }),
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      const data = (await res.json().catch(() => null)) as {
        video?: VideoItem;
        error?: string;
      } | null;
      if (!res.ok || !data?.video) {
        setErrorBanner(data?.error || 'Could not save video changes.');
        return;
      }
      const saved = data.video;
      setLibVideos((prev) => prev.map((v) => (v.id === videoId ? saved : v)));
      setEditingVideoId(null);
      setStatusBanner(`Updated "${saved.title}" (/${saved.slug}/)`);
      onCatalogUpdated();
    } catch {
      setErrorBanner('Failed to save video edits.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleTogglePin = async (video: VideoItem) => {
    if (!adminToken) return;
    const nextPinned = !video.pinned;
    try {
      const res = await fetch(`/api/admin/catalog/video/${encodeURIComponent(video.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ pinned: nextPinned }),
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (!res.ok) {
        setErrorBanner('Could not update pin state on VPS.');
        return;
      }
      const data = (await res.json()) as { video: VideoItem };
      setLibVideos((prev) => prev.map((v) => (v.id === video.id ? data.video : v)));
      onCatalogUpdated();
    } catch {
      setErrorBanner('Could not update pin state on VPS.');
    }
  };

  const handleDeleteItem = async (kind: 'video' | 'short', id: string) => {
    if (!adminToken) return;
    setErrorBanner(null);
    try {
      const url =
        kind === 'video'
          ? `/api/videos/${encodeURIComponent(id)}`
          : `/api/admin/catalog/short/${encodeURIComponent(id)}`;
      const res = await fetch(url, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (!res.ok && res.status !== 404) {
        const errData = (await res.json().catch(() => null)) as { error?: string } | null;
        setErrorBanner(errData?.error || 'Could not delete item.');
        return;
      }
      if (kind === 'video') {
        setLibVideos((prev) => prev.filter((v) => v.id !== id));
        setStatusBanner('Video permanently deleted from VPS.');
      } else {
        setLibShorts((prev) => prev.filter((s) => s.id !== id));
        setStatusBanner('Short permanently deleted from VPS.');
      }
      onCatalogUpdated();
    } catch {
      setErrorBanner('Network error while deleting item.');
    }
  };

  // Ad Manager handlers
  const handleSaveAds = async () => {
    if (!adminToken || !adsDraft) return;
    setSavingAds(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/admin/ads', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(adsDraft),
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (!res.ok) {
        setErrorBanner('Could not save ad settings.');
        return;
      }
      const updated = (await res.json()) as AdsConfig;
      setAdsDraft(updated);
      setStatusBanner('Ad Manager configuration saved & live.');
      onConfigUpdated();
    } catch {
      setErrorBanner('Network error while saving ads.');
    } finally {
      setSavingAds(false);
    }
  };

  const handleResetAdStats = async (adId: string) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/admin/ads/${encodeURIComponent(adId)}/reset`, {
        method: 'POST',
        headers: authHeaders,
      });
      if (res.ok) {
        const updated = (await res.json()) as AdsConfig;
        setAdsDraft(updated);
        setStatusBanner('Ad stats reset to 0.');
        onConfigUpdated();
      }
    } catch {
      setErrorBanner('Could not reset stats.');
    }
  };

  const handleDeleteInFeedAd = async (adId: string) => {
    if (!adminToken) return;
    setAdsDraft((prev) =>
      prev ? { ...prev, inFeedAds: prev.inFeedAds.filter((a) => a.id !== adId) } : prev
    );
    try {
      const res = await fetch(`/api/admin/ads/infeed/${encodeURIComponent(adId)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (res.ok) {
        setAdsDraft((await res.json()) as AdsConfig);
        onConfigUpdated();
      }
    } catch {
      // ignore
    }
  };

  const handleAddNewInFeedAd = () => {
    const newAd: InFeedAdItem = {
      id: `infeed-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      headline: 'Featured Skincare Kit',
      ctaLabel: 'Learn More',
      mode: 'media',
      htmlCode: '',
      mediaUrl: '',
      mediaType: 'video',
      targetUrl: 'https://',
      active: true,
      views: 0,
      clicks: 0,
    };
    setAdsDraft((prev) =>
      prev ? { ...prev, inFeedAds: [...prev.inFeedAds, newAd] } : prev
    );
  };

  const handleMoveInFeedAd = (index: number, delta: -1 | 1) => {
    setAdsDraft((prev) => {
      if (!prev) return prev;
      const targetIndex = index + delta;
      if (targetIndex < 0 || targetIndex >= prev.inFeedAds.length) return prev;
      const next = [...prev.inFeedAds];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return { ...prev, inFeedAds: next };
    });
  };

  const handleBulkImportAds = async () => {
    if (!adminToken || !bulkAdsText.trim()) return;
    setImportingBulkAds(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      let parsedItems: Array<Partial<InFeedAdItem>> = [];
      const trimmed = bulkAdsText.trim();
      if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
        const jsonParsed = JSON.parse(trimmed) as unknown;
        parsedItems = Array.isArray(jsonParsed)
          ? (jsonParsed as Array<Partial<InFeedAdItem>>)
          : [jsonParsed as Partial<InFeedAdItem>];
      } else {
        parsedItems = parseCsvAds(trimmed);
      }
      if (parsedItems.length === 0) {
        setErrorBanner('Could not parse any ads from JSON or CSV.');
        return;
      }
      const res = await fetch('/api/admin/ads/bulk', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ items: parsedItems }),
      });
      if (!res.ok) {
        setErrorBanner('Bulk ad import failed.');
        return;
      }
      const data = (await res.json()) as { addedCount: number; adsConfig: AdsConfig };
      setAdsDraft(data.adsConfig);
      setBulkAdsText('');
      setShowBulkAdsBox(false);
      setStatusBanner(`Imported ${data.addedCount} in-feed ads.`);
      onConfigUpdated();
    } catch {
      setErrorBanner('Invalid JSON or CSV format for bulk ads.');
    } finally {
      setImportingBulkAds(false);
    }
  };

  // WordPress Import handlers
  const handleWpFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setWpFileName(file.name);
    if (file.name.toLowerCase().endsWith('.json')) {
      setWpFormat('json');
    } else {
      setWpFormat('xml');
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setWpContent(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleRunWordPressImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken || !wpContent.trim()) return;
    setImportingWp(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const payload =
        wpFormat === 'json'
          ? { format: 'json', items: JSON.parse(wpContent) }
          : { format: 'xml', content: wpContent };
      const res = await fetch('/api/admin/import/wordpress', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      const data = (await res.json()) as {
        importedCount?: number;
        skippedDuplicates?: number;
        totalVideos?: number;
        sampleSlugs?: string[];
        videos?: VideoItem[];
        error?: string;
      };
      if (!res.ok) {
        setErrorBanner(data.error || 'WordPress import failed.');
        return;
      }
      setStatusBanner(
        `Imported ${data.importedCount ?? 0} WordPress videos (${data.skippedDuplicates ?? 0} duplicates skipped). Sample slugs: ${(data.sampleSlugs || []).join(', ')}`
      );
      setWpContent('');
      setWpFileName('');
      void loadLibrary();
      onCatalogUpdated();
    } catch {
      setErrorBanner('Could not parse WordPress JSON/XML file.');
    } finally {
      setImportingWp(false);
    }
  };

  // Site & SEO Settings handlers
  const handleSaveSiteSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken) return;
    setSavingSettings(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const payload: Record<string, unknown> = {
        siteTitle: settingsDraft.siteTitle,
        metaDescription: settingsDraft.metaDescription,
        footerDisclosure: settingsDraft.footerDisclosure,
        copyrightText: settingsDraft.copyrightText,
      };
      if (youtubeApiKeyInput.trim()) {
        payload.youtubeApiKey = youtubeApiKeyInput.trim();
      }
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (!res.ok) {
        setErrorBanner('Could not save Site & SEO settings.');
        return;
      }
      const updated = (await res.json()) as SiteSettings;
      setSettingsDraft(updated);
      setYoutubeApiKeyInput('');
      setStatusBanner(
        payload.youtubeApiKey
          ? 'Site & SEO settings + YouTube Data API v3 key saved securely.'
          : 'Site & SEO settings saved.'
      );
      onConfigUpdated();
    } catch {
      setErrorBanner('Network error while saving settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleClearYoutubeApiKey = async () => {
    if (!adminToken) return;
    setClearingApiKey(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({
          siteTitle: settingsDraft.siteTitle,
          metaDescription: settingsDraft.metaDescription,
          footerDisclosure: settingsDraft.footerDisclosure,
          copyrightText: settingsDraft.copyrightText,
          clearYoutubeApiKey: true,
        }),
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (!res.ok) {
        setErrorBanner('Could not clear YouTube Data API v3 key.');
        return;
      }
      setSettingsDraft((await res.json()) as SiteSettings);
      setYoutubeApiKeyInput('');
      setStatusBanner('Stored Studio YouTube API key cleared.');
    } catch {
      setErrorBanner('Network error while clearing YouTube API key.');
    } finally {
      setClearingApiKey(false);
    }
  };

  const handleToggleMessageRead = async (msg: ContactMessage) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/admin/messages/${encodeURIComponent(msg.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ read: !msg.read }),
      });
      if (res.ok) {
        const data = (await res.json()) as { message: ContactMessage; unreadCount: number };
        setInboxMessages((prev) =>
          prev.map((m) => (m.id === msg.id ? data.message : m))
        );
        setUnreadCount(data.unreadCount);
      }
    } catch {
      setErrorBanner('Could not update message status.');
    }
  };

  const handleDeleteMessage = async (id: string) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/admin/messages/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (res.ok) {
        const data = (await res.json()) as { unreadCount: number };
        setInboxMessages((prev) => prev.filter((m) => m.id !== id));
        setUnreadCount(data.unreadCount);
      }
    } catch {
      setErrorBanner('Could not delete message.');
    }
  };

  // Blog Manager handlers
  const ACADEMIC_COVER_PRESETS: Array<{ label: string; url: string }> = [
    {
      label: 'Comedone Anatomy',
      url: '/src/assets/images/academic_comedone_anatomy_1797082622912.jpg',
    },
    {
      label: 'Pore Microscopy',
      url: '/src/assets/images/academic_pore_microscopy_1797082621213.jpg',
    },
    {
      label: 'Acne Dermatology',
      url: '/src/assets/images/academic_acne_dermatology_1797082621175.jpg',
    },
    {
      label: 'Cyst Pathology',
      url: '/src/assets/images/academic_cyst_pathology_1797082622007.jpg',
    },
    {
      label: 'Spa Lymphatic Care',
      url: '/src/assets/images/academic_spa_lymphatic_1797082623667.jpg',
    },
    {
      label: 'Extraction Tools',
      url: '/src/assets/images/academic_extraction_tools_1797082622613.jpg',
    },
  ];

  const openNewBlogEditor = () => {
    setErrorBanner(null);
    setStatusBanner(null);
    setEditingBlogId('new');
    setBlogSlugTouched(false);
    setBlogDraft({
      title: '',
      subtitle: '',
      slug: '',
      category: 'blackheads',
      authorName: 'Dr. Elena Rostova, Clinical Esthetician',
      readTimeMinutes: 5,
      coverImageUrl: '/src/assets/images/academic_comedone_anatomy_1797082622912.jpg',
      summary: '',
      contentHtml: '',
      pinned: false,
      affiliateProducts: [],
    });
  };

  const openEditBlogEditor = (blog: BlogPostItem) => {
    setErrorBanner(null);
    setStatusBanner(null);
    setEditingBlogId(blog.id);
    setBlogSlugTouched(true);
    setBlogDraft({
      title: blog.title,
      subtitle: blog.subtitle || '',
      slug: blog.slug,
      category: blog.category,
      authorName: blog.authorName,
      readTimeMinutes: blog.readTimeMinutes || 5,
      coverImageUrl: blog.coverImageUrl,
      summary: blog.summary,
      contentHtml: blog.contentHtml,
      pinned: Boolean(blog.pinned),
      affiliateProducts: Array.isArray(blog.affiliateProducts)
        ? blog.affiliateProducts.map((p) => ({ ...p }))
        : [],
    });
  };

  const handleAddAffiliateProductRow = () => {
    setBlogDraft((prev) => ({
      ...prev,
      affiliateProducts: [
        ...prev.affiliateProducts,
        {
          id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: '',
          description: '',
          priceHint: '$19.99',
          imageUrl: '/src/assets/images/academic_extraction_tools_1797082622613.jpg',
          affiliateUrl: 'https://www.amazon.com/dp/?tag=popaholicstv-20',
          ctaLabel: 'Check Price on Amazon',
        },
      ],
    }));
  };

  const handleSaveBlog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminToken || !blogDraft.title.trim()) {
      setErrorBanner('Article title is required.');
      return;
    }
    setSavingBlog(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const isNew = editingBlogId === 'new';
      const url = isNew
        ? '/api/admin/blogs'
        : `/api/admin/blogs/${encodeURIComponent(editingBlogId!)}`;
      const method = isNew ? 'POST' : 'PUT';

      const cleanContent = sanitizeRichDescriptionHtml(blogDraft.contentHtml, {
        maxVisibleChars: 100000,
        maxHtmlLength: 120000,
      });
      const wordCount = plainTextFromRichHtml(cleanContent).split(/\s+/).filter(Boolean).length;
      const estimatedRead = Math.max(1, Number(blogDraft.readTimeMinutes) || Math.ceil(wordCount / 180));

      const payload = {
        title: blogDraft.title.trim(),
        subtitle: blogDraft.subtitle.trim() || undefined,
        slug: blogDraft.slug.trim(),
        category: blogDraft.category,
        authorName: blogDraft.authorName.trim() || 'Skincare Expert',
        readTimeMinutes: estimatedRead,
        coverImageUrl: blogDraft.coverImageUrl.trim(),
        summary: blogDraft.summary.trim(),
        contentHtml: cleanContent,
        pinned: blogDraft.pinned,
        affiliateProducts: blogDraft.affiliateProducts
          .filter((p) => p.title.trim() && p.affiliateUrl.trim())
          .map((p) => ({
            ...p,
            title: p.title.trim(),
            description: p.description.trim(),
            priceHint: p.priceHint?.trim() || undefined,
            imageUrl: p.imageUrl.trim() || blogDraft.coverImageUrl.trim(),
            affiliateUrl: p.affiliateUrl.trim(),
            ctaLabel: p.ctaLabel?.trim() || 'Check Price on Amazon',
          })),
      };

      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      const data = (await res.json()) as { blog?: BlogPostItem; error?: string };
      if (!res.ok || !data.blog) {
        setErrorBanner(data.error || 'Could not save article.');
        return;
      }

      const saved = data.blog;
      setLibBlogs((prev) => {
        const next = isNew
          ? [saved, ...prev]
          : prev.map((b) => (b.id === saved.id ? saved : b));
        return next.sort((a, b) => {
          if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
          return b.publishedAt.localeCompare(a.publishedAt);
        });
      });
      setEditingBlogId(null);
      setStatusBanner(
        isNew
          ? `Published guide "${saved.title}" (/guides/${saved.slug}/).`
          : `Updated guide "${saved.title}".`
      );
      onBlogsUpdated?.();
    } catch {
      setErrorBanner('Network error while saving article.');
    } finally {
      setSavingBlog(false);
    }
  };

  const handleToggleBlogPinned = async (blog: BlogPostItem) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/admin/blogs/${encodeURIComponent(blog.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...authHeaders },
        body: JSON.stringify({ pinned: !blog.pinned }),
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as { blog: BlogPostItem };
        setLibBlogs((prev) =>
          prev
            .map((b) => (b.id === blog.id ? data.blog : b))
            .sort((a, b) => {
              if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
              return b.publishedAt.localeCompare(a.publishedAt);
            })
        );
        onBlogsUpdated?.();
      }
    } catch {
      setErrorBanner('Could not update pin state.');
    }
  };

  const handleDeleteBlog = async (blog: BlogPostItem) => {
    if (!adminToken) return;
    try {
      const res = await fetch(`/api/admin/blogs/${encodeURIComponent(blog.id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (res.ok) {
        setLibBlogs((prev) => prev.filter((b) => b.id !== blog.id));
        if (editingBlogId === blog.id) setEditingBlogId(null);
        setStatusBanner(`Deleted guide "${blog.title}".`);
        onBlogsUpdated?.();
      }
    } catch {
      setErrorBanner('Could not delete guide.');
    }
  };

  const filteredLibBlogs = useMemo(() => {
    const q = blogSearchFilter.trim().toLowerCase();
    return libBlogs.filter((b) => {
      if (blogCategoryFilter !== 'all' && b.category !== blogCategoryFilter) return false;
      if (
        q &&
        !`${b.title} ${b.slug} ${b.authorName} ${b.categoryLabel}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [libBlogs, blogCategoryFilter, blogSearchFilter]);

  const filteredInboxMessages = useMemo(() => {
    if (messagesFilter === 'unread') {
      return inboxMessages.filter((m) => !m.read);
    }
    return inboxMessages;
  }, [inboxMessages, messagesFilter]);

  const filteredChannelResults = useMemo(() => {
    const q = channelFilterQuery.trim().toLowerCase();
    return channelResults.filter((item) => {
      if (channelFilterKind === 'videos' && item.isShort) return false;
      if (channelFilterKind === 'shorts' && !item.isShort) return false;
      if (q && !`${item.title} ${item.categoryLabel}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [channelResults, channelFilterKind, channelFilterQuery]);

  const filteredLibVideos = useMemo(() => {
    const q = libFilter.trim().toLowerCase();
    return [...libVideos]
      .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
      .filter((v) => {
        if (libCategoryFilter !== 'all' && v.category !== libCategoryFilter) return false;
        const vStatus = v.youtubeId ? verifyById[v.youtubeId]?.status : undefined;
        if (libVerifyFilter === 'verified' && vStatus !== 'verified') return false;
        if (libVerifyFilter === 'issues' && vStatus !== 'unplayable' && vStatus !== 'missing') {
          return false;
        }
        if (q && !`${v.title} ${v.slug} ${v.categoryLabel} ${v.channelHint}`.toLowerCase().includes(q)) {
          return false;
        }
        return true;
      });
  }, [libVideos, libFilter, libCategoryFilter, libVerifyFilter, verifyById]);

  if (!open) return null;

  const isAuthenticated = Boolean(adminToken && authStatus?.authorized !== false);

  const renderCandidateList = (
    list: YouTubeCandidateItem[],
    selected: Record<string, boolean>,
    setSelected: React.Dispatch<React.SetStateAction<Record<string, boolean>>>,
    setList: React.Dispatch<React.SetStateAction<YouTubeCandidateItem[]>>,
    allSourceItems?: YouTubeCandidateItem[],
    pagination?: {
      nextPageToken: string | null;
      totalResults: number | null;
      source: 'youtube-api-v3' | 'fallback' | null;
      loadingMore: boolean;
      loadedCount: number;
      onLoadMore: () => void;
    }
  ) => {
    const sourceList = allSourceItems ?? list;
    const newItems = list.filter((i) => !i.alreadyInApp);
    const chosenItems = sourceList.filter((i) => selected[i.youtubeId] && !i.alreadyInApp);
    const allNewSelected = newItems.length > 0 && newItems.every((i) => selected[i.youtubeId]);

    return (
      <div className="space-y-3">
        {pagination && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/50 px-3 py-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-2 text-zinc-600 dark:text-zinc-300">
              <span className="font-mono font-semibold tabular-nums">
                Loaded {pagination.loadedCount.toLocaleString('en-US')}
                {typeof pagination.totalResults === 'number' && pagination.totalResults > 0
                  ? ` of ~${pagination.totalResults.toLocaleString('en-US')} videos`
                  : ' videos'}
              </span>
              {pagination.source === 'youtube-api-v3' ? (
                <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 font-medium">
                  <CheckCircle2 className="w-3 h-3" />
                  YouTube Data API v3
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 px-2 py-0.5 font-medium">
                  Fallback Mode
                </span>
              )}
            </div>

            {pagination.source !== 'youtube-api-v3' && (
              <button
                type="button"
                onClick={() => setActiveTab('settings')}
                className="text-[11px] font-semibold text-[#C8641B] dark:text-[#EE8B42] hover:underline inline-flex items-center gap-1"
              >
                <KeyRound className="w-3 h-3" />
                <span>Add YouTube API Key for 100% archive</span>
              </button>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            disabled={newItems.length === 0}
            onClick={() => {
              setSelected((prev) => {
                const next = { ...prev };
                newItems.forEach((it) => {
                  next[it.youtubeId] = !allNewSelected;
                });
                return next;
              });
            }}
            className="min-h-[38px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40"
          >
            {allNewSelected ? (
              <CheckSquare className="w-4 h-4 text-[#E07E33]" />
            ) : (
              <Square className="w-4 h-4" />
            )}
            <span>
              {allNewSelected ? 'Deselect All' : `Select All Loaded (${newItems.length})`}
            </span>
          </button>

          <button
            type="button"
            disabled={importing || chosenItems.length === 0}
            onClick={() =>
              void importCandidateItems(chosenItems, (importedIds) => {
                setList((prev) =>
                  prev.map((it) =>
                    importedIds.has(it.youtubeId) ? { ...it, alreadyInApp: true } : it
                  )
                );
                setSelected({});
              })
            }
            className="min-h-[40px] px-4 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 hover:opacity-95 transition-opacity"
          >
            {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
            <span>Import Selected Videos to Site ({chosenItems.length})</span>
          </button>
        </div>

        <div className="space-y-2 max-h-[360px] overflow-y-auto pr-1">
          {list.length === 0 ? (
            <p className="py-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
              No videos match the current filter.
            </p>
          ) : (
            list.map((item) => {
              const isChecked = Boolean(selected[item.youtubeId]);
              return (
                <div
                  key={`${item.youtubeId}-${item.isShort ? 's' : 'v'}`}
                  role={item.alreadyInApp ? undefined : 'checkbox'}
                  aria-checked={item.alreadyInApp ? true : isChecked}
                  tabIndex={item.alreadyInApp ? -1 : 0}
                  onClick={() => {
                    if (item.alreadyInApp) return;
                    setSelected((prev) => ({
                      ...prev,
                      [item.youtubeId]: !prev[item.youtubeId],
                    }));
                  }}
                  onKeyDown={(e) => {
                    if (item.alreadyInApp) return;
                    if (e.key === ' ' || e.key === 'Enter') {
                      e.preventDefault();
                      setSelected((prev) => ({
                        ...prev,
                        [item.youtubeId]: !prev[item.youtubeId],
                      }));
                    }
                  }}
                  className={`flex items-center gap-3 p-2.5 rounded-xl border transition-colors ${
                    item.alreadyInApp
                      ? 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/40 dark:bg-zinc-900/30 opacity-80'
                      : isChecked
                        ? 'cursor-pointer border-[#E07E33]/70 bg-[#E07E33]/5 dark:bg-[#E07E33]/10'
                        : 'cursor-pointer border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 hover:bg-zinc-100/80 dark:hover:bg-zinc-800/60'
                  }`}
                >
                  <span className="shrink-0">
                    {item.alreadyInApp || isChecked ? (
                      <CheckSquare className="w-5 h-5 text-[#E07E33]" />
                    ) : (
                      <Square className="w-5 h-5 text-zinc-400" />
                    )}
                  </span>

                  <img
                    src={item.thumbnailUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-20 h-12 rounded-lg object-cover bg-zinc-800 shrink-0"
                  />

                  <div className="min-w-0 flex-1">
                    <p className="text-xs sm:text-sm font-medium text-zinc-900 dark:text-zinc-100 line-clamp-1">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5 truncate">
                      {item.channelHint} · {item.isShort ? 'Short' : item.categoryLabel}
                      {item.durationText ? ` · ${item.durationText}` : ''}
                    </p>
                    {item.description && (
                      <p className="text-[11px] text-zinc-400 dark:text-zinc-500 mt-0.5 line-clamp-1">
                        {plainTextFromRichHtml(item.description)}
                      </p>
                    )}
                  </div>

                  {item.alreadyInApp ? (
                    <span className="shrink-0 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1 px-2">
                      <Check className="w-3.5 h-3.5" />
                      <span>Already Added</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={importing}
                      onClick={(e) => {
                        e.stopPropagation();
                        void importCandidateItems([item], (importedIds) => {
                          setList((prev) =>
                            prev.map((it) =>
                              importedIds.has(it.youtubeId) ? { ...it, alreadyInApp: true } : it
                            )
                          );
                        });
                      }}
                      className="shrink-0 min-h-[34px] px-3 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center gap-1 hover:opacity-90"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Import</span>
                    </button>
                  )}
                </div>
              );
            })
          )}
        </div>

        {pagination?.nextPageToken && (
          <div className="pt-1 flex justify-center">
            <button
              type="button"
              disabled={pagination.loadingMore}
              onClick={pagination.onLoadMore}
              className="w-full sm:w-auto min-h-[42px] px-6 rounded-xl border border-[#E07E33] bg-[#E07E33]/10 text-[#C8641B] dark:text-[#EE8B42] text-xs font-bold inline-flex items-center justify-center gap-2 hover:bg-[#E07E33]/15 disabled:opacity-50 transition-colors"
            >
              {pagination.loadingMore ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ArrowDown className="w-4 h-4" />
              )}
              <span>
                {pagination.loadingMore
                  ? 'Loading Next 50 Videos...'
                  : 'Load More Videos (Next 50)'}
              </span>
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Studio Admin & Analytics Center"
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-5xl max-h-[92dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#E07E33]/15 text-[#C8641B] dark:text-[#EE8B42] flex items-center justify-center">
              <BarChart3 className="w-5 h-5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-zinc-900 dark:text-zinc-50">
                + Studio · Admin &amp; Analytics Center
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Manage videos, WordPress slugs, static/in-feed ads, and site SEO
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            {isAuthenticated && (
              <>
                <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-[11px] font-medium max-w-[200px] truncate">
                  {signedInEmail || authStatus?.email || 'Admin'}
                </span>
                <button
                  type="button"
                  onClick={() => void handleGoogleSignOut()}
                  className="min-h-[38px] px-3 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1.5"
                  title="Sign out of Google Admin"
                >
                  <LogOut className="w-4 h-4" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] min-w-[38px] rounded-xl text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 flex items-center justify-center"
              aria-label="Close Studio"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {!isAuthenticated ? (
            <div className="max-w-sm mx-auto py-8 space-y-5">
              <div className="flex flex-col items-center text-center space-y-2">
                <span className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-[#C8641B] dark:text-[#EE8B42]">
                  <Lock className="w-6 h-6" />
                </span>
                <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                  Admin Studio Sign In
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  Sign in with your authorized Google account to manage videos, descriptions, comments, ads, and SEO settings. All site data is served directly from the local server.
                </p>
              </div>

              {authError && (
                <div className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-xl px-3.5 py-2.5 text-center space-y-2">
                  <p>{authError}</p>
                  {showDomainHelp && typeof window !== 'undefined' && (
                    <div className="pt-1 border-t border-red-200/70 dark:border-red-800/50 text-[11px] space-y-1.5">
                      <p>
                        Add <span className="font-mono font-semibold">{window.location.hostname}</span> under Authorized Domains in Firebase Authentication.
                      </p>
                      <a
                        href={FIREBASE_AUTH_SETTINGS_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold underline"
                      >
                        <span>Open Firebase Auth Settings</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={signingInGoogle || authLoading}
                  onClick={() => void handleGoogleSignIn()}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-[#E07E33] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-95 disabled:opacity-50 transition-opacity shadow-xs"
                >
                  {signingInGoogle || authLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="w-4 h-4" />
                  )}
                  <span>
                    {signingInGoogle
                      ? 'Signing in with Google...'
                      : authLoading
                      ? 'Checking session...'
                      : 'Sign in with Google'}
                  </span>
                </button>

                {!embeddedInIframe && (
                  <button
                    type="button"
                    disabled={signingInGoogle || authLoading}
                    onClick={() => void handleGoogleRedirectSignIn()}
                    className="w-full min-h-[40px] px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors"
                  >
                    Continue via Google Redirect (if popup blocked)
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {/* Top KPI Summary Bar */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 px-4 py-3">
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Total Videos
                  </p>
                  <p className="mt-1 text-xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                    {kpiStats.totalVideos.toLocaleString('en-US')}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 px-4 py-3">
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Total Ad Views
                  </p>
                  <p className="mt-1 text-xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                    {kpiStats.totalAdViews.toLocaleString('en-US')}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 px-4 py-3">
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Total Ad Clicks
                  </p>
                  <p className="mt-1 text-xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                    {kpiStats.totalAdClicks.toLocaleString('en-US')}
                  </p>
                </div>
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 px-4 py-3">
                  <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                    Overall CTR %
                  </p>
                  <p className="mt-1 text-xl font-bold font-mono tabular-nums text-[#C8641B] dark:text-[#EE8B42]">
                    {kpiStats.overallCtr}
                  </p>
                </div>
              </div>

              {/* Organized Dashboard Tabs */}
              <div className="flex items-center gap-1.5 border-b border-zinc-200 dark:border-zinc-800 pb-3 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'add-video', label: 'Add Video', icon: Plus },
                    { id: 'manage-videos', label: 'Manage Videos', icon: ListVideo },
                    { id: 'blog-manager', label: 'Blog Manager', icon: BookOpen, badge: libBlogs.length },
                    { id: 'ad-manager', label: 'Ad Manager', icon: Megaphone },
                    {
                      id: 'analytics',
                      label: 'Ziyaretçi İstatistikleri',
                      icon: BarChart3,
                      badge: analyticsStats?.dailyUniqueVisitors,
                    },
                    { id: 'wordpress', label: 'WordPress Import', icon: FileCode2 },
                    { id: 'messages', label: 'Messages', icon: Mail, badge: unreadCount },
                    { id: 'settings', label: 'Site & SEO Settings', icon: Settings },
                  ] as Array<{
                    id: StudioTab;
                    label: string;
                    icon: typeof Plus;
                    badge?: number;
                  }>
                ).map((t) => {
                  const Icon = t.icon;
                  const active = activeTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(t.id);
                        setErrorBanner(null);
                        setStatusBanner(null);
                        if (t.id === 'messages') {
                          void loadMessages();
                        } else if (t.id === 'blog-manager') {
                          void loadBlogs();
                        } else if (t.id === 'analytics') {
                          void loadAnalyticsStats();
                        }
                      }}
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors ${
                        active
                          ? 'bg-[#E07E33] text-white'
                          : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-700/70'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{t.label}</span>
                      {typeof t.badge === 'number' && t.badge > 0 && (
                        <span
                          className={`ml-0.5 px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${
                            active
                              ? 'bg-white/25 text-white'
                              : 'bg-[#E07E33] text-white'
                          }`}
                        >
                          {t.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {statusBanner && (
                <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  {statusBanner}
                </div>
              )}
              {errorBanner && (
                <div className="rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 px-3.5 py-2.5 text-xs font-medium text-red-700 dark:text-red-300">
                  {errorBanner}
                </div>
              )}

              {/* Tab 1: Add Video (Single + YouTube Search + Channel + Bulk URLs) */}
              {activeTab === 'add-video' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'single', label: 'Single Video + Custom Slug', icon: Plus },
                        { id: 'search', label: 'Search YouTube', icon: Search },
                        { id: 'channel', label: 'Whole Channel', icon: Tv },
                        { id: 'urls', label: 'Batch URLs', icon: Link2 },
                      ] as const
                    ).map((m) => {
                      const Icon = m.icon;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setAddSubMode(m.id)}
                          className={`min-h-[34px] px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 border transition-colors ${
                            addSubMode === m.id
                              ? 'border-[#E07E33] bg-[#E07E33]/10 text-[#C8641B] dark:text-[#EE8B42]'
                              : 'border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-400 hover:bg-zinc-50 dark:hover:bg-zinc-800/50'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                          <span>{m.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {addSubMode === 'single' && (
                    <form onSubmit={handleAddSingleVideo} className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="sm:col-span-2 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300">
                            Video URL or Custom Embed Code *
                          </label>
                          {singleVideoUrl.trim() && (
                            detectedSingleSource ? (
                              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                Detected: {detectedSingleSource.platformLabel}
                              </span>
                            ) : (
                              <span className="text-[11px] font-medium text-amber-600 dark:text-amber-400">
                                Enter a supported video URL or valid &lt;iframe&gt; embed code
                              </span>
                            )
                          )}
                        </div>
                        <textarea
                          rows={2}
                          required
                          value={singleVideoUrl}
                          onChange={(e) => setSingleVideoUrl(e.target.value)}
                          placeholder="Paste a YouTube, TikTok, Instagram, Facebook, X, Reddit, Rumble, Pinterest, Twitch, VK, Vimeo, Dailymotion, MP4/M3U8 URL, or raw <iframe> embed code..."
                          className="w-full p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:border-[#E07E33]"
                        />
                        <div className="flex flex-wrap items-center gap-1.5">
                          {SUPPORTED_NETWORK_BADGES.map((net) => {
                            const matched = detectedSingleSource?.platform === net.id;
                            return (
                              <span
                                key={net.id}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors ${
                                  matched
                                    ? 'border-[#E07E33] bg-[#E07E33]/15 text-[#C8641B] dark:text-[#EE8B42] font-semibold'
                                    : 'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 text-zinc-500 dark:text-zinc-400'
                                }`}
                              >
                                {net.label}
                              </span>
                            );
                          })}
                          {detectedSingleSource?.platform === 'iframe' && (
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold border border-[#E07E33] bg-[#E07E33]/15 text-[#C8641B] dark:text-[#EE8B42]">
                              Custom Embed
                            </span>
                          )}
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                          Video Title (optional — auto-fetches when supported)
                        </label>
                        <input
                          type="text"
                          value={singleTitle}
                          onChange={(e) => {
                            const val = e.target.value;
                            setSingleTitle(val);
                            if (!singleSlugTouched) {
                              setSingleSlug(slugifyClient(val));
                            }
                          }}
                          placeholder="Deep Blackhead Extraction Session"
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:border-[#E07E33]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                          Custom URL Slug
                        </label>
                        <div className="flex items-center rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 px-3">
                          <span className="text-xs font-mono text-zinc-400 shrink-0">/</span>
                          <input
                            type="text"
                            value={singleSlug}
                            onChange={(e) => {
                              setSingleSlugTouched(true);
                              setSingleSlug(slugifyClient(e.target.value));
                            }}
                            placeholder="deep-blackhead-extraction"
                            className="w-full min-h-[40px] px-1 bg-transparent text-sm font-mono focus:outline-none"
                          />
                          <span className="text-xs font-mono text-zinc-400 shrink-0">/</span>
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                          Custom Thumbnail URL (optional — auto-fetched when supported)
                        </label>
                        <input
                          type="url"
                          value={singleCustomThumbnail}
                          onChange={(e) => setSingleCustomThumbnail(e.target.value)}
                          placeholder="https://example.com/poster-thumbnail.jpg"
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:border-[#E07E33]"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                          Category
                        </label>
                        <select
                          value={singleCategory}
                          onChange={(e) =>
                            setSingleCategory(e.target.value as Exclude<VideoCategoryId, 'all' | 'for-you'>)
                          }
                          className="w-full min-h-[42px] px-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm"
                        >
                          {NICHE_CATEGORIES.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                          Tags (comma separated)
                        </label>
                        <input
                          type="text"
                          value={singleTags}
                          onChange={(e) => setSingleTags(e.target.value)}
                          placeholder="blackheads, skincare, spa"
                          className="w-full min-h-[42px] px-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:border-[#E07E33]"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                          Video Description (Rich Editor — preserves bold headings &amp; copy-paste)
                        </label>
                        <RichDescriptionEditor
                          value={singleDescription}
                          onChange={setSingleDescription}
                          minHeightClass="min-h-[110px]"
                          maxLength={MAX_RICH_DESCRIPTION_LENGTH}
                          ariaLabel="Publish video description editor"
                        />
                      </div>

                      <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-1">
                        <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={singlePinned}
                            onChange={(e) => setSinglePinned(e.target.checked)}
                            className="rounded border-zinc-300 text-[#E07E33] focus:ring-[#E07E33]"
                          />
                          <span>Pin to top of home feed</span>
                        </label>

                        <button
                          type="submit"
                          disabled={savingSingleVideo}
                          className="min-h-[42px] px-5 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 disabled:opacity-50"
                        >
                          {savingSingleVideo ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Plus className="w-4 h-4" />
                          )}
                          <span>Publish Video</span>
                        </button>
                      </div>
                    </form>
                  )}

                  {addSubMode === 'search' && (
                    <div className="space-y-3">
                      {!settingsDraft.youtubeApiKeyConfigured && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-300">
                          <span>
                            Add your <strong>YouTube Data API v3 Key</strong> in Site &amp; SEO Settings to unlock 50 results per page, View Count / Date filters, and unlimited pagination.
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('settings')}
                            className="font-semibold underline hover:opacity-80 shrink-0"
                          >
                            Open API Settings
                          </button>
                        </div>
                      )}

                      <form onSubmit={handleYoutubeSearch} className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="search"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Search all of YouTube (e.g., Sac Dep Spa blackheads)"
                          className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm"
                        />
                        <select
                          value={searchOrder}
                          onChange={(e) =>
                            setSearchOrder(e.target.value as 'relevance' | 'viewCount' | 'date')
                          }
                          aria-label="Sort search results"
                          className="min-h-[42px] px-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs font-medium"
                        >
                          <option value="relevance">Relevance</option>
                          <option value="viewCount">Most Viewed</option>
                          <option value="date">Upload Date</option>
                        </select>
                        <select
                          value={searchType}
                          onChange={(e) => setSearchType(e.target.value as 'auto' | 'video' | 'short')}
                          aria-label="Save format"
                          className="min-h-[42px] px-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs font-medium"
                        >
                          <option value="auto">Auto (Videos &amp; Shorts)</option>
                          <option value="video">Save as Videos</option>
                          <option value="short">Save as Shorts</option>
                        </select>
                        <button
                          type="submit"
                          disabled={searching}
                          className="min-h-[42px] px-4 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                        >
                          {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                          <span>Search</span>
                        </button>
                      </form>
                      {searchResults.length > 0 &&
                        renderCandidateList(
                          searchResults,
                          searchSelected,
                          setSearchSelected,
                          setSearchResults,
                          searchResults,
                          {
                            nextPageToken: searchNextToken,
                            totalResults: searchTotalResults,
                            source: searchSource,
                            loadingMore: loadingMoreSearch,
                            loadedCount: searchResults.length,
                            onLoadMore: () => void runYoutubeSearch(true),
                          }
                        )}
                    </div>
                  )}

                  {addSubMode === 'channel' && (
                    <div className="space-y-3">
                      {!settingsDraft.youtubeApiKeyConfigured && (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/70 dark:bg-amber-950/20 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-300">
                          <span>
                            Add your <strong>YouTube Data API v3 Key</strong> in Site &amp; SEO Settings to fetch 100% of any channel&apos;s uploads playlist (50 videos per page, full archive).
                          </span>
                          <button
                            type="button"
                            onClick={() => setActiveTab('settings')}
                            className="font-semibold underline hover:opacity-80 shrink-0"
                          >
                            Open API Settings
                          </button>
                        </div>
                      )}

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void fetchChannelByTarget(channelInput, { keepMatchedList: false });
                        }}
                        className="space-y-2.5"
                      >
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={channelInput}
                            onChange={(e) => setChannelInput(e.target.value)}
                            placeholder="YouTube Channel URL, @handle, or Channel ID (UC...)"
                            className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm"
                          />
                          <button
                            type="submit"
                            disabled={fetchingChannel}
                            className="min-h-[42px] px-4 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                          >
                            {fetchingChannel ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                            <span>Fetch Channel Archive</span>
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={channelMode}
                            onChange={(e) => setChannelMode(e.target.value as 'both' | 'videos' | 'shorts')}
                            className="min-h-[36px] px-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs font-medium"
                          >
                            <option value="both">Videos + Shorts</option>
                            <option value="videos">Videos only</option>
                            <option value="shorts">Shorts only</option>
                          </select>
                          <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 px-2">
                            50 videos per page · Full archive pagination
                          </span>
                          {matchedChannels.length > 1 && (
                            <select
                              value={resolvedChannelPath}
                              onChange={(e) => {
                                const selectedMatch = matchedChannels.find(
                                  (m) => m.path === e.target.value
                                );
                                void fetchChannelByTarget(e.target.value, {
                                  keepMatchedList: true,
                                  uploadsPlaylistIdOverride: selectedMatch?.uploadsPlaylistId,
                                  channelNameOverride: selectedMatch?.title,
                                });
                              }}
                              className="min-h-[36px] px-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs font-medium max-w-xs"
                            >
                              {matchedChannels.map((ch) => (
                                <option key={ch.path} value={ch.path}>
                                  {ch.title} {ch.subtitle ? `(${ch.subtitle})` : ''}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      </form>

                      {channelResults.length > 0 && (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
                            <span className="font-medium text-zinc-700 dark:text-zinc-200">
                              {channelName}
                            </span>
                            <div className="flex items-center gap-2">
                              <input
                                type="search"
                                value={channelFilterQuery}
                                onChange={(e) => setChannelFilterQuery(e.target.value)}
                                placeholder="Filter loaded..."
                                className="min-h-[32px] px-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs"
                              />
                              <select
                                value={channelFilterKind}
                                onChange={(e) => setChannelFilterKind(e.target.value as 'all' | 'videos' | 'shorts')}
                                className="min-h-[32px] px-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs"
                              >
                                <option value="all">All</option>
                                <option value="videos">Videos</option>
                                <option value="shorts">Shorts</option>
                              </select>
                            </div>
                          </div>
                          {renderCandidateList(
                            filteredChannelResults,
                            channelSelected,
                            setChannelSelected,
                            setChannelResults,
                            channelResults,
                            {
                              nextPageToken: channelNextToken,
                              totalResults: channelTotalResults,
                              source: channelSource,
                              loadingMore: loadingMoreChannel,
                              loadedCount: channelResults.length,
                              onLoadMore: () =>
                                void fetchChannelByTarget(resolvedChannelPath || channelInput, {
                                  keepMatchedList: true,
                                  pageToken: channelNextToken || undefined,
                                  uploadsPlaylistIdOverride: channelUploadsPlaylistId || undefined,
                                  channelNameOverride: channelName || undefined,
                                }),
                            }
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {addSubMode === 'urls' && (
                    <div className="space-y-3">
                      <form onSubmit={handleLookupUrls} className="space-y-2.5">
                        <textarea
                          rows={3}
                          value={urlInput}
                          onChange={(e) => setUrlInput(e.target.value)}
                          placeholder="Paste one or more YouTube links (watch?v=, shorts/, youtu.be)..."
                          className="w-full p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs font-mono"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            value={urlTargetType}
                            onChange={(e) => setUrlTargetType(e.target.value as 'auto' | 'video' | 'short')}
                            className="min-h-[38px] px-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs"
                          >
                            <option value="auto">Auto-detect</option>
                            <option value="video">Save as Videos</option>
                            <option value="short">Save as Shorts</option>
                          </select>
                          <select
                            value={urlCategory}
                            onChange={(e) => setUrlCategory(e.target.value as CategoryOption)}
                            className="min-h-[38px] px-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs"
                          >
                            <option value="auto">Auto category</option>
                            {NICHE_CATEGORIES.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="submit"
                            disabled={lookingUpUrls}
                            className="min-h-[38px] px-4 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            {lookingUpUrls ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                            <span>Verify Links</span>
                          </button>
                        </div>
                      </form>
                      {urlResults.length > 0 &&
                        renderCandidateList(urlResults, urlSelected, setUrlSelected, setUrlResults)}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 2: Manage Videos */}
              {activeTab === 'manage-videos' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                      <input
                        type="search"
                        value={libFilter}
                        onChange={(e) => setLibFilter(e.target.value)}
                        placeholder="Search by title, slug, or category..."
                        className="flex-1 min-w-[180px] min-h-[38px] px-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs"
                      />
                      <select
                        value={libCategoryFilter}
                        onChange={(e) => setLibCategoryFilter(e.target.value)}
                        className="min-h-[38px] px-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs font-medium"
                      >
                        <option value="all">All Categories</option>
                        {NICHE_CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <select
                        value={libVerifyFilter}
                        onChange={(e) => setLibVerifyFilter(e.target.value as 'all' | 'verified' | 'issues')}
                        className="min-h-[38px] px-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs font-medium"
                      >
                        <option value="all">All Status</option>
                        <option value="verified">Verified</option>
                        <option value="issues">Issues</option>
                      </select>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={verifyingCatalog}
                        onClick={() => void runVerification()}
                        className="min-h-[38px] px-3.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        {verifyingCatalog ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5" />
                        )}
                        <span>Verify Playability</span>
                      </button>
                      {lastVerifyReport && lastVerifyReport.issueCount > 0 && (
                        <button
                          type="button"
                          disabled={removingBroken}
                          onClick={() =>
                            void handleRemoveUnplayable(
                              lastVerifyReport.results
                                .filter((r) => r.status !== 'verified')
                                .map((r) => r.youtubeId)
                            )
                          }
                          className="min-h-[38px] px-3 rounded-xl bg-red-600 text-white text-xs font-semibold"
                        >
                          Remove Broken ({lastVerifyReport.issueCount})
                        </button>
                      )}
                    </div>
                  </div>

                  {loadingLibrary ? (
                    <div className="py-10 flex justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-[#E07E33]" />
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                        <p>
                          Showing {Math.min(filteredLibVideos.length, 150)} of {filteredLibVideos.length} videos · {libShorts.length} Shorts
                        </p>
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-sans font-medium">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>VPS Sunucu Kataloğu Aktif ({libVideos.length} video)</span>
                        </span>
                      </div>
                      {filteredLibVideos.slice(0, 150).map((video) => {
                        const isEditing = editingVideoId === video.id;
                        const vCheck = video.youtubeId ? verifyById[video.youtubeId] : undefined;
                        const videoPlatform = detectVideoPlatform(video);
                        const editParsedSource = isEditing
                          ? parseUniversalVideoInput(editDraft.videoUrl)
                          : null;
                        return (
                          <div
                            key={video.id}
                            className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 space-y-2.5"
                          >
                            <div className="flex items-center gap-3">
                              {video.thumbnailUrl ? (
                                <img
                                  src={video.thumbnailUrl}
                                  alt={video.title}
                                  referrerPolicy="no-referrer"
                                  className="w-20 h-12 rounded-lg object-cover bg-zinc-800 shrink-0"
                                />
                              ) : (
                                <div className="w-20 h-12 rounded-lg bg-zinc-800 flex items-center justify-center shrink-0 text-zinc-400">
                                  <Film className="w-4 h-4" />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  {video.pinned && (
                                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#C8641B] dark:text-[#EE8B42]">
                                      <Pin className="w-3 h-3" /> Pinned
                                    </span>
                                  )}
                                  <p className="text-xs sm:text-sm font-semibold text-zinc-900 dark:text-zinc-100 line-clamp-1">
                                    {video.title}
                                  </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                                  <span className="font-medium text-zinc-600 dark:text-zinc-300">
                                    {PLATFORM_LABELS[videoPlatform]}
                                  </span>
                                  <span>·</span>
                                  <span>{video.categoryLabel}</span>
                                  <span>·</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      onNavigateSlug?.(video.slug);
                                      onClose();
                                    }}
                                    className="font-mono text-[#C8641B] dark:text-[#EE8B42] hover:underline"
                                  >
                                    /{video.slug}/
                                  </button>
                                  <span>·</span>
                                  <span className="font-mono tabular-nums">{video.viewCount ?? 0} views</span>
                                  {vCheck && (
                                    <>
                                      <span>·</span>
                                      <span
                                        className={
                                          vCheck.status === 'verified'
                                            ? 'text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-0.5'
                                            : 'text-red-600 dark:text-red-400 inline-flex items-center gap-0.5'
                                        }
                                      >
                                        {vCheck.status === 'verified' ? (
                                          <CheckCircle2 className="w-3 h-3" />
                                        ) : (
                                          <AlertTriangle className="w-3 h-3" />
                                        )}
                                        {vCheck.reason}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => void handleTogglePin(video)}
                                  title={video.pinned ? 'Unpin from top' : 'Pin to Top'}
                                  className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-medium inline-flex items-center gap-1 border transition-colors ${
                                    video.pinned
                                      ? 'border-[#E07E33] bg-[#E07E33]/10 text-[#C8641B] dark:text-[#EE8B42]'
                                      : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                                  }`}
                                >
                                  <Pin className="w-3.5 h-3.5" />
                                  <span className="hidden md:inline">
                                    {video.pinned ? 'Pinned' : 'Pin to Top'}
                                  </span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    isEditing ? setEditingVideoId(null) : startEditingVideo(video)
                                  }
                                  className="min-h-[34px] px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center gap-1"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                  <span className="hidden md:inline">Edit</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteItem('video', video.id)}
                                  className="min-h-[34px] min-w-[34px] rounded-lg text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center"
                                  aria-label={`Delete ${video.title}`}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>

                            {isEditing && (
                              <div className="pt-2.5 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <div className="sm:col-span-2">
                                  <div className="flex items-center justify-between gap-2 mb-1">
                                    <label className="block text-[11px] font-medium text-zinc-500">
                                      Video URL or Custom Embed Code
                                    </label>
                                    {editDraft.videoUrl.trim() && (
                                      <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                                        {editParsedSource
                                          ? `Detected: ${editParsedSource.platformLabel}`
                                          : 'Invalid URL or <iframe> embed'}
                                      </span>
                                    )}
                                  </div>
                                  <textarea
                                    rows={2}
                                    value={editDraft.videoUrl}
                                    onChange={(e) =>
                                      setEditDraft((prev) => ({ ...prev, videoUrl: e.target.value }))
                                    }
                                    placeholder="YouTube, TikTok, Instagram, Facebook, X, Reddit, Rumble, Pinterest, Twitch, VK, Vimeo, Dailymotion, MP4, or <iframe>..."
                                    className="w-full p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-mono"
                                  />
                                </div>
                                <div className="sm:col-span-2">
                                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                                    Custom Thumbnail URL (optional)
                                  </label>
                                  <input
                                    type="url"
                                    value={editDraft.customThumbnailUrl}
                                    onChange={(e) =>
                                      setEditDraft((prev) => ({
                                        ...prev,
                                        customThumbnailUrl: e.target.value,
                                      }))
                                    }
                                    placeholder="https://example.com/custom-poster.jpg"
                                    className="w-full min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                                    Title
                                  </label>
                                  <input
                                    type="text"
                                    value={editDraft.title}
                                    onChange={(e) =>
                                      setEditDraft((prev) => ({ ...prev, title: e.target.value }))
                                    }
                                    className="w-full min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                                    URL Slug
                                  </label>
                                  <input
                                    type="text"
                                    value={editDraft.slug}
                                    onChange={(e) =>
                                      setEditDraft((prev) => ({
                                        ...prev,
                                        slug: slugifyClient(e.target.value),
                                      }))
                                    }
                                    className="w-full min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                                    Category
                                  </label>
                                  <select
                                    value={editDraft.category}
                                    onChange={(e) =>
                                      setEditDraft((prev) => ({
                                        ...prev,
                                        category: e.target.value as Exclude<
                                          VideoCategoryId,
                                          'all' | 'for-you'
                                        >,
                                      }))
                                    }
                                    className="w-full min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                                  >
                                    {NICHE_CATEGORIES.map((c) => (
                                      <option key={c.id} value={c.id}>
                                        {c.label}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                                <div className="sm:col-span-2">
                                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                                    Video Description (Rich Editor)
                                  </label>
                                  <RichDescriptionEditor
                                    value={editDraft.description}
                                    onChange={(nextHtml) =>
                                      setEditDraft((prev) => ({
                                        ...prev,
                                        description: nextHtml,
                                      }))
                                    }
                                    minHeightClass="min-h-[110px]"
                                    maxLength={MAX_RICH_DESCRIPTION_LENGTH}
                                    ariaLabel="Edit video description editor"
                                  />
                                </div>
                                <div className="sm:col-span-2 flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setEditingVideoId(null)}
                                    className="min-h-[34px] px-3 rounded-lg text-xs text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    disabled={savingEdit}
                                    onClick={() => void handleSaveVideoEdit(video.id)}
                                    className="min-h-[34px] px-4 rounded-lg bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1"
                                  >
                                    <Save className="w-3.5 h-3.5" />
                                    <span>{savingEdit ? 'Saving...' : 'Save Changes'}</span>
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 2.5: Skincare Blog Manager */}
              {activeTab === 'blog-manager' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                        Skincare Guides &amp; Amazon Affiliate Articles
                      </h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Create, edit, or pin long-form US dermatology guides and pair Amazon Recommended Skincare Tools
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={openNewBlogEditor}
                      className="min-h-[38px] px-4 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95"
                    >
                      <Plus className="w-4 h-4" />
                      <span>New Skincare Guide</span>
                    </button>
                  </div>

                  {editingBlogId && (
                    <form
                      onSubmit={handleSaveBlog}
                      className="rounded-2xl border-2 border-[#E07E33]/40 bg-zinc-50/90 dark:bg-zinc-900/70 p-4 sm:p-5 space-y-4"
                    >
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-zinc-200 dark:border-zinc-800">
                        <h4 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                          {editingBlogId === 'new' ? 'Create New Skincare Guide' : 'Edit Skincare Guide'}
                        </h4>
                        <button
                          type="button"
                          onClick={() => setEditingBlogId(null)}
                          className="text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
                        >
                          Cancel
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 mb-1">
                            Article Title *
                          </label>
                          <input
                            type="text"
                            required
                            value={blogDraft.title}
                            onChange={(e) => {
                              const nextTitle = e.target.value;
                              setBlogDraft((prev) => ({
                                ...prev,
                                title: nextTitle,
                                slug: blogSlugTouched ? prev.slug : slugifyClient(nextTitle),
                              }));
                            }}
                            placeholder="e.g., Clinical Blackhead Extraction: Dermatology Safety Guide"
                            className="w-full min-h-[38px] px-3 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-sm"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 mb-1">
                            URL Slug (/guides/{blogDraft.slug || '...'}/)
                          </label>
                          <input
                            type="text"
                            value={blogDraft.slug}
                            onChange={(e) => {
                              setBlogSlugTouched(true);
                              setBlogDraft((prev) => ({
                                ...prev,
                                slug: slugifyClient(e.target.value),
                              }));
                            }}
                            className="w-full min-h-[38px] px-3 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-mono"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 mb-1">
                            Category
                          </label>
                          <select
                            value={blogDraft.category}
                            onChange={(e) =>
                              setBlogDraft((prev) => ({
                                ...prev,
                                category: e.target.value as Exclude<
                                  VideoCategoryId,
                                  'all' | 'for-you'
                                >,
                              }))
                            }
                            className="w-full min-h-[38px] px-3 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                          >
                            {NICHE_CATEGORIES.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 mb-1">
                            Author Name
                          </label>
                          <input
                            type="text"
                            value={blogDraft.authorName}
                            onChange={(e) =>
                              setBlogDraft((prev) => ({ ...prev, authorName: e.target.value }))
                            }
                            className="w-full min-h-[38px] px-3 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 mb-1">
                              Read Time (min)
                            </label>
                            <input
                              type="number"
                              min={1}
                              max={60}
                              value={blogDraft.readTimeMinutes}
                              onChange={(e) =>
                                setBlogDraft((prev) => ({
                                  ...prev,
                                  readTimeMinutes: Math.max(1, Number(e.target.value) || 5),
                                }))
                              }
                              className="w-full min-h-[38px] px-3 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-mono"
                            />
                          </div>
                          <div className="flex items-end pb-1.5">
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={blogDraft.pinned}
                                onChange={(e) =>
                                  setBlogDraft((prev) => ({ ...prev, pinned: e.target.checked }))
                                }
                                className="rounded border-zinc-300 text-[#E07E33]"
                              />
                              <span>Pin as Featured</span>
                            </label>
                          </div>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 mb-1">
                            Academic / Clinical Cover Image URL
                          </label>
                          <input
                            type="text"
                            value={blogDraft.coverImageUrl}
                            onChange={(e) =>
                              setBlogDraft((prev) => ({ ...prev, coverImageUrl: e.target.value }))
                            }
                            placeholder="/src/assets/images/..."
                            className="w-full min-h-[38px] px-3 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-mono"
                          />
                          <div className="flex flex-wrap gap-1.5 mt-1.5">
                            {ACADEMIC_COVER_PRESETS.map((preset) => (
                              <button
                                key={preset.url}
                                type="button"
                                onClick={() =>
                                  setBlogDraft((prev) => ({ ...prev, coverImageUrl: preset.url }))
                                }
                                className={`px-2 py-1 rounded-lg text-[10px] font-medium border transition-colors ${
                                  blogDraft.coverImageUrl === preset.url
                                    ? 'border-[#E07E33] bg-[#E07E33]/15 text-[#C8641B] dark:text-[#EE8B42]'
                                    : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 mb-1">
                            SEO Summary / Card Excerpt
                          </label>
                          <textarea
                            rows={2}
                            value={blogDraft.summary}
                            onChange={(e) =>
                              setBlogDraft((prev) => ({ ...prev, summary: e.target.value }))
                            }
                            placeholder="Brief 1-2 sentence overview for the Skincare Guides listing card and meta description..."
                            className="w-full p-2.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-zinc-600 dark:text-zinc-300 mb-1">
                            Article Body (Supports H2/H3 Headings, Bold, Lists &amp; Word/Docs Paste)
                          </label>
                          <RichDescriptionEditor
                            value={blogDraft.contentHtml}
                            onChange={(nextHtml) =>
                              setBlogDraft((prev) => ({ ...prev, contentHtml: nextHtml }))
                            }
                            minHeightClass="min-h-[200px]"
                            maxVisibleChars={100000}
                            maxLength={120000}
                            ariaLabel="Skincare guide article editor"
                          />
                        </div>
                      </div>

                      {/* Recommended Amazon Affiliate Products Builder */}
                      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/60 p-3.5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h5 className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                              Recommended Skincare Tools (Amazon Affiliate Cards)
                            </h5>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              Rendered in the sidebar Recommended Skincare Tools box with rel=&quot;nofollow noopener sponsored&quot;
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={handleAddAffiliateProductRow}
                            className="min-h-[32px] px-3 rounded-lg bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add Product</span>
                          </button>
                        </div>

                        {blogDraft.affiliateProducts.length === 0 ? (
                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 italic">
                            No affiliate tools linked yet. Click &ldquo;Add Product&rdquo; to attach Amazon product cards.
                          </p>
                        ) : (
                          <div className="space-y-3">
                            {blogDraft.affiliateProducts.map((prod, idx) => {
                              const updateProd = (patch: Partial<AffiliateProduct>) =>
                                setBlogDraft((prev) => ({
                                  ...prev,
                                  affiliateProducts: prev.affiliateProducts.map((item, i) =>
                                    i === idx ? { ...item, ...patch } : item
                                  ),
                                }));
                              return (
                                <div
                                  key={prod.id}
                                  className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/50 p-3 space-y-2"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-bold text-zinc-600 dark:text-zinc-300">
                                      Tool #{idx + 1}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setBlogDraft((prev) => ({
                                          ...prev,
                                          affiliateProducts: prev.affiliateProducts.filter(
                                            (_, i) => i !== idx
                                          ),
                                        }))
                                      }
                                      className="text-[11px] text-red-600 dark:text-red-400 hover:underline inline-flex items-center gap-1"
                                    >
                                      <Trash2 className="w-3 h-3" />
                                      <span>Remove</span>
                                    </button>
                                  </div>
                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                    <input
                                      type="text"
                                      value={prod.title}
                                      onChange={(e) => updateProd({ title: e.target.value })}
                                      placeholder="Product Title"
                                      className="sm:col-span-2 min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                                    />
                                    <input
                                      type="text"
                                      value={prod.priceHint || ''}
                                      onChange={(e) => updateProd({ priceHint: e.target.value })}
                                      placeholder="Price Hint ($18.99)"
                                      className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-mono"
                                    />
                                    <input
                                      type="url"
                                      value={prod.affiliateUrl}
                                      onChange={(e) => updateProd({ affiliateUrl: e.target.value })}
                                      placeholder="https://www.amazon.com/dp/...?tag=popaholicstv-20"
                                      className="sm:col-span-2 min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-mono"
                                    />
                                    <input
                                      type="text"
                                      value={prod.ctaLabel || ''}
                                      onChange={(e) => updateProd({ ctaLabel: e.target.value })}
                                      placeholder="CTA (Check Price on Amazon)"
                                      className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                                    />
                                    <input
                                      type="text"
                                      value={prod.imageUrl}
                                      onChange={(e) => updateProd({ imageUrl: e.target.value })}
                                      placeholder="Product image URL or /src/assets/images/..."
                                      className="sm:col-span-3 min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-mono"
                                    />
                                    <input
                                      type="text"
                                      value={prod.description}
                                      onChange={(e) => updateProd({ description: e.target.value })}
                                      placeholder="Short dermatological recommendation note..."
                                      className="sm:col-span-3 min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>

                      <div className="flex justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setEditingBlogId(null)}
                          className="min-h-[38px] px-4 rounded-xl text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          disabled={savingBlog}
                          className="min-h-[38px] px-5 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                        >
                          {savingBlog ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Save className="w-4 h-4" />
                          )}
                          <span>
                            {savingBlog
                              ? 'Saving...'
                              : editingBlogId === 'new'
                              ? 'Publish Guide'
                              : 'Save Guide Changes'}
                          </span>
                        </button>
                      </div>
                    </form>
                  )}

                  {/* Search & Filter Blogs */}
                  <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        value={blogSearchFilter}
                        onChange={(e) => setBlogSearchFilter(e.target.value)}
                        placeholder="Filter guides by title, slug, or author..."
                        className="w-full min-h-[38px] pl-9 pr-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs"
                      />
                    </div>
                    <select
                      value={blogCategoryFilter}
                      onChange={(e) => setBlogCategoryFilter(e.target.value)}
                      className="min-h-[38px] px-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs"
                    >
                      <option value="all">All Categories ({libBlogs.length})</option>
                      {NICHE_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {loadingBlogs ? (
                    <div className="py-10 flex justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-[#E07E33]" />
                    </div>
                  ) : filteredLibBlogs.length === 0 ? (
                    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-8 text-center text-xs text-zinc-500">
                      No skincare guides matched your filter.
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
                      {filteredLibBlogs.map((blog) => {
                        const words = plainTextFromRichHtml(blog.contentHtml)
                          .split(/\s+/)
                          .filter(Boolean).length;
                        return (
                          <div
                            key={blog.id}
                            className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/60 dark:bg-zinc-900/40 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="flex items-start gap-3 min-w-0">
                              <img
                                src={blog.coverImageUrl}
                                alt={blog.title}
                                className="w-16 h-11 rounded-lg object-cover shrink-0 bg-zinc-800"
                                referrerPolicy="no-referrer"
                              />
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="px-2 py-0.5 rounded-md bg-[#E07E33]/15 text-[#C8641B] dark:text-[#EE8B42] text-[10px] font-semibold">
                                    {blog.categoryLabel}
                                  </span>
                                  {blog.pinned && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                                      Pinned
                                    </span>
                                  )}
                                  <span className="text-[10px] font-mono text-zinc-500">
                                    {words} words · {blog.affiliateProducts?.length || 0} Amazon tools
                                  </span>
                                </div>
                                <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                                  {blog.title}
                                </p>
                                <p className="text-[11px] font-mono text-zinc-500 truncate">
                                  /guides/{blog.slug}/
                                </p>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleToggleBlogPinned(blog)}
                                className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 ${
                                  blog.pinned
                                    ? 'border-[#E07E33] bg-[#E07E33]/15 text-[#C8641B] dark:text-[#EE8B42]'
                                    : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                                }`}
                                title="Pin to top"
                              >
                                <Pin className="w-3 h-3" />
                                <span>{blog.pinned ? 'Pinned' : 'Pin'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditBlogEditor(blog)}
                                className="min-h-[32px] px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                <Pencil className="w-3 h-3" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteBlog(blog)}
                                className="min-h-[32px] min-w-[32px] rounded-lg text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center"
                                aria-label={`Delete ${blog.title}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 3: Ad Manager */}
              {activeTab === 'ad-manager' && (
                <div className="space-y-6">
                  {loadingAds || !adsDraft ? (
                    <div className="py-10 flex justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-[#E07E33]" />
                    </div>
                  ) : (
                    <>
                      {/* Static 300x250 Sidebar Slots */}
                      <section className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                              Static Sidebar Ad Boxes (300×250)
                            </h3>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400">
                              Calm, overflow-locked sticky placements on desktop left and right rails
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={savingAds}
                            onClick={() => void handleSaveAds()}
                            className="min-h-[38px] px-4 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 disabled:opacity-50"
                          >
                            {savingAds ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Save className="w-4 h-4" />
                            )}
                            <span>Save All Ad Changes</span>
                          </button>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                          {(['left1', 'right1', 'left2', 'right2'] as SidebarSlotId[]).map(
                            (slotId) => {
                              const slot = adsDraft.sidebar[slotId];
                              const updateSlot = (patch: Partial<typeof slot>) =>
                                setAdsDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        sidebar: {
                                          ...prev.sidebar,
                                          [slotId]: { ...prev.sidebar[slotId], ...patch },
                                        },
                                      }
                                    : prev
                                );

                              return (
                                <div
                                  key={slotId}
                                  className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 p-3.5 space-y-2.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                                      {slot.label}
                                    </span>
                                    <div className="flex items-center gap-2">
                                      <button
                                        type="button"
                                        onClick={() => updateSlot({ active: !slot.active })}
                                        className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold ${
                                          slot.active
                                            ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-400'
                                            : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500'
                                        }`}
                                      >
                                        {slot.active ? 'Active' : 'Paused'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleResetAdStats(slotId)}
                                        className="min-h-[28px] px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[11px] text-zinc-600 dark:text-zinc-300 inline-flex items-center gap-1 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                                        title="Reset Stats"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                        <span>Reset</span>
                                      </button>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-4 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                                    <span>Views: {slot.views.toLocaleString('en-US')}</span>
                                    <span>Clicks: {slot.clicks.toLocaleString('en-US')}</span>
                                    <span>CTR: {formatCtr(slot.views, slot.clicks)}</span>
                                  </div>

                                  <div className="flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => updateSlot({ mode: 'media' })}
                                      className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-medium border ${
                                        slot.mode === 'media'
                                          ? 'border-[#E07E33] text-[#C8641B] dark:text-[#EE8B42] bg-[#E07E33]/10'
                                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-500'
                                      }`}
                                    >
                                      Image / Video URL
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => updateSlot({ mode: 'html' })}
                                      className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-medium border ${
                                        slot.mode === 'html'
                                          ? 'border-[#E07E33] text-[#C8641B] dark:text-[#EE8B42] bg-[#E07E33]/10'
                                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-500'
                                      }`}
                                    >
                                      HTML / JS Code
                                    </button>
                                  </div>

                                  {slot.mode === 'html' ? (
                                    <textarea
                                      rows={3}
                                      value={slot.htmlCode}
                                      onChange={(e) => updateSlot({ htmlCode: e.target.value })}
                                      placeholder="Paste sandboxed 300×250 HTML / JS ad tag..."
                                      className="w-full p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-mono"
                                    />
                                  ) : (
                                    <div className="space-y-2">
                                      <div className="flex gap-2">
                                        <input
                                          type="url"
                                          value={slot.mediaUrl}
                                          onChange={(e) => updateSlot({ mediaUrl: e.target.value })}
                                          placeholder="Image or MP4 URL (300×250)"
                                          className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                                        />
                                        <select
                                          value={slot.mediaType}
                                          onChange={(e) =>
                                            updateSlot({
                                              mediaType: e.target.value as 'image' | 'video',
                                            })
                                          }
                                          className="min-h-[34px] px-2 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                                        >
                                          <option value="image">Image</option>
                                          <option value="video">Video</option>
                                        </select>
                                      </div>
                                      <input
                                        type="url"
                                        value={slot.targetUrl}
                                        onChange={(e) => updateSlot({ targetUrl: e.target.value })}
                                        placeholder="Target destination URL (https://...)"
                                        className="w-full min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                                      />
                                    </div>
                                  )}
                                </div>
                              );
                            }
                          )}
                        </div>
                      </section>

                      {/* Unlimited Dynamic In-Feed Video/Banner Ads */}
                      <section className="pt-4 border-t border-zinc-200 dark:border-zinc-800 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div>
                            <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                              Unlimited Continuous Looping In-Feed Ads ({adsDraft.inFeedAds.length})
                            </h3>
                            <p className="text-xs text-zinc-500 dark:text-zinc-400">
                              Cycles sequentially through all active ads as visitors scroll the feed
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-600 dark:text-zinc-300">
                              <span>Show every</span>
                              <input
                                type="number"
                                min={1}
                                max={30}
                                value={adsDraft.inFeedInterval}
                                onChange={(e) =>
                                  setAdsDraft((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          inFeedInterval: Math.min(
                                            30,
                                            Math.max(1, Number(e.target.value) || 4)
                                          ),
                                        }
                                      : prev
                                  )
                                }
                                className="w-14 min-h-[34px] px-2 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs font-mono text-center"
                              />
                              <span>videos</span>
                            </label>

                            <button
                              type="button"
                              onClick={() => setShowBulkAdsBox((v) => !v)}
                              className="min-h-[36px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                            >
                              Bulk Import Ads (JSON/CSV)
                            </button>

                            <button
                              type="button"
                              onClick={handleAddNewInFeedAd}
                              className="min-h-[36px] px-3.5 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>+ Add New Ad</span>
                            </button>
                          </div>
                        </div>

                        {showBulkAdsBox && (
                          <div className="rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900/70 p-3.5 space-y-2.5">
                            <p className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                              Paste JSON array or CSV rows (<span className="font-mono">headline,mediaUrl,targetUrl,mediaType,ctaLabel</span>)
                            </p>
                            <textarea
                              rows={4}
                              value={bulkAdsText}
                              onChange={(e) => setBulkAdsText(e.target.value)}
                              placeholder={'[{"headline":"Pore Extraction Kit","mediaUrl":"https://.../video.mp4","mediaType":"video","targetUrl":"https://amazon.com/...","ctaLabel":"Shop Now"}]'}
                              className="w-full p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-mono"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setShowBulkAdsBox(false)}
                                className="min-h-[34px] px-3 rounded-lg text-xs text-zinc-500"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={importingBulkAds}
                                onClick={() => void handleBulkImportAds()}
                                className="min-h-[34px] px-4 rounded-lg bg-[#E07E33] text-white text-xs font-semibold"
                              >
                                {importingBulkAds ? 'Importing...' : 'Import Ads'}
                              </button>
                            </div>
                          </div>
                        )}

                        {adsDraft.inFeedAds.length === 0 ? (
                          <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 p-6 text-center space-y-2">
                            <p className="text-xs text-zinc-500 dark:text-zinc-400">
                              No in-feed ads added yet. Click &ldquo;+ Add New Ad&rdquo; or &ldquo;Bulk Import Ads&rdquo; to start looping native video/banner ads every {adsDraft.inFeedInterval} videos.
                            </p>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            {adsDraft.inFeedAds.map((ad, idx) => {
                              const updateAd = (patch: Partial<InFeedAdItem>) =>
                                setAdsDraft((prev) =>
                                  prev
                                    ? {
                                        ...prev,
                                        inFeedAds: prev.inFeedAds.map((item, i) =>
                                          i === idx ? { ...item, ...patch } : item
                                        ),
                                      }
                                    : prev
                                );

                              return (
                                <div
                                  key={ad.id}
                                  className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 p-3.5 space-y-2.5"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono text-xs font-bold text-zinc-400">
                                        #{idx + 1}
                                      </span>
                                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                                        {ad.headline || 'Untitled Ad'}
                                      </span>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <button
                                        type="button"
                                        disabled={idx === 0}
                                        onClick={() => handleMoveInFeedAd(idx, -1)}
                                        className="min-h-[28px] min-w-[28px] rounded-lg border border-zinc-200 dark:border-zinc-700 flex items-center justify-center disabled:opacity-30"
                                        title="Move Up"
                                      >
                                        <ArrowUp className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        disabled={idx === adsDraft.inFeedAds.length - 1}
                                        onClick={() => handleMoveInFeedAd(idx, 1)}
                                        className="min-h-[28px] min-w-[28px] rounded-lg border border-zinc-200 dark:border-zinc-700 flex items-center justify-center disabled:opacity-30"
                                        title="Move Down"
                                      >
                                        <ArrowDown className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => updateAd({ active: !ad.active })}
                                        className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold ${
                                          ad.active
                                            ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-400'
                                            : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-500'
                                        }`}
                                      >
                                        {ad.active ? 'Active' : 'Paused'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleResetAdStats(ad.id)}
                                        className="min-h-[28px] px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[11px] inline-flex items-center gap-1"
                                        title="Reset Stats"
                                      >
                                        <RotateCcw className="w-3 h-3" />
                                        <span>Reset</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => void handleDeleteInFeedAd(ad.id)}
                                        className="min-h-[28px] min-w-[28px] rounded-lg text-zinc-400 hover:text-red-600 flex items-center justify-center"
                                        title="Delete Ad"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </button>
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-4 text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                                    <span>Views: {ad.views.toLocaleString('en-US')}</span>
                                    <span>Clicks: {ad.clicks.toLocaleString('en-US')}</span>
                                    <span>CTR: {formatCtr(ad.views, ad.clicks)}</span>
                                  </div>

                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                    <input
                                      type="text"
                                      value={ad.headline}
                                      onChange={(e) => updateAd({ headline: e.target.value })}
                                      placeholder="Headline"
                                      className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                                    />
                                    <input
                                      type="url"
                                      value={ad.targetUrl}
                                      onChange={(e) => updateAd({ targetUrl: e.target.value })}
                                      placeholder="Target Link (https://...)"
                                      className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                                    />
                                    <input
                                      type="text"
                                      value={ad.ctaLabel}
                                      onChange={(e) => updateAd({ ctaLabel: e.target.value })}
                                      placeholder="CTA (Learn More / Shop Now)"
                                      className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                                    />
                                  </div>

                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => updateAd({ mode: 'media' })}
                                      className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-medium border ${
                                        ad.mode === 'media'
                                          ? 'border-[#E07E33] text-[#C8641B] dark:text-[#EE8B42] bg-[#E07E33]/10'
                                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-500'
                                      }`}
                                    >
                                      Video / Image URL
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => updateAd({ mode: 'html' })}
                                      className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-medium border ${
                                        ad.mode === 'html'
                                          ? 'border-[#E07E33] text-[#C8641B] dark:text-[#EE8B42] bg-[#E07E33]/10'
                                          : 'border-zinc-200 dark:border-zinc-700 text-zinc-500'
                                      }`}
                                    >
                                      HTML / JS Code
                                    </button>
                                  </div>

                                  {ad.mode === 'html' ? (
                                    <textarea
                                      rows={3}
                                      value={ad.htmlCode}
                                      onChange={(e) => updateAd({ htmlCode: e.target.value })}
                                      placeholder="Paste sandboxed HTML/JS ad code..."
                                      className="w-full p-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-mono"
                                    />
                                  ) : (
                                    <div className="flex gap-2">
                                      <input
                                        type="url"
                                        value={ad.mediaUrl}
                                        onChange={(e) => updateAd({ mediaUrl: e.target.value })}
                                        placeholder="MP4 video URL (muted autoplay loop) or Image banner URL"
                                        className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                                      />
                                      <select
                                        value={ad.mediaType}
                                        onChange={(e) =>
                                          updateAd({
                                            mediaType: e.target.value as 'video' | 'image',
                                          })
                                        }
                                        className="min-h-[34px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
                                      >
                                        <option value="video">Looping Video</option>
                                        <option value="image">Image Banner</option>
                                      </select>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </section>
                    </>
                  )}
                </div>
              )}

              {/* Tab: Ziyaretçi İstatistikleri */}
              {activeTab === 'analytics' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50 flex items-center gap-2">
                        <BarChart3 className="w-4 h-4 text-[#E07E33]" />
                        <span>Ziyaretçi Takip ve İstatistik Sistemi</span>
                      </h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Yerel <span className="font-mono">data/analytics.json</span> &amp; GeoIP-Lite verileri (harici servis veya Firebase kullanılmaz)
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={loadingAnalytics}
                      onClick={() => void loadAnalyticsStats()}
                      className="min-h-[36px] px-3.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
                    >
                      {loadingAnalytics ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RotateCcw className="w-3.5 h-3.5" />
                      )}
                      <span>Yenile</span>
                    </button>
                  </div>

                  {loadingAnalytics && !analyticsStats ? (
                    <div className="py-12 flex justify-center">
                      <Loader2 className="w-6 h-6 animate-spin text-[#E07E33]" />
                    </div>
                  ) : !analyticsStats ? (
                    <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 p-8 text-center text-xs text-zinc-500 dark:text-zinc-400">
                      Henüz ziyaretçi verisi bulunamadı.
                    </div>
                  ) : (
                    <div className="space-y-5">
                      {/* VPS Collected Engagement Totals: Views · Like · Save · Comments · Share */}
                      {analyticsStats.engagementTotals && (
                        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 p-4 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-200">
                              VPS Etkileşim Verileri (Kalıcı Kayıt)
                            </h4>
                            <span className="text-[11px] font-mono text-zinc-400">
                              data/video-views.json · video-engagement.json · comments.json
                            </span>
                          </div>
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                            <div className="rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-3 py-2">
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Toplam İzlenme</p>
                              <p className="text-base font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                                {analyticsStats.engagementTotals.totalViews.toLocaleString('tr-TR')}
                              </p>
                            </div>
                            <div className="rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-3 py-2">
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Beğeni (Like)</p>
                              <p className="text-base font-bold font-mono tabular-nums text-[#C8641B] dark:text-[#EE8B42]">
                                {analyticsStats.engagementTotals.totalLikes.toLocaleString('tr-TR')}
                              </p>
                            </div>
                            <div className="rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-3 py-2">
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Kaydetme (Save)</p>
                              <p className="text-base font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                                {analyticsStats.engagementTotals.totalSaves.toLocaleString('tr-TR')}
                              </p>
                            </div>
                            <div className="rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-3 py-2">
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Yorum (Comments)</p>
                              <p className="text-base font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                                {analyticsStats.engagementTotals.totalComments.toLocaleString('tr-TR')}
                              </p>
                            </div>
                            <div className="rounded-lg bg-zinc-50 dark:bg-zinc-900/70 border border-zinc-200/70 dark:border-zinc-800 px-3 py-2 col-span-2 sm:col-span-1">
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Paylaşım (Share)</p>
                              <p className="text-base font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                                {analyticsStats.engagementTotals.totalShares.toLocaleString('tr-TR')}
                              </p>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* 1-3 + 6b: Primary KPI Summary Cards */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/60 p-4">
                          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                            <span>Toplam Tekil Ziyaretçi</span>
                            <Users className="w-4 h-4 text-[#E07E33]" />
                          </div>
                          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                            {analyticsStats.totalUniqueVisitors.toLocaleString('tr-TR')}
                          </p>
                          <p className="mt-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                            Bugün ({analyticsStats.todayDate}):{' '}
                            <span className="font-mono font-bold">
                              {analyticsStats.dailyUniqueVisitors.toLocaleString('tr-TR')}
                            </span>{' '}
                            tekil
                          </p>
                        </div>

                        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/60 p-4">
                          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                            <span>Ortalama Sitede Kalma</span>
                            <Clock className="w-4 h-4 text-[#E07E33]" />
                          </div>
                          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                            {analyticsStats.avgDurationFormatted}
                          </p>
                          <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                            <span className="font-mono">sendBeacon</span> oturum süresi ortalaması
                          </p>
                        </div>

                        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/60 p-4">
                          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                            <span>Ziyaretçi Başına Ort. Video</span>
                            <PlayCircle className="w-4 h-4 text-[#E07E33]" />
                          </div>
                          <p className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                            {analyticsStats.avgVideosPerVisitor.toFixed(2)}
                          </p>
                          <p className="mt-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                            Toplam{' '}
                            <span className="font-mono font-semibold text-zinc-700 dark:text-zinc-200">
                              {analyticsStats.totalVideosWatched.toLocaleString('tr-TR')}
                            </span>{' '}
                            video izleme
                          </p>
                        </div>

                        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/60 p-4">
                          <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
                            <span>Mobil / Masaüstü Oranı</span>
                            <div className="flex items-center gap-1 text-[#E07E33]">
                              <Smartphone className="w-3.5 h-3.5" />
                              <Monitor className="w-3.5 h-3.5" />
                            </div>
                          </div>
                          <div className="mt-1.5 flex items-baseline gap-2">
                            <span className="text-lg font-bold font-mono text-zinc-900 dark:text-zinc-50">
                              %{analyticsStats.deviceBreakdown.mobilePercent}
                            </span>
                            <span className="text-xs text-zinc-400">/</span>
                            <span className="text-lg font-bold font-mono text-zinc-900 dark:text-zinc-50">
                              %{analyticsStats.deviceBreakdown.desktopPercent}
                            </span>
                          </div>
                          <svg
                            viewBox="0 0 100 6"
                            preserveAspectRatio="none"
                            className="mt-2 h-2 w-full rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden"
                            aria-hidden="true"
                          >
                            <rect
                              x="0"
                              y="0"
                              width={Math.min(100, Math.max(0, analyticsStats.deviceBreakdown.mobilePercent))}
                              height="6"
                              className="fill-[#E07E33]"
                            />
                            <rect
                              x={Math.min(100, Math.max(0, analyticsStats.deviceBreakdown.mobilePercent))}
                              y="0"
                              width={Math.min(100, Math.max(0, analyticsStats.deviceBreakdown.desktopPercent))}
                              height="6"
                              className="fill-sky-500"
                            />
                          </svg>
                          <div className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                            <span>Mobil ({analyticsStats.deviceBreakdown.mobile})</span>
                            <span>Masaüstü ({analyticsStats.deviceBreakdown.desktop})</span>
                          </div>
                        </div>
                      </div>

                      {/* 7-Day Daily Unique Visitors Trend */}
                      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 p-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-600 dark:text-zinc-300">
                            Son 7 Günlük Tekil Ziyaretçi Trendi
                          </h4>
                          <span className="text-[11px] font-mono text-zinc-400">
                            Güncelleme: {new Date(analyticsStats.generatedAt).toLocaleTimeString('tr-TR')}
                          </span>
                        </div>
                        <div className="grid grid-cols-7 gap-2 items-end pt-1">
                          {(() => {
                            const maxVisitors = Math.max(
                              1,
                              ...analyticsStats.dailyTrend.map((d) => d.visitors)
                            );
                            return analyticsStats.dailyTrend.map((day) => {
                              const barHeight = Math.max(
                                4,
                                Math.round((day.visitors / maxVisitors) * 48)
                              );
                              return (
                                <div
                                  key={day.date}
                                  className="flex flex-col items-center justify-end gap-1"
                                  title={`${day.date}: ${day.visitors} tekil ziyaretçi · ${day.videosWatched} izleme`}
                                >
                                  <span className="text-[10px] font-mono font-semibold text-zinc-700 dark:text-zinc-200">
                                    {day.visitors}
                                  </span>
                                  <svg
                                    viewBox="0 0 28 52"
                                    className="w-7 h-12"
                                    aria-hidden="true"
                                  >
                                    <rect
                                      x="2"
                                      y={52 - barHeight}
                                      width="24"
                                      height={barHeight}
                                      rx="4"
                                      className="fill-[#E07E33]"
                                    />
                                  </svg>
                                  <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
                                    {day.date.slice(5)}
                                  </span>
                                </div>
                              );
                            });
                          })()}
                        </div>
                      </div>

                      {/* 4 & 5: Countries, Cities, and Traffic Sources */}
                      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                        {/* Top Countries */}
                        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 p-4 space-y-3">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5">
                            <Globe className="w-3.5 h-3.5 text-[#E07E33]" />
                            <span>En Çok Ziyaretçi Gelen Ülkeler</span>
                          </h4>
                          {analyticsStats.topCountries.length === 0 ? (
                            <p className="text-xs text-zinc-500">Henüz ülke verisi yok.</p>
                          ) : (
                            <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
                              {analyticsStats.topCountries.map((country, idx) => (
                                <div key={`${country.code}-${country.name}`} className="space-y-1">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-medium text-zinc-800 dark:text-zinc-100 truncate">
                                      <span className="font-mono text-zinc-400 mr-1.5">{idx + 1}.</span>
                                      {country.name}
                                    </span>
                                    <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-300 shrink-0 ml-2">
                                      {country.count} (%{country.percentage})
                                    </span>
                                  </div>
                                  <svg
                                    viewBox="0 0 100 4"
                                    preserveAspectRatio="none"
                                    className="h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden"
                                    aria-hidden="true"
                                  >
                                    <rect
                                      x="0"
                                      y="0"
                                      width={Math.min(100, Math.max(0, country.percentage))}
                                      height="4"
                                      className="fill-[#E07E33]"
                                    />
                                  </svg>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Top Cities */}
                        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 p-4 space-y-3">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-[#E07E33]" />
                            <span>En Çok Ziyaretçi Gelen Şehirler</span>
                          </h4>
                          {analyticsStats.topCities.length === 0 ? (
                            <p className="text-xs text-zinc-500">Henüz şehir verisi yok.</p>
                          ) : (
                            <div className="space-y-2.5 max-h-[260px] overflow-y-auto pr-1">
                              {analyticsStats.topCities.map((city, idx) => (
                                <div key={`${city.name}-${city.country}`} className="space-y-1">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-medium text-zinc-800 dark:text-zinc-100 truncate">
                                      <span className="font-mono text-zinc-400 mr-1.5">{idx + 1}.</span>
                                      {city.name}
                                      <span className="text-[11px] text-zinc-400 ml-1">
                                        ({city.country})
                                      </span>
                                    </span>
                                    <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-300 shrink-0 ml-2">
                                      {city.count} (%{city.percentage})
                                    </span>
                                  </div>
                                  <svg
                                    viewBox="0 0 100 4"
                                    preserveAspectRatio="none"
                                    className="h-1.5 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden"
                                    aria-hidden="true"
                                  >
                                    <rect
                                      x="0"
                                      y="0"
                                      width={Math.min(100, Math.max(0, city.percentage))}
                                      height="4"
                                      className="fill-amber-500"
                                    />
                                  </svg>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Traffic Sources */}
                        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 p-4 space-y-3">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5">
                            <Share2 className="w-3.5 h-3.5 text-[#E07E33]" />
                            <span>Trafik Kaynakları Dağılımı</span>
                          </h4>
                          <div className="space-y-3">
                            {analyticsStats.trafficSources.map((src) => {
                              const labelMap: Record<string, string> = {
                                'Google Search': 'Google Arama',
                                'Social Media': 'Sosyal Medya',
                                Direct: 'Doğrudan Giriş',
                                'Other Referral': 'Diğer Yönlendirmeler',
                              };
                              const fillMap: Record<string, string> = {
                                'Google Search': 'fill-emerald-500',
                                'Social Media': 'fill-sky-500',
                                Direct: 'fill-[#E07E33]',
                                'Other Referral': 'fill-violet-500',
                              };
                              return (
                                <div key={src.source} className="space-y-1">
                                  <div className="flex items-center justify-between text-xs">
                                    <span className="font-medium text-zinc-800 dark:text-zinc-100">
                                      {labelMap[src.source] || src.source}
                                    </span>
                                    <span className="font-mono text-[11px] text-zinc-600 dark:text-zinc-300">
                                      {src.count} (%{src.percentage})
                                    </span>
                                  </div>
                                  <svg
                                    viewBox="0 0 100 5"
                                    preserveAspectRatio="none"
                                    className="h-2 w-full rounded-full bg-zinc-100 dark:bg-zinc-800 overflow-hidden"
                                    aria-hidden="true"
                                  >
                                    <rect
                                      x="0"
                                      y="0"
                                      width={Math.min(100, Math.max(0, src.percentage))}
                                      height="5"
                                      className={fillMap[src.source] || 'fill-zinc-500'}
                                    />
                                  </svg>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      {/* 6: Top 10 Most Watched Videos */}
                      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 overflow-hidden">
                        <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5">
                            <Film className="w-3.5 h-3.5 text-[#E07E33]" />
                            <span>En Çok İzlenen İlk 10 Video</span>
                          </h4>
                          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Oturum bazlı canlı izlenme sıralaması
                          </span>
                        </div>

                        {analyticsStats.topVideos.length === 0 ? (
                          <div className="p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                            Henüz video izlenme istatistiği kaydedilmedi.
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-zinc-50 dark:bg-zinc-900/70 text-[11px] uppercase text-zinc-500 dark:text-zinc-400">
                                <tr>
                                  <th className="py-2.5 px-4 font-semibold w-12">#</th>
                                  <th className="py-2.5 px-3 font-semibold">Video Başlığı</th>
                                  <th className="py-2.5 px-3 font-semibold">Kategori</th>
                                  <th className="py-2.5 px-3 font-semibold text-right">İzlenme</th>
                                  <th className="py-2.5 px-4 font-semibold text-right">Son İzlenme</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
                                {analyticsStats.topVideos.map((vid, idx) => (
                                  <tr
                                    key={vid.videoId}
                                    className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40 transition-colors"
                                  >
                                    <td className="py-2.5 px-4 font-mono font-bold text-zinc-400">
                                      {idx + 1}
                                    </td>
                                    <td className="py-2.5 px-3 font-medium text-zinc-900 dark:text-zinc-100 max-w-[340px]">
                                      <div className="flex items-center gap-2">
                                        <span className="line-clamp-1">{vid.title}</span>
                                        {vid.slug && onNavigateSlug && (
                                          <button
                                            type="button"
                                            onClick={() => {
                                              onNavigateSlug(vid.slug);
                                              onClose();
                                            }}
                                            className="shrink-0 text-[#E07E33] hover:opacity-80"
                                            title={`/${vid.slug}/ sayfasını aç`}
                                          >
                                            <ExternalLink className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                      </div>
                                    </td>
                                    <td className="py-2.5 px-3">
                                      <span className="inline-flex items-center rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                                        {vid.categoryLabel}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono font-bold text-[#C8641B] dark:text-[#EE8B42]">
                                      {vid.plays.toLocaleString('tr-TR')}
                                    </td>
                                    <td className="py-2.5 px-4 text-right font-mono text-[11px] text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                                      {new Date(vid.lastWatchedAt).toLocaleDateString('tr-TR')}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>

                      {/* Recent Individual Visitor Sessions */}
                      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950/40 overflow-hidden">
                        <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                          <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-200 flex items-center gap-1.5">
                            <Users className="w-3.5 h-3.5 text-[#E07E33]" />
                            <span>Son Ziyaretçiler (Canlı Oturumlar)</span>
                          </h4>
                          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Son 20 tekil ziyaretçi oturumu
                          </span>
                        </div>

                        {!analyticsStats.recentSessions || analyticsStats.recentSessions.length === 0 ? (
                          <div className="p-6 text-center text-xs text-zinc-500 dark:text-zinc-400">
                            Henüz aktif veya kaydedilmiş ziyaretçi oturumu yok.
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-zinc-50 dark:bg-zinc-900/70 text-[11px] uppercase text-zinc-500 dark:text-zinc-400">
                                <tr>
                                  <th className="py-2.5 px-4 font-semibold">Ülke / Şehir</th>
                                  <th className="py-2.5 px-3 font-semibold">Kaynak</th>
                                  <th className="py-2.5 px-3 font-semibold">Cihaz</th>
                                  <th className="py-2.5 px-3 font-semibold text-right">Video</th>
                                  <th className="py-2.5 px-3 font-semibold text-right">Süre</th>
                                  <th className="py-2.5 px-4 font-semibold text-right">Giriş Zamanı</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800/70">
                                {analyticsStats.recentSessions.map((sess) => (
                                  <tr
                                    key={sess.sessionId}
                                    className="hover:bg-zinc-50/70 dark:hover:bg-zinc-900/40 transition-colors"
                                  >
                                    <td className="py-2.5 px-4 font-medium text-zinc-900 dark:text-zinc-100">
                                      {sess.country}
                                      <span className="text-zinc-400 ml-1">· {sess.city}</span>
                                    </td>
                                    <td className="py-2.5 px-3 text-zinc-600 dark:text-zinc-300">
                                      {sess.source === 'Google Search'
                                        ? 'Google Arama'
                                        : sess.source === 'Social Media'
                                          ? 'Sosyal Medya'
                                          : sess.source === 'Direct'
                                            ? 'Doğrudan Giriş'
                                            : 'Diğer'}
                                    </td>
                                    <td className="py-2.5 px-3">
                                      <span className="inline-flex items-center gap-1 rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                                        {sess.deviceType === 'Mobile' ? 'Mobil' : 'Masaüstü'}
                                      </span>
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono font-bold text-[#C8641B] dark:text-[#EE8B42]">
                                      {sess.videosWatched}
                                    </td>
                                    <td className="py-2.5 px-3 text-right font-mono text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                                      {sess.durationFormatted}
                                    </td>
                                    <td className="py-2.5 px-4 text-right font-mono text-[11px] text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                                      {new Date(sess.startedAt).toLocaleString('tr-TR')}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Tab 4: WordPress Import */}
              {activeTab === 'wordpress' && (
                <form onSubmit={handleRunWordPressImport} className="space-y-4">
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                          Import WordPress Videos (Preserves Original URL Slugs)
                        </h3>
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                          Upload a WordPress XML (WXR) export or REST JSON export. Every imported post preserves its exact <span className="font-mono">/{'{slug}'}/</span> permalink.
                        </p>
                      </div>
                      <select
                        value={wpFormat}
                        onChange={(e) => setWpFormat(e.target.value as 'json' | 'xml')}
                        className="min-h-[36px] px-3 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-medium"
                      >
                        <option value="xml">WordPress XML (WXR)</option>
                        <option value="json">WordPress JSON</option>
                      </select>
                    </div>

                    <label className="flex items-center justify-center gap-2 rounded-xl border-2 border-dashed border-zinc-300 dark:border-zinc-700 p-5 cursor-pointer hover:border-[#E07E33] transition-colors">
                      <Upload className="w-5 h-5 text-[#E07E33]" />
                      <span className="text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                        {wpFileName ? `Selected: ${wpFileName}` : 'Choose WordPress .xml or .json export file'}
                      </span>
                      <input
                        type="file"
                        accept=".xml,.json,application/xml,application/json,text/xml"
                        onChange={handleWpFileUpload}
                        className="hidden"
                      />
                    </label>

                    <textarea
                      rows={5}
                      value={wpContent}
                      onChange={(e) => setWpContent(e.target.value)}
                      placeholder="Or paste WordPress XML (<rss>...</rss>) or JSON array ([{ title, slug, youtubeUrl, description }]) directly here..."
                      className="w-full p-3 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs font-mono"
                    />

                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={importingWp || !wpContent.trim()}
                        className="min-h-[42px] px-5 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40"
                      >
                        {importingWp ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Upload className="w-4 h-4" />
                        )}
                        <span>Import WordPress Posts</span>
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Tab 5: Inbox Messages */}
              {activeTab === 'messages' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-bold text-zinc-900 dark:text-zinc-50">
                        Contact Us Inbox ({inboxMessages.length})
                      </h3>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        Messages submitted through the Contact Us form ({unreadCount} unread)
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        value={messagesFilter}
                        onChange={(e) => setMessagesFilter(e.target.value as 'all' | 'unread')}
                        className="min-h-[36px] px-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-xs font-medium"
                      >
                        <option value="all">All Messages ({inboxMessages.length})</option>
                        <option value="unread">Unread ({unreadCount})</option>
                      </select>

                      <button
                        type="button"
                        disabled={loadingMessages}
                        onClick={() => void loadMessages()}
                        className="min-h-[36px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                      >
                        {loadingMessages ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                        <span>Refresh</span>
                      </button>
                    </div>
                  </div>

                  {loadingMessages ? (
                    <div className="py-10 flex justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-[#E07E33]" />
                    </div>
                  ) : filteredInboxMessages.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 p-8 text-center space-y-2">
                      <Mail className="w-7 h-7 text-zinc-400 mx-auto" />
                      <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                        {messagesFilter === 'unread'
                          ? 'No unread messages right now.'
                          : 'No messages received yet. Any visitor submission from Contact Us will appear here.'}
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-[430px] overflow-y-auto pr-1">
                      {filteredInboxMessages.map((msg) => (
                        <div
                          key={msg.id}
                          className={`rounded-xl border p-4 space-y-2 transition-colors ${
                            msg.read
                              ? 'border-zinc-200 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/30'
                              : 'border-[#E07E33]/50 bg-[#E07E33]/5 dark:bg-[#E07E33]/10'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="space-y-0.5 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                {!msg.read && (
                                  <span className="inline-flex items-center rounded-md bg-[#E07E33] px-1.5 py-0.5 text-[10px] font-bold text-white">
                                    New
                                  </span>
                                )}
                                <span className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-50">
                                  {msg.name}
                                </span>
                                <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 rounded-md bg-zinc-200/70 dark:bg-zinc-800 px-2 py-0.5">
                                  {msg.topic}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                                <a
                                  href={`mailto:${msg.email}?subject=${encodeURIComponent(`Re: ${msg.topic}`)}`}
                                  className="font-mono text-[#C8641B] dark:text-[#EE8B42] hover:underline"
                                >
                                  {msg.email}
                                </a>
                                <span>·</span>
                                <span className="font-mono">
                                  {new Date(msg.createdAt).toLocaleString()}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleToggleMessageRead(msg)}
                                className="min-h-[30px] px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-[11px] font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                              >
                                {msg.read ? 'Mark Unread' : 'Mark Read'}
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteMessage(msg.id)}
                                className="min-h-[30px] min-w-[30px] rounded-lg text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center"
                                aria-label="Delete message"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>

                          <p className="text-xs leading-relaxed text-zinc-700 dark:text-zinc-200 whitespace-pre-wrap pt-1 border-t border-zinc-200/70 dark:border-zinc-800/70">
                            {msg.message}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Tab 6: Site & SEO Settings */}
              {activeTab === 'settings' && (
                <div className="space-y-5">
                  {loadingSettings ? (
                    <div className="py-8 flex justify-center">
                      <Loader2 className="w-5 h-5 animate-spin text-[#E07E33]" />
                    </div>
                  ) : (
                    <>
                      <form onSubmit={handleSaveSiteSettings} className="space-y-3.5">
                        <div>
                          <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                            Site Title
                          </label>
                          <input
                            type="text"
                            value={settingsDraft.siteTitle}
                            onChange={(e) =>
                              setSettingsDraft((prev) => ({ ...prev, siteTitle: e.target.value }))
                            }
                            className="w-full min-h-[40px] px-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                            Global Meta Description
                          </label>
                          <textarea
                            rows={2}
                            value={settingsDraft.metaDescription}
                            onChange={(e) =>
                              setSettingsDraft((prev) => ({
                                ...prev,
                                metaDescription: e.target.value,
                              }))
                            }
                            className="w-full p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                            Footer Copyright Text
                          </label>
                          <input
                            type="text"
                            value={settingsDraft.copyrightText}
                            onChange={(e) =>
                              setSettingsDraft((prev) => ({
                                ...prev,
                                copyrightText: e.target.value,
                              }))
                            }
                            className="w-full min-h-[40px] px-3.5 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-semibold text-zinc-700 dark:text-zinc-300 mb-1">
                            Footer Amazon Affiliate / Editorial Disclosure
                          </label>
                          <textarea
                            rows={2}
                            value={settingsDraft.footerDisclosure}
                            onChange={(e) =>
                              setSettingsDraft((prev) => ({
                                ...prev,
                                footerDisclosure: e.target.value,
                              }))
                            }
                            className="w-full p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm"
                          />
                        </div>

                        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-900/40 p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label
                              htmlFor="studio-youtube-api-key"
                              className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-900 dark:text-zinc-100"
                            >
                              <KeyRound className="w-3.5 h-3.5 text-[#E07E33]" />
                              <span>YouTube Data API v3 Key</span>
                            </label>

                            {settingsDraft.youtubeApiKeySource === 'env' ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 text-[11px] font-semibold">
                                <CheckCircle2 className="w-3 h-3" />
                                Active via YOUTUBE_API_KEY env ({settingsDraft.youtubeApiKeyMasked})
                              </span>
                            ) : settingsDraft.youtubeApiKeySource === 'studio' ? (
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 px-2 py-0.5 text-[11px] font-semibold">
                                <CheckCircle2 className="w-3 h-3" />
                                Saved in Studio ({settingsDraft.youtubeApiKeyMasked})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-400 px-2 py-0.5 text-[11px] font-semibold">
                                Not Configured · Fallback Mode
                              </span>
                            )}
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              id="studio-youtube-api-key"
                              type="password"
                              autoComplete="off"
                              value={youtubeApiKeyInput}
                              onChange={(e) => setYoutubeApiKeyInput(e.target.value)}
                              placeholder={
                                settingsDraft.youtubeApiKeyMasked
                                  ? `Configured (${settingsDraft.youtubeApiKeyMasked}) — enter new key to replace`
                                  : 'Paste YouTube Data API v3 Key (AIza...)'
                              }
                              className="flex-1 min-h-[40px] px-3.5 rounded-xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-sm font-mono"
                            />
                            {settingsDraft.youtubeApiKeySource === 'studio' && (
                              <button
                                type="button"
                                disabled={clearingApiKey}
                                onClick={() => void handleClearYoutubeApiKey()}
                                className="min-h-[40px] px-3.5 rounded-xl border border-red-200 dark:border-red-900/50 text-red-600 dark:text-red-400 text-xs font-semibold hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50"
                              >
                                {clearingApiKey ? 'Clearing...' : 'Clear Key'}
                              </button>
                            )}
                          </div>

                          <p className="text-[11px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
                            Used server-side for official <span className="font-mono">channels.list</span>,{' '}
                            <span className="font-mono">playlistItems.list</span> (50/page full channel archives), and global YouTube search sorting/pagination. Never exposed publicly.
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <div className="flex items-center gap-2">
                            <a
                              href="/sitemap.xml"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-h-[38px] px-3.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                            >
                              <Globe className="w-3.5 h-3.5 text-[#E07E33]" />
                              <span>View /sitemap.xml</span>
                              <ExternalLink className="w-3 h-3" />
                            </a>
                            <a
                              href="/sitemap.xml"
                              download="sitemap.xml"
                              className="min-h-[38px] px-3.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download XML</span>
                            </a>
                          </div>

                          <button
                            type="submit"
                            disabled={savingSettings}
                            className="min-h-[40px] px-5 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                          >
                            <Save className="w-4 h-4" />
                            <span>{savingSettings ? 'Saving...' : 'Save SEO Settings'}</span>
                          </button>
                        </div>
                      </form>

                      <div className="pt-4 border-t border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                        <span>
                          Authenticated via Google Sign-In
                          {(signedInEmail || authStatus?.email)
                            ? ` (${signedInEmail || authStatus?.email})`
                            : ''}
                        </span>
                        <span>
                          Catalog &amp; settings stored locally in <span className="font-mono">data/</span> (zero Firestore).
                        </span>
                      </div>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
