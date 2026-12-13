export type VideoCategoryId =
  | 'all'
  | 'blackheads'
  | 'cysts'
  | 'acne'
  | 'spa'
  | 'pores';

export interface AffiliateProduct {
  id: string;
  title: string;
  description: string;
  priceHint?: string;
  imageUrl: string;
  affiliateUrl: string;
  ctaLabel?: string;
}

export interface BlogPostItem {
  id: string;
  slug: string;
  title: string;
  subtitle?: string;
  summary: string;
  contentHtml: string;
  category: Exclude<VideoCategoryId, 'all'>;
  categoryLabel: string;
  coverImageUrl: string;
  readTimeMinutes: number;
  publishedAt: string;
  authorName: string;
  affiliateProducts?: AffiliateProduct[];
  pinned?: boolean;
}

export interface VideoCategory {
  id: VideoCategoryId;
  label: string;
  description: string;
}

export type VideoPlatform =
  | 'youtube'
  | 'tiktok'
  | 'instagram'
  | 'facebook'
  | 'twitter'
  | 'reddit'
  | 'rumble'
  | 'pinterest'
  | 'twitch'
  | 'vk'
  | 'vimeo'
  | 'dailymotion'
  | 'direct'
  | 'iframe';

export interface VideoItem {
  id: string;
  wpId: number;
  youtubeId: string;
  platform?: VideoPlatform;
  embedUrl?: string;
  customThumbnailUrl?: string;
  slug: string;
  title: string;
  description?: string;
  category: Exclude<VideoCategoryId, 'all' | 'for-you'>;
  categoryLabel: string;
  publishedAt: string;
  sourceUrl: string;
  thumbnailUrl: string;
  channelHint: string;
  tags: string[];
  isShort?: boolean;
  pinned?: boolean;
  viewCount?: number;
  likeCount?: number;
  saveCount?: number;
  shareCount?: number;
}

export interface ShortItem {
  id: string;
  youtubeId: string;
  title: string;
  categoryLabel: string;
  thumbnailUrl: string;
  channelHint?: string;
  viewCount?: number;
  likeCount?: number;
  saveCount?: number;
  shareCount?: number;
}

export interface VideosApiResponse {
  videos: VideoItem[];
  page: number;
  totalPages: number;
  totalItems: number;
  source: 'live' | 'fallback';
}

export interface ShortsApiResponse {
  shorts: ShortItem[];
  source: 'live' | 'fallback';
}

export interface AppNotification {
  id: string;
  title: string;
  body: string;
  category: Exclude<VideoCategoryId, 'all' | 'for-you'>;
  youtubeId: string;
  videoId?: string;
  createdAt: string;
  read: boolean;
}

export interface NotificationSettings {
  browserEnabled: boolean;
  categories: Record<Exclude<VideoCategoryId, 'all' | 'for-you'>, boolean>;
  shortsAlerts: boolean;
}

export interface AdminAuthStatus {
  mode: 'google';
  authenticated: boolean;
  authorized: boolean;
  email: string | null;
  reason?: string | null;
}

export interface YouTubeCandidateItem {
  youtubeId: string;
  title: string;
  description?: string;
  publishedAt?: string;
  channelHint: string;
  thumbnailUrl: string;
  category: Exclude<VideoCategoryId, 'all' | 'for-you'>;
  categoryLabel: string;
  isShort: boolean;
  durationText?: string;
  alreadyInApp?: boolean;
}

export interface YouTubeChannelMatch {
  path: string;
  channelId?: string;
  uploadsPlaylistId?: string;
  title: string;
  subtitle: string;
}

export interface YouTubeSearchResponse {
  items: YouTubeCandidateItem[];
  nextPageToken: string | null;
  totalResults: number | null;
  source: 'youtube-api-v3' | 'fallback';
  error?: string;
}

export interface YouTubeChannelResponse {
  channelName: string;
  channelId?: string;
  uploadsPlaylistId?: string;
  resolvedPath: string;
  matchedChannels: YouTubeChannelMatch[];
  items: YouTubeCandidateItem[];
  nextPageToken: string | null;
  totalResults: number | null;
  source: 'youtube-api-v3' | 'fallback';
  error?: string;
}

export interface CatalogVerifyResult {
  youtubeId: string;
  kind: 'video' | 'short';
  title: string;
  inCatalog: boolean;
  playable: boolean;
  status: 'verified' | 'unplayable' | 'missing';
  reason: string;
}

export interface CatalogVerifyResponse {
  checkedAt: string;
  totalChecked: number;
  verifiedCount: number;
  issueCount: number;
  results: CatalogVerifyResult[];
}

export type SidebarSlotId = 'left1' | 'left2' | 'right1' | 'right2';

export interface SidebarAdConfig {
  id: SidebarSlotId;
  label: string;
  mode: 'media' | 'html';
  htmlCode: string;
  mediaUrl: string;
  mediaType: 'image' | 'video';
  targetUrl: string;
  active: boolean;
  views: number;
  clicks: number;
}

export interface InFeedAdItem {
  id: string;
  headline: string;
  ctaLabel: string;
  mode: 'media' | 'html';
  htmlCode: string;
  mediaUrl: string;
  mediaType: 'video' | 'image';
  targetUrl: string;
  active: boolean;
  views: number;
  clicks: number;
}

export interface AdsConfig {
  sidebar: Record<SidebarSlotId, SidebarAdConfig>;
  inFeedInterval: number;
  inFeedAds: InFeedAdItem[];
}

export interface SiteSettings {
  siteTitle: string;
  metaDescription: string;
  footerDisclosure: string;
  copyrightText: string;
  youtubeApiKeyConfigured?: boolean;
  youtubeApiKeySource?: 'env' | 'studio' | 'none';
  youtubeApiKeyMasked?: string;
}

export interface PublicBootstrapResponse {
  ads: {
    sidebar: Record<SidebarSlotId, SidebarAdConfig>;
    inFeedInterval: number;
    inFeedAds: InFeedAdItem[];
  };
  settings: SiteSettings;
}

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  topic: string;
  message: string;
  createdAt: string;
  read: boolean;
}

export interface VideoComment {
  id: string;
  videoId: string;
  authorName: string;
  isAnonymous: boolean;
  text: string;
  createdAt: string;
}

export interface VisitorAnalyticsStats {
  totalUniqueVisitors: number;
  dailyUniqueVisitors: number;
  todayDate: string;
  avgDurationSeconds: number;
  avgDurationFormatted: string;
  totalVideosWatched: number;
  avgVideosPerVisitor: number;
  topCountries: Array<{
    name: string;
    code: string;
    count: number;
    percentage: number;
  }>;
  topCities: Array<{
    name: string;
    country: string;
    count: number;
    percentage: number;
  }>;
  trafficSources: Array<{
    source: string;
    count: number;
    percentage: number;
  }>;
  deviceBreakdown: {
    mobile: number;
    desktop: number;
    mobilePercent: number;
    desktopPercent: number;
  };
  topVideos: Array<{
    videoId: string;
    title: string;
    slug: string;
    categoryLabel: string;
    plays: number;
    lastWatchedAt: string;
  }>;
  dailyTrend: Array<{
    date: string;
    visitors: number;
    videosWatched: number;
  }>;
  recentSessions?: Array<{
    sessionId: string;
    startedAt: string;
    lastSeenAt: string;
    durationSeconds: number;
    durationFormatted: string;
    videosWatched: number;
    source: string;
    country: string;
    countryCode: string;
    city: string;
    deviceType: 'Mobile' | 'Desktop';
  }>;
  engagementTotals?: {
    totalViews: number;
    totalLikes: number;
    totalSaves: number;
    totalShares: number;
    totalComments: number;
  };
  generatedAt: string;
}


