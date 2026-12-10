import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BarChart3,
  Check,
  CheckCircle2,
  CheckSquare,
  CloudUpload,
  Download,
  ExternalLink,
  FileCode2,
  Film,
  Globe,
  KeyRound,
  Link2,
  ListVideo,
  Loader2,
  LogOut,
  Mail,
  Megaphone,
  Pencil,
  Pin,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Square,
  Trash2,
  Tv,
  Upload,
  X,
} from 'lucide-react';
import { NICHE_CATEGORIES } from '../constants';
import {
  isEmbeddedInIframe,
  resolveGoogleRedirectResult,
  signInWithGooglePopup,
  signInWithGoogleRedirect,
  signOutGoogle,
} from '../firebase';
import {
  fetchCloudCatalogState,
  markVideoDeletedInCloud,
  markVideosDeletedBatch,
  mergeShortsWithCloud,
  mergeVideosWithCloud,
  saveCloudVideo,
  saveCloudVideosBatch,
  shortToCloudVideoItem,
} from '../services/firestoreCatalog';
import {
  detectVideoPlatform,
  parseUniversalVideoInput,
  PLATFORM_LABELS,
  SUPPORTED_NETWORK_BADGES,
} from '../utils/videoPlatform';
import type {
  AdminAuthStatus,
  AdsConfig,
  CatalogVerifyResponse,
  CatalogVerifyResult,
  ContactMessage,
  InFeedAdItem,
  ShortItem,
  SidebarSlotId,
  SiteSettings,
  VideoCategoryId,
  VideoItem,
  YouTubeCandidateItem,
  YouTubeChannelMatch,
  YouTubeChannelResponse,
  YouTubeSearchResponse,
} from '../types';

interface AdminStudioModalProps {
  open: boolean;
  adminToken: string | null;
  signedInEmail?: string | null;
  onSetAdminToken: (token: string | null) => void;
  onSignOutAdmin?: () => Promise<void> | void;
  onClose: () => void;
  onCatalogUpdated: () => void;
  onConfigUpdated: () => void;
  onNavigateSlug?: (slug: string) => void;
}

type StudioTab = 'add-video' | 'manage-videos' | 'ad-manager' | 'wordpress' | 'messages' | 'settings';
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
  signedInEmail = null,
  onSetAdminToken,
  onSignOutAdmin,
  onClose,
  onCatalogUpdated,
  onConfigUpdated,
  onNavigateSlug,
}) => {
  const [authStatus, setAuthStatus] = useState<AdminAuthStatus | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [showFallbackOptions, setShowFallbackOptions] = useState(false);
  const [showDomainHelp, setShowDomainHelp] = useState(false);
  const inIframe = useMemo(() => isEmbeddedInIframe(), []);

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
  const [cloudVideoIds, setCloudVideoIds] = useState<Set<string>>(() => new Set());
  const [cloudDeletedIds, setCloudDeletedIds] = useState<Set<string>>(() => new Set());
  const [cloudQuotaExceeded, setCloudQuotaExceeded] = useState(false);
  const [syncingCloud, setSyncingCloud] = useState(false);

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
      const [res, cloudState] = await Promise.all([
        fetch('/api/admin/catalog', {
          headers: { Authorization: `Bearer ${adminToken}` },
        }),
        fetchCloudCatalogState().catch(() => ({
          cloudVideos: [] as VideoItem[],
          deletedIds: new Set<string>(),
          cloudVideoIds: new Set<string>(),
          quotaExceeded: false,
        })),
      ]);
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }
      if (!res.ok) throw new Error('Failed');
      const data = (await res.json()) as { videos: VideoItem[]; shorts: ShortItem[] };
      const mergedVideos = mergeVideosWithCloud(data.videos || [], cloudState, {
        prependCloud: true,
      });
      const mergedShorts = mergeShortsWithCloud(data.shorts || [], cloudState);
      setCloudVideoIds(cloudState.cloudVideoIds);
      setCloudDeletedIds(cloudState.deletedIds);
      setCloudQuotaExceeded(Boolean(cloudState.quotaExceeded));
      setLibVideos(mergedVideos);
      setLibShorts(mergedShorts);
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

  useEffect(() => {
    if (!open) return;
    setAuthError(null);
    setShowFallbackOptions(false);
    setShowDomainHelp(false);
    setErrorBanner(null);
    setStatusBanner(null);

    void (async () => {
      try {
        const redirectedUser = await resolveGoogleRedirectResult();
        if (redirectedUser) {
          const token = await redirectedUser.getIdToken();
          const res = await fetch('/api/admin/status', {
            cache: 'no-store',
            headers: { Authorization: `Bearer ${token}` },
          });
          const data = (res.ok ? await res.json() : null) as AdminAuthStatus | null;
          if (data) {
            setAuthStatus(data);
            if (data.authorized) {
              onSetAdminToken(token);
              return;
            }
            onSetAdminToken(null);
            await signOutGoogle().catch(() => {});
            setAuthError(
              data.email
                ? `"${data.email}" hesabı + Studio yöneticisi olarak yetkili değil. Lütfen yetkili Google hesabını seçin.`
                : `Google oturumu doğrulanamadı (${data.reason || 'unauthorized'}).`
            );
            return;
          }
        }
      } catch (err) {
        const code = (err as { code?: string })?.code || '';
        const msg = err instanceof Error ? err.message : '';
        if (code === 'auth/unauthorized-domain') {
          setShowDomainHelp(true);
          setAuthError(
            `Bu alan adı (${window.location.hostname}) Firebase Authorized Domains listesinde tanımlı değil.`
          );
        } else if (code || msg) {
          setAuthError(`Google yönlendirme girişi tamamlanamadı (${code || msg}).`);
        }
      }
      await checkAuthStatus();
    })();
  }, [open, checkAuthStatus, onSetAdminToken]);

  useEffect(() => {
    if (!open || !adminToken) return;
    void loadLibrary();
    void loadAds();
    void loadSiteSettings();
    void loadMessages();
  }, [open, adminToken, loadLibrary, loadAds, loadSiteSettings, loadMessages]);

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
    setAuthError(null);
    setShowFallbackOptions(false);
    setShowDomainHelp(false);
    setAuthLoading(true);
    try {
      const user = await signInWithGooglePopup();
      const token = await user.getIdToken();
      const res = await fetch('/api/admin/status', {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (res.ok ? await res.json() : null) as AdminAuthStatus | null;
      if (!data) {
        setAuthError('Sunucu doğrulama yanıtı alınamadı. Lütfen tekrar deneyin.');
        return;
      }
      setAuthStatus(data);
      if (!data.authorized) {
        onSetAdminToken(null);
        await signOutGoogle().catch(() => {});
        if (data.reason === 'token_invalid' || data.reason === 'token_expired') {
          setAuthError(
            `Sunucu Google oturum jetonunu doğrulayamadı (${data.reason}). Sayfayı yenileyip tekrar deneyin.`
          );
        } else if (data.reason === 'email_unverified') {
          setAuthError(`"${data.email || 'Google hesabı'}" e-posta adresi doğrulanmamış.`);
        } else {
          setAuthError(
            data.email
              ? `"${data.email}" hesabı + Studio yöneticisi olarak yetkili değil. Lütfen yetkili Google hesabını seçin.`
              : 'Bu Google hesabı yönetici olarak yetkilendirilmemiş.'
          );
        }
        return;
      }
      onSetAdminToken(token);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const rawMessage = err instanceof Error ? err.message : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        setShowFallbackOptions(true);
        setAuthError(
          inIframe
            ? 'Google giriş penceresi tamamlanmadan kapandı veya önizleme çerçevesi tarafından engellendi.'
            : 'Google giriş penceresi tamamlanmadan kapatıldı.'
        );
      } else if (code === 'auth/popup-blocked') {
        setShowFallbackOptions(true);
        setAuthError(
          'Tarayıcı açılır pencereyi (pop-up) engelledi. Pop-up izni verin veya aşağıdaki alternatif yöntemi kullanın.'
        );
      } else if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setShowDomainHelp(true);
        setAuthError(
          `Bu alan adı (${host}) Firebase Yetkili Alan Adları (Authorized Domains) listesinde ekli değil.`
        );
      } else if (code === 'auth/internal-error' || code === 'auth/operation-not-supported-in-this-environment') {
        setShowFallbackOptions(true);
        setAuthError(
          `Tarayıcı oturum penceresini açamadı (${code}). Aşağıdaki alternatif giriş seçeneğini kullanın.`
        );
      } else {
        setShowFallbackOptions(true);
        setAuthError(`Google girişi tamamlanamadı (${code || rawMessage || 'unknown_error'}).`);
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleRedirectSignIn = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithGoogleRedirect();
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const rawMessage = err instanceof Error ? err.message : '';
      setAuthLoading(false);
      if (code === 'auth/unauthorized-domain') {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setShowDomainHelp(true);
        setAuthError(
          `Bu alan adı (${host}) Firebase Yetkili Alan Adları (Authorized Domains) listesinde ekli değil.`
        );
      } else {
        setAuthError(`Yönlendirme ile giriş başlatılamadı (${code || rawMessage || 'unknown_error'}).`);
      }
    }
  };

  const handleGoogleSignOut = async () => {
    setAuthError(null);
    setShowFallbackOptions(false);
    setShowDomainHelp(false);
    if (onSignOutAdmin) {
      await onSignOutAdmin();
    } else {
      await signOutGoogle();
      onSetAdminToken(null);
    }
    setAuthStatus({ mode: 'google', authenticated: false, authorized: false, email: null });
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
          description: singleDescription.trim(),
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
      const savedCloud = await saveCloudVideo(data.video, {
        knownDeletedIds: cloudDeletedIds,
        knownCloudIds: cloudVideoIds,
      });
      setCloudVideoIds((prev) => {
        const next = new Set(prev);
        next.add(savedCloud.id);
        return next;
      });
      setCloudDeletedIds((prev) => {
        if (!prev.has(savedCloud.id)) return prev;
        const next = new Set(prev);
        next.delete(savedCloud.id);
        return next;
      });
      setLibVideos((prev) => [savedCloud, ...prev.filter((v) => v.id !== savedCloud.id)]);
      setSingleTitle('');
      setSingleVideoUrl('');
      setSingleCustomThumbnail('');
      setSingleSlug('');
      setSingleSlugTouched(false);
      setSingleTags('');
      setSingleDescription('');
      setSinglePinned(false);
      setStatusBanner(`Published "${savedCloud.title}" at /${savedCloud.slug}/ (Buluta kalıcı kaydedildi)`);
      onCatalogUpdated();
    } catch {
      setErrorBanner('Network or cloud sync error while adding video.');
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
        await markVideosDeletedBatch(youtubeIds);
        const removedSet = new Set(youtubeIds);
        setCloudDeletedIds((prev) => {
          const next = new Set(prev);
          youtubeIds.forEach((id) => {
            next.add(id);
            next.add(`yt-${id}`);
          });
          return next;
        });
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
      const cloudBatchItems: VideoItem[] = [
        ...(data.videos || []),
        ...(data.shorts || []).map((s) => shortToCloudVideoItem(s)),
      ];
      if (cloudBatchItems.length > 0) {
        await saveCloudVideosBatch(
          cloudBatchItems,
          new Set(cloudVideoIds),
          new Set(cloudDeletedIds)
        );
        setCloudVideoIds((prev) => {
          const next = new Set(prev);
          cloudBatchItems.forEach((v) => next.add(v.id));
          return next;
        });
      }
      const importedSet = new Set(items.map((i) => i.youtubeId));
      markImportedInList(importedSet);
      setStatusBanner(
        `Saved ${data.addedVideos ?? 0} videos (buluta kalıcı) and ${data.addedShorts ?? 0} Shorts. Total library: ${data.totalVideos ?? 0} videos.`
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
        body: JSON.stringify(editDraft),
      });
      if (res.status === 401) {
        onSetAdminToken(null);
        return;
      }

      let updatedVideo: VideoItem | undefined;
      if (res.status === 404) {
        const localExisting = libVideos.find((v) => v.id === videoId);
        if (!localExisting) {
          setErrorBanner('Video not found.');
          return;
        }
        const parsedSource = parseUniversalVideoInput(editDraft.videoUrl);
        const catObj = NICHE_CATEGORIES.find((c) => c.id === editDraft.category);
        const trimmedCustomThumb = editDraft.customThumbnailUrl.trim();
        updatedVideo = {
          ...localExisting,
          title: editDraft.title.trim() || localExisting.title,
          description: editDraft.description.trim() || undefined,
          category: editDraft.category,
          categoryLabel: catObj?.label || localExisting.categoryLabel,
          slug: editDraft.slug.trim() || localExisting.slug,
          youtubeId: parsedSource?.youtubeId ?? localExisting.youtubeId,
          platform: parsedSource?.platform ?? localExisting.platform,
          embedUrl: parsedSource?.embedUrl ?? localExisting.embedUrl,
          sourceUrl: parsedSource?.sourceUrl ?? localExisting.sourceUrl,
          customThumbnailUrl: trimmedCustomThumb || undefined,
          thumbnailUrl: trimmedCustomThumb || parsedSource?.thumbnailUrl || localExisting.thumbnailUrl,
        };
      } else {
        const data = (await res.json()) as { video?: VideoItem; error?: string };
        if (!res.ok || !data.video) {
          setErrorBanner(data.error || 'Could not save video changes.');
          return;
        }
        updatedVideo = data.video;
      }

      const cloudSaved = await saveCloudVideo(updatedVideo, {
        knownDeletedIds: cloudDeletedIds,
        knownCloudIds: cloudVideoIds,
      });
      setCloudVideoIds((prev) => {
        const next = new Set(prev);
        next.add(cloudSaved.id);
        return next;
      });
      setLibVideos((prev) => prev.map((v) => (v.id === videoId ? cloudSaved : v)));
      setEditingVideoId(null);
      setStatusBanner(`Updated "${cloudSaved.title}" (/${cloudSaved.slug}/)`);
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
      let updatedVideo: VideoItem | null = null;
      if (res.ok) {
        const data = (await res.json()) as { video: VideoItem };
        updatedVideo = data.video;
      } else if (res.status === 404) {
        updatedVideo = { ...video, pinned: nextPinned };
      }
      if (updatedVideo) {
        const cloudSaved = await saveCloudVideo(updatedVideo, {
          knownDeletedIds: cloudDeletedIds,
          knownCloudIds: cloudVideoIds,
        });
        setCloudVideoIds((prev) => {
          const next = new Set(prev);
          next.add(cloudSaved.id);
          return next;
        });
        setLibVideos((prev) => prev.map((v) => (v.id === video.id ? cloudSaved : v)));
        onCatalogUpdated();
      }
    } catch {
      setErrorBanner('Could not update pin state in cloud.');
    }
  };

  const handleDeleteItem = async (kind: 'video' | 'short', id: string) => {
    if (!adminToken) return;
    setErrorBanner(null);
    try {
      if (kind === 'video') {
        const target = libVideos.find((v) => v.id === id);
        await markVideoDeletedInCloud(target || id);
      } else {
        const targetShort = libShorts.find((s) => s.id === id);
        await markVideoDeletedInCloud(
          targetShort?.youtubeId ? { id, youtubeId: targetShort.youtubeId } : id
        );
      }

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
        setCloudVideoIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
        setCloudDeletedIds((prev) => {
          const next = new Set(prev);
          next.add(id);
          return next;
        });
        setLibVideos((prev) => prev.filter((v) => v.id !== id));
        setStatusBanner('Video permanently deleted (cloud + server).');
      } else {
        setCloudDeletedIds((prev) => {
          const next = new Set(prev);
          next.add(id);
          return next;
        });
        setLibShorts((prev) => prev.filter((s) => s.id !== id));
        setStatusBanner('Short permanently deleted (cloud + server).');
      }
      onCatalogUpdated();
    } catch {
      setErrorBanner('Network or cloud error while deleting item.');
    }
  };

  const unsyncedCloudItems = useMemo(() => {
    const unsyncedVideos = libVideos.filter(
      (v) => (v.wpId >= 1_000_000_000_000 || Boolean(v.pinned)) && !cloudVideoIds.has(v.id)
    );
    const unsyncedShorts = libShorts
      .filter((s) => !cloudVideoIds.has(s.id))
      .map((s) => shortToCloudVideoItem(s));
    return [...unsyncedVideos, ...unsyncedShorts];
  }, [cloudVideoIds, libShorts, libVideos]);

  const handleSyncRecentVideosToCloud = async () => {
    if (!adminToken || unsyncedCloudItems.length === 0) return;
    setSyncingCloud(true);
    setErrorBanner(null);
    setStatusBanner(null);
    try {
      const savedCount = await saveCloudVideosBatch(
        unsyncedCloudItems,
        new Set(cloudVideoIds),
        new Set(cloudDeletedIds)
      );
      setCloudVideoIds((prev) => {
        const next = new Set(prev);
        unsyncedCloudItems.forEach((v) => next.add(v.id));
        return next;
      });
      setStatusBanner(
        `${savedCount} video/short Buluta (Firestore) kalıcı aktarıldı. Artık tarayıcıda (popaholicstv.com) da görünür ve silinmez.`
      );
      onCatalogUpdated();
    } catch {
      setErrorBanner('Buluta yedekleme sırasında hata oluştu. Lütfen tekrar deneyin.');
    } finally {
      setSyncingCloud(false);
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
      if (data.videos && data.videos.length > 0) {
        await saveCloudVideosBatch(
          data.videos.slice(0, 400),
          new Set(cloudVideoIds),
          new Set(cloudDeletedIds)
        );
        setCloudVideoIds((prev) => {
          const next = new Set(prev);
          data.videos!.slice(0, 400).forEach((v) => next.add(v.id));
          return next;
        });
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
                        {item.description}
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
                {(authStatus?.email || signedInEmail) && (
                  <span className="hidden md:inline-flex items-center px-2.5 py-1 rounded-lg bg-zinc-100 dark:bg-zinc-800 text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                    {authStatus?.email || signedInEmail}
                  </span>
                )}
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
                  <ShieldCheck className="w-6 h-6" />
                </span>
                <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                  Google ile Yönetici Girişi
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  Giriş yaparken hangi Google hesabını kullanacağınız sorulur; otomatik giriş yapılmaz.
                </p>
              </div>

              {(authError || (!authLoading && signedInEmail && !adminToken)) && (
                <div className="text-xs text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-xl px-3.5 py-2.5 text-center space-y-2">
                  <p>
                    {authError ||
                      `"${signedInEmail}" hesabı + Studio yöneticisi olarak yetkili değil.`}
                  </p>
                  {showDomainHelp && typeof window !== 'undefined' && (
                    <div className="pt-1 border-t border-red-200/70 dark:border-red-900/40 text-[11px] text-zinc-700 dark:text-zinc-300 space-y-1.5">
                      <p>
                        Firebase Console → Authentication → Settings → Authorized domains bölümüne{' '}
                        <strong className="font-mono">{window.location.hostname}</strong> alan adını ekleyin.
                      </p>
                      <a
                        href="https://console.firebase.google.com/project/gen-lang-client-0083116558/authentication/settings"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[#C8641B] dark:text-[#EE8B42] hover:underline"
                      >
                        <span>Firebase Yetkili Alan Adlarını Aç</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2.5">
                <button
                  type="button"
                  disabled={authLoading}
                  onClick={() => void handleGoogleSignIn()}
                  className="w-full min-h-[46px] px-4 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-300 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 text-sm font-semibold inline-flex items-center justify-center gap-2.5 hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 transition-colors shadow-xs"
                >
                  {authLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin text-[#E07E33]" />
                  ) : (
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                  )}
                  <span>
                    {authLoading
                      ? 'Google Hesap Seçimi Açılıyor...'
                      : signedInEmail
                      ? 'Farklı Google Hesabı Seç'
                      : 'Google Hesabı Seç ve Giriş Yap'}
                  </span>
                </button>

                {showFallbackOptions && !inIframe && (
                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={() => void handleGoogleRedirectSignIn()}
                    className="w-full min-h-[40px] px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center justify-center gap-2"
                  >
                    <span>Pop-up çalışmıyorsa Yönlendirme ile Giriş Yap</span>
                  </button>
                )}

                {inIframe && typeof window !== 'undefined' && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full min-h-[40px] px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 inline-flex items-center justify-center gap-1.5"
                  >
                    <span>Pop-up engelleniyorsa Yeni Sekmede Aç</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}

                {signedInEmail && (
                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={() => void handleGoogleSignOut()}
                    className="w-full min-h-[40px] rounded-xl border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    Çıkış Yap ({signedInEmail})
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

              {!loadingLibrary && cloudQuotaExceeded && (
                <div className="flex items-start gap-2.5 rounded-xl border border-amber-300/60 dark:border-amber-800/60 bg-amber-50/90 dark:bg-amber-950/30 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <div className="space-y-0.5">
                    <p className="font-bold">
                      Firestore günlük ücretsiz okuma kotası doldu — Yerel önbellek modu aktif
                    </p>
                    <p className="text-[11px] opacity-90">
                      Site şu an yerel sunucu kataloğuyla sorunsuz çalışmaya devam ediyor. Bulut kotası günlük olarak otomatik sıfırlanır (veya Firebase Console üzerinden Blaze plana yükseltilebilir).
                    </p>
                  </div>
                </div>
              )}

              {!loadingLibrary && !cloudQuotaExceeded && unsyncedCloudItems.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E07E33]/40 bg-[#E07E33]/10 dark:bg-[#E07E33]/15 px-4 py-3">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-xs font-bold text-zinc-900 dark:text-zinc-50">
                      Buluta Aktarılmayı Bekleyen {unsyncedCloudItems.length} Video/Short Var
                    </p>
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-300">
                      Bu içerikler şu an sadece yerel sunucuda kayıtlı; tarayıcıda (popaholicstv.com) görünmesi için Buluta Aktar&apos;a tıklayın.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={syncingCloud}
                    onClick={() => void handleSyncRecentVideosToCloud()}
                    className="min-h-[38px] px-4 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 disabled:opacity-50 shrink-0"
                  >
                    {syncingCloud ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CloudUpload className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {syncingCloud
                        ? 'Buluta Aktarılıyor...'
                        : `Buluta Aktar (${unsyncedCloudItems.length})`}
                    </span>
                  </button>
                </div>
              )}

              {/* Organized Dashboard Tabs */}
              <div className="flex items-center gap-1.5 border-b border-zinc-200 dark:border-zinc-800 pb-3 overflow-x-auto no-scrollbar">
                {(
                  [
                    { id: 'add-video', label: 'Add Video', icon: Plus },
                    { id: 'manage-videos', label: 'Manage Videos', icon: ListVideo },
                    { id: 'ad-manager', label: 'Ad Manager', icon: Megaphone },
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
                          SEO Meta Description
                        </label>
                        <textarea
                          rows={2}
                          value={singleDescription}
                          onChange={(e) => setSingleDescription(e.target.value)}
                          placeholder="Concise SEO summary shown in meta description & VideoObject JSON-LD schema..."
                          className="w-full p-3 rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 text-sm focus:outline-none focus:border-[#E07E33]"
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
                      {unsyncedCloudItems.length > 0 && (
                        <button
                          type="button"
                          disabled={syncingCloud}
                          onClick={() => void handleSyncRecentVideosToCloud()}
                          className="min-h-[38px] px-3.5 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-95 disabled:opacity-50"
                        >
                          {syncingCloud ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <CloudUpload className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {syncingCloud
                              ? 'Yedekleniyor...'
                              : `Buluta Aktar (${unsyncedCloudItems.length})`}
                          </span>
                        </button>
                      )}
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
                          <span>Bulutta (Firestore): {cloudVideoIds.size} video kalıcı</span>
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
                                <div>
                                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                                    SEO Description
                                  </label>
                                  <input
                                    type="text"
                                    value={editDraft.description}
                                    onChange={(e) =>
                                      setEditDraft((prev) => ({
                                        ...prev,
                                        description: e.target.value,
                                      }))
                                    }
                                    className="w-full min-h-[36px] px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-700 text-xs"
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
                          {(authStatus?.email || signedInEmail) ? (
                            <> as <strong className="text-zinc-800 dark:text-zinc-200">{authStatus?.email || signedInEmail}</strong></>
                          ) : null}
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
