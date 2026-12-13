import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getApp, getApps, initializeApp as initializeFirebaseAdminApp } from 'firebase-admin/app';
import { getAuth as getFirebaseAdminAuth } from 'firebase-admin/auth';
import fs from 'fs';
import geoip from 'geoip-lite';
import http from 'http';
import path from 'path';

type CategoryKey = 'blackheads' | 'cysts' | 'acne' | 'spa' | 'pores';

type VideoPlatform =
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

interface VideoItem {
  id: string;
  wpId: number;
  youtubeId: string;
  platform?: VideoPlatform;
  embedUrl?: string;
  customThumbnailUrl?: string;
  slug: string;
  title: string;
  description?: string;
  category: CategoryKey;
  categoryLabel: string;
  publishedAt: string;
  sourceUrl: string;
  thumbnailUrl: string;
  channelHint: string;
  tags: string[];
  isShort?: boolean;
  pinned?: boolean;
  viewCount?: number;
}

interface ShortItem {
  id: string;
  youtubeId: string;
  title: string;
  categoryLabel: string;
  thumbnailUrl: string;
  channelHint?: string;
  viewCount?: number;
}

interface CatalogStore {
  videos: VideoItem[];
  shorts: ShortItem[];
}

type SidebarSlotId = 'left1' | 'left2' | 'right1' | 'right2';

interface SidebarAdConfig {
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

interface InFeedAdItem {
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

interface AdsConfig {
  sidebar: Record<SidebarSlotId, SidebarAdConfig>;
  inFeedInterval: number;
  inFeedAds: InFeedAdItem[];
}

interface SiteSettings {
  siteTitle: string;
  metaDescription: string;
  footerDisclosure: string;
  copyrightText: string;
}

interface MatchedChannelInfo {
  path: string;
  channelId?: string;
  uploadsPlaylistId?: string;
  title: string;
  subtitle: string;
}

interface CandidateItem {
  youtubeId: string;
  title: string;
  description?: string;
  publishedAt?: string;
  channelHint: string;
  thumbnailUrl: string;
  category: CategoryKey;
  categoryLabel: string;
  isShort: boolean;
  durationText?: string;
  alreadyInApp?: boolean;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const VIEWS_FILE = path.join(DATA_DIR, 'video-views.json');
const VIDEOS_FILE = path.join(DATA_DIR, 'videos.json');
const CATALOG_FILE = path.join(DATA_DIR, 'catalog.json');
const ADS_CONFIG_FILE = path.join(DATA_DIR, 'ads-config.json');
const SITE_SETTINGS_FILE = path.join(DATA_DIR, 'site-settings.json');
const YOUTUBE_CONFIG_FILE = path.join(DATA_DIR, 'youtube-config.json');
const CONTACT_MESSAGES_FILE = path.join(DATA_DIR, 'contact-messages.json');
const COMMENTS_FILE = path.join(DATA_DIR, 'comments.json');
const BLOGS_FILE = path.join(DATA_DIR, 'blogs.json');
const ANALYTICS_FILE = path.join(DATA_DIR, 'analytics.json');
const ENGAGEMENT_FILE = path.join(DATA_DIR, 'video-engagement.json');

interface AffiliateProduct {
  id: string;
  title: string;
  description: string;
  priceHint?: string;
  imageUrl: string;
  affiliateUrl: string;
  ctaLabel?: string;
}

interface BlogPostItem {
  id: string;
  slug: string;
  title: string;
  subtitle?: string;
  summary: string;
  contentHtml: string;
  category: CategoryKey;
  categoryLabel: string;
  coverImageUrl: string;
  readTimeMinutes: number;
  publishedAt: string;
  authorName: string;
  affiliateProducts?: AffiliateProduct[];
  pinned?: boolean;
}

const STARTER_BLOGS: BlogPostItem[] = [];

let blogsStore: BlogPostItem[] = [];

function loadBlogs() {
  try {
    if (!fs.existsSync(BLOGS_FILE)) {
      blogsStore = [];
      saveBlogs();
      return;
    }
    const parsed = JSON.parse(fs.readFileSync(BLOGS_FILE, 'utf8')) as { blogs?: unknown[] };
    if (!Array.isArray(parsed?.blogs)) {
      blogsStore = [];
      saveBlogs();
      return;
    }
    const normalized: BlogPostItem[] = [];
    for (const raw of parsed.blogs) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `blog-${Date.now()}`;
      const title = typeof item.title === 'string' ? item.title.trim().slice(0, 200) : 'Skincare Guide';
      const slug = slugifyText(typeof item.slug === 'string' && item.slug.trim() ? item.slug.trim() : title, `blog-${id}`);
      const summary = typeof item.summary === 'string' ? item.summary.trim().slice(0, 500) : '';
      const contentHtml = typeof item.contentHtml === 'string' ? item.contentHtml.slice(0, 100000) : '';
      const category = VALID_CATEGORIES.has(item.category as CategoryKey) ? (item.category as CategoryKey) : 'blackheads';
      const categoryLabel = CATEGORY_LABELS[category] || 'Skincare';
      const coverImageUrl = sanitizeHttpUrl(item.coverImageUrl) || '/src/assets/images/academic_comedone_anatomy_1797082622912.jpg';
      const readTimeMinutes = Math.max(1, Number(item.readTimeMinutes) || 5);
      const publishedAt = typeof item.publishedAt === 'string' && !Number.isNaN(Date.parse(item.publishedAt)) ? item.publishedAt : new Date().toISOString();
      const authorName = typeof item.authorName === 'string' && item.authorName.trim() ? item.authorName.trim().slice(0, 80) : 'Skincare Expert';
      const affiliateProducts = Array.isArray(item.affiliateProducts)
        ? item.affiliateProducts.map((p: any, idx: number) => ({
            id: typeof p.id === 'string' ? p.id : `prod-${idx}`,
            title: typeof p.title === 'string' ? p.title.trim().slice(0, 120) : 'Product',
            description: typeof p.description === 'string' ? p.description.trim().slice(0, 250) : '',
            priceHint: typeof p.priceHint === 'string' ? p.priceHint.trim().slice(0, 30) : undefined,
            imageUrl: sanitizeHttpUrl(p.imageUrl),
            affiliateUrl: sanitizeHttpUrl(p.affiliateUrl),
            ctaLabel: typeof p.ctaLabel === 'string' ? p.ctaLabel.trim().slice(0, 40) : 'Check Price on Amazon',
          }))
        : [];

      normalized.push({
        id,
        slug,
        title,
        subtitle: typeof item.subtitle === 'string' ? item.subtitle.trim().slice(0, 250) : undefined,
        summary,
        contentHtml,
        category,
        categoryLabel,
        coverImageUrl,
        readTimeMinutes,
        publishedAt,
        authorName,
        affiliateProducts,
        pinned: Boolean(item.pinned),
      });
    }
    blogsStore = normalized.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.publishedAt.localeCompare(a.publishedAt);
    });
  } catch {
    blogsStore = [...STARTER_BLOGS];
  }
}

function saveBlogs() {
  writeJsonAtomic(BLOGS_FILE, { blogs: blogsStore });
}

interface VideoCommentRecord {
  id: string;
  videoId: string;
  authorName: string;
  isAnonymous: boolean;
  text: string;
  createdAt: string;
}

const PRIMARY_ADMIN_EMAIL = 'isabilginctb@gmail.com';

function loadFirebaseProjectId(): string {
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return '';
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
    return typeof parsed.projectId === 'string' ? parsed.projectId.trim() : '';
  } catch {
    return '';
  }
}

const FIREBASE_PROJECT_ID = loadFirebaseProjectId();
const firebaseAdminApp = FIREBASE_PROJECT_ID
  ? getApps().length
    ? getApp()
    : initializeFirebaseAdminApp({ projectId: FIREBASE_PROJECT_ID })
  : null;

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim().slice(0, 64);
  }
  if (Array.isArray(fwd) && fwd[0]) {
    return fwd[0].split(',')[0].trim().slice(0, 64);
  }
  return (req.ip || req.socket.remoteAddress || 'unknown').slice(0, 64);
}

function createIpRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (key: string): { allowed: boolean; retryAfterSec: number } => {
    const now = Date.now();
    if (buckets.size > 5000) {
      for (const [k, v] of buckets.entries()) {
        if (v.resetAt <= now) buckets.delete(k);
      }
    }
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      return { allowed: true, retryAfterSec: 0 };
    }
    if (existing.count >= maxRequests) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
      };
    }
    existing.count += 1;
    return { allowed: true, retryAfterSec: 0 };
  };
}

const checkCommentPostRateLimit = createIpRateLimiter(15, 5 * 60 * 1000);
const checkContactPostRateLimit = createIpRateLimiter(10, 10 * 60 * 1000);

const YT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const ALLOWED_YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
]);

const ALLOWED_CHANNEL_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
]);

const CATEGORY_LABELS: Record<CategoryKey, string> = {
  blackheads: 'Blackheads',
  cysts: 'Cysts & Lipomas',
  acne: 'Acne Treatments',
  spa: 'Relaxing Spa',
  pores: 'Pores & Sebum',
};

const VALID_CATEGORIES = new Set<CategoryKey>(['blackheads', 'cysts', 'acne', 'spa', 'pores']);

const STARTER_VIDEOS: Array<Omit<VideoItem, 'slug'>> = [
  {
    id: 'yt-5-Nxr3wwh3s',
    wpId: 1,
    youtubeId: '5-Nxr3wwh3s',
    title: 'Acne Treatment Mai Ngoc — Deep Acne & Blackhead Extraction',
    category: 'acne',
    categoryLabel: CATEGORY_LABELS.acne,
    publishedAt: '2026-09-09T20:58:11Z',
    sourceUrl: 'https://www.youtube.com/watch?v=5-Nxr3wwh3s',
    thumbnailUrl: 'https://i.ytimg.com/vi/5-Nxr3wwh3s/hqdefault.jpg',
    channelHint: 'Mai Ngoc Spa',
    tags: ['acne', 'blackheads', 'maingoc'],
  },
  {
    id: 'yt-RrllW4N0S1I',
    wpId: 2,
    youtubeId: 'RrllW4N0S1I',
    title: 'Satisfying Relaxing Session #ThuyTruong458',
    category: 'spa',
    categoryLabel: CATEGORY_LABELS.spa,
    publishedAt: '2026-09-01T01:09:09Z',
    sourceUrl: 'https://www.youtube.com/watch?v=RrllW4N0S1I',
    thumbnailUrl: 'https://i.ytimg.com/vi/RrllW4N0S1I/hqdefault.jpg',
    channelHint: 'Thuy Truong Spa',
    tags: ['satisfying', 'relaxing', 'spa'],
  },
  {
    id: 'yt-wj15_U8onVc',
    wpId: 3,
    youtubeId: 'wj15_U8onVc',
    title: 'What Is A Sebaceous Cyst — Cyst Inspection & Extraction',
    category: 'cysts',
    categoryLabel: CATEGORY_LABELS.cysts,
    publishedAt: '2026-08-25T20:24:28Z',
    sourceUrl: 'https://www.youtube.com/watch?v=wj15_U8onVc',
    thumbnailUrl: 'https://i.ytimg.com/vi/wj15_U8onVc/hqdefault.jpg',
    channelHint: 'Dermatology Clinic',
    tags: ['cyst', 'sebaceous'],
  },
  {
    id: 'yt-5-HB1WQeN6o',
    wpId: 4,
    youtubeId: '5-HB1WQeN6o',
    title: 'Satisfying Relaxing with Sac Dep Spa #387',
    category: 'spa',
    categoryLabel: CATEGORY_LABELS.spa,
    publishedAt: '2026-08-21T20:30:17Z',
    sourceUrl: 'https://www.youtube.com/watch?v=5-HB1WQeN6o',
    thumbnailUrl: 'https://i.ytimg.com/vi/5-HB1WQeN6o/hqdefault.jpg',
    channelHint: 'Sac Dep Spa',
    tags: ['sac dep spa', 'relaxing'],
  },
  {
    id: 'yt-K7lCjNAMMb0',
    wpId: 5,
    youtubeId: 'K7lCjNAMMb0',
    title: 'Pimple Infected On Chin & Blackheads Removal',
    category: 'blackheads',
    categoryLabel: CATEGORY_LABELS.blackheads,
    publishedAt: '2026-08-31T23:55:31Z',
    sourceUrl: 'https://www.youtube.com/watch?v=K7lCjNAMMb0',
    thumbnailUrl: 'https://i.ytimg.com/vi/K7lCjNAMMb0/hqdefault.jpg',
    channelHint: 'Skincare Studio',
    tags: ['pimple', 'blackheads', 'chin'],
  },
  {
    id: 'yt-bq5vKur0i2U',
    wpId: 6,
    youtubeId: 'bq5vKur0i2U',
    title: 'Huge Back Blackhead Removal',
    category: 'blackheads',
    categoryLabel: CATEGORY_LABELS.blackheads,
    publishedAt: '2026-09-09T10:12:43Z',
    sourceUrl: 'https://www.youtube.com/watch?v=bq5vKur0i2U',
    thumbnailUrl: 'https://i.ytimg.com/vi/bq5vKur0i2U/hqdefault.jpg',
    channelHint: 'Skincare Studio',
    tags: ['blackhead', 'back'],
  },
  {
    id: 'yt-vh6fo1lv43c',
    wpId: 7,
    youtubeId: 'vh6fo1lv43c',
    title: 'This Cyst Looked Small But — Deep Cyst Extraction',
    category: 'cysts',
    categoryLabel: CATEGORY_LABELS.cysts,
    publishedAt: '2026-08-18T01:39:04Z',
    sourceUrl: 'https://www.youtube.com/watch?v=vh6fo1lv43c',
    thumbnailUrl: 'https://i.ytimg.com/vi/vh6fo1lv43c/hqdefault.jpg',
    channelHint: 'Dermatology Clinic',
    tags: ['cyst'],
  },
  {
    id: 'yt-x4OiIEi9e-I',
    wpId: 8,
    youtubeId: 'x4OiIEi9e-I',
    title: 'Blackhead Removal Video #29 — Pore & Sebum Clearing',
    category: 'pores',
    categoryLabel: CATEGORY_LABELS.pores,
    publishedAt: '2026-09-09T10:02:40Z',
    sourceUrl: 'https://www.youtube.com/watch?v=x4OiIEi9e-I',
    thumbnailUrl: 'https://i.ytimg.com/vi/x4OiIEi9e-I/hqdefault.jpg',
    channelHint: 'Skincare Studio',
    tags: ['blackheads', 'sebum', 'pores'],
  },
  {
    id: 'yt-eMotnTb_E1I',
    wpId: 9,
    youtubeId: 'eMotnTb_E1I',
    title: 'Steatocystomas Extraction Session',
    category: 'cysts',
    categoryLabel: CATEGORY_LABELS.cysts,
    publishedAt: '2026-08-14T21:03:55Z',
    sourceUrl: 'https://www.youtube.com/watch?v=eMotnTb_E1I',
    thumbnailUrl: 'https://i.ytimg.com/vi/eMotnTb_E1I/hqdefault.jpg',
    channelHint: 'Dermatology Clinic',
    tags: ['steatocystoma', 'cyst'],
  },
  {
    id: 'yt-69S_7KV228c',
    wpId: 10,
    youtubeId: '69S_7KV228c',
    title: 'My New at Home Acne Treatment — Acne Treatments Mai Ngoc',
    category: 'acne',
    categoryLabel: CATEGORY_LABELS.acne,
    publishedAt: '2026-09-09T20:57:58Z',
    sourceUrl: 'https://www.youtube.com/watch?v=69S_7KV228c',
    thumbnailUrl: 'https://i.ytimg.com/vi/69S_7KV228c/hqdefault.jpg',
    channelHint: 'Mai Ngoc Spa',
    tags: ['acne', 'treatment'],
  },
  {
    id: 'yt-SeH0ROZ2Bbw',
    wpId: 11,
    youtubeId: 'SeH0ROZ2Bbw',
    title: 'Join Ms.E and I On Live Session — Skincare Live Stream',
    category: 'pores',
    categoryLabel: CATEGORY_LABELS.pores,
    publishedAt: '2026-08-10T14:34:11Z',
    sourceUrl: 'https://www.youtube.com/watch?v=SeH0ROZ2Bbw',
    thumbnailUrl: 'https://i.ytimg.com/vi/SeH0ROZ2Bbw/hqdefault.jpg',
    channelHint: 'Ms.E Live',
    tags: ['live', 'skincare'],
  },
];

const STARTER_SHORTS: ShortItem[] = [
  { id: 'short-KR78r-nOA5A', youtubeId: 'KR78r-nOA5A', title: 'Quick Blackhead Extraction #1', categoryLabel: 'Shorts', thumbnailUrl: 'https://i.ytimg.com/vi/KR78r-nOA5A/hqdefault.jpg' },
  { id: 'short-3xP32VXsEYI', youtubeId: '3xP32VXsEYI', title: 'Close-Up Pore Clearing #2', categoryLabel: 'Shorts', thumbnailUrl: 'https://i.ytimg.com/vi/3xP32VXsEYI/hqdefault.jpg' },
  { id: 'short-eCZS9FFSm1Q', youtubeId: 'eCZS9FFSm1Q', title: 'Relaxing Spa Moments #3', categoryLabel: 'Shorts', thumbnailUrl: 'https://i.ytimg.com/vi/eCZS9FFSm1Q/hqdefault.jpg' },
  { id: 'short-dLSoNmsRIes', youtubeId: 'dLSoNmsRIes', title: 'Cyst & Sebum Extraction #4', categoryLabel: 'Shorts', thumbnailUrl: 'https://i.ytimg.com/vi/dLSoNmsRIes/hqdefault.jpg' },
  { id: 'short-BnpQAupMiMw', youtubeId: 'BnpQAupMiMw', title: 'Skin Renewal Session #5', categoryLabel: 'Shorts', thumbnailUrl: 'https://i.ytimg.com/vi/BnpQAupMiMw/hqdefault.jpg' },
  { id: 'short-CoL1m6tmTz4', youtubeId: 'CoL1m6tmTz4', title: 'Deep Comedone Clearing #6', categoryLabel: 'Shorts', thumbnailUrl: 'https://i.ytimg.com/vi/CoL1m6tmTz4/hqdefault.jpg' },
];

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function writeJsonAtomic(targetPath: string, payload: unknown) {
  ensureDataDir();
  const tmp = `${targetPath}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tmp, targetPath);
}

// --- View Counts ---
const viewCounts = new Map<string, number>();
let saveViewsTimer: NodeJS.Timeout | null = null;

function loadViewCounts() {
  try {
    if (!fs.existsSync(VIEWS_FILE)) return;
    const raw = fs.readFileSync(VIEWS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, number>;
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        viewCounts.set(k, Math.floor(v));
      }
    }
  } catch {
    // ignore corrupt/missing file on boot
  }
}

function scheduleSaveViewCounts() {
  if (saveViewsTimer) return;
  saveViewsTimer = setTimeout(() => {
    saveViewsTimer = null;
    try {
      const obj = Object.fromEntries(viewCounts.entries());
      writeJsonAtomic(VIEWS_FILE, obj);
    } catch {
      // ignore disk write errors
    }
  }, 300);
}

function incrementViewCount(youtubeId: string): number {
  const next = (viewCounts.get(youtubeId) ?? 0) + 1;
  viewCounts.set(youtubeId, next);
  scheduleSaveViewCounts();
  return next;
}

// --- Self-Hosted VPS Engagement Counts (Likes, Saves, Shares -> data/video-engagement.json) ---
interface VideoEngagementRecord {
  likes: number;
  saves: number;
  shares: number;
}

const engagementCounts = new Map<string, VideoEngagementRecord>();
let saveEngagementTimer: NodeJS.Timeout | null = null;

function loadEngagementCounts() {
  engagementCounts.clear();
  try {
    if (!fs.existsSync(ENGAGEMENT_FILE)) {
      writeJsonAtomic(ENGAGEMENT_FILE, { videos: {} });
      return;
    }
    const raw = JSON.parse(fs.readFileSync(ENGAGEMENT_FILE, 'utf8')) as {
      videos?: Record<string, Partial<VideoEngagementRecord>>;
    };
    const videosObj = raw?.videos && typeof raw.videos === 'object' ? raw.videos : {};
    for (const [k, v] of Object.entries(videosObj)) {
      if (!v || typeof v !== 'object') continue;
      engagementCounts.set(k, {
        likes: Math.max(0, Math.floor(Number(v.likes) || 0)),
        saves: Math.max(0, Math.floor(Number(v.saves) || 0)),
        shares: Math.max(0, Math.floor(Number(v.shares) || 0)),
      });
    }
  } catch {
    // ignore corrupt file
  }
}

function saveEngagementImmediate() {
  try {
    const videos = Object.fromEntries(engagementCounts.entries());
    writeJsonAtomic(ENGAGEMENT_FILE, { videos });
  } catch {
    // ignore disk write error
  }
}

function scheduleSaveEngagement() {
  if (saveEngagementTimer) return;
  saveEngagementTimer = setTimeout(() => {
    saveEngagementTimer = null;
    saveEngagementImmediate();
  }, 300);
}

function applyEngagementAction(
  videoKey: string,
  action: 'like' | 'unlike' | 'save' | 'unsave' | 'share'
): VideoEngagementRecord {
  const current = engagementCounts.get(videoKey) ?? { likes: 0, saves: 0, shares: 0 };
  const next: VideoEngagementRecord = { ...current };
  if (action === 'like') next.likes += 1;
  else if (action === 'unlike') next.likes = Math.max(0, next.likes - 1);
  else if (action === 'save') next.saves += 1;
  else if (action === 'unsave') next.saves = Math.max(0, next.saves - 1);
  else if (action === 'share') next.shares += 1;
  engagementCounts.set(videoKey, next);
  scheduleSaveEngagement();
  return next;
}

const checkEngageRateLimit = createIpRateLimiter(120, 60_000);

function withViewCount<T extends { id?: string; youtubeId: string }>(
  item: T
): T & { viewCount: number; likeCount: number; saveCount: number; shareCount: number } {
  const primaryKey = item.youtubeId || item.id || '';
  const fallbackKey = item.id && item.id !== primaryKey ? item.id : '';
  const viewCount =
    (primaryKey ? viewCounts.get(primaryKey) : undefined) ??
    (fallbackKey ? viewCounts.get(fallbackKey) : undefined) ??
    0;
  const eng =
    (primaryKey ? engagementCounts.get(primaryKey) : undefined) ??
    (fallbackKey ? engagementCounts.get(fallbackKey) : undefined);
  return {
    ...item,
    viewCount,
    likeCount: eng?.likes ?? 0,
    saveCount: eng?.saves ?? 0,
    shareCount: eng?.shares ?? 0,
  };
}

// --- Local Visitor Analytics (Zero-Firebase, GeoIP-Lite, data/analytics.json) ---
type TrafficSourceLabel = 'Google Search' | 'Social Media' | 'Direct' | 'Other Referral';
type DeviceTypeLabel = 'Mobile' | 'Desktop';

interface AnalyticsSessionRecord {
  sessionId: string;
  visitorDate: string;
  startedAt: string;
  lastSeenAt: string;
  durationSeconds: number;
  videosWatched: number;
  source: TrafficSourceLabel;
  referrerHost?: string;
  country: string;
  countryCode: string;
  city: string;
  deviceType: DeviceTypeLabel;
}

interface AnalyticsVideoPlayRecord {
  videoId: string;
  title: string;
  slug: string;
  categoryLabel: string;
  plays: number;
  lastWatchedAt: string;
}

interface AnalyticsStore {
  sessions: AnalyticsSessionRecord[];
  videoPlays: Record<string, AnalyticsVideoPlayRecord>;
}

const MAX_ANALYTICS_SESSIONS = 50_000;
let analyticsStore: AnalyticsStore = { sessions: [], videoPlays: {} };
const analyticsSessionMap = new Map<string, AnalyticsSessionRecord>();
let saveAnalyticsTimer: NodeJS.Timeout | null = null;

const regionDisplayNames = (() => {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {
    return null;
  }
})();

function normalizeIpForGeo(rawIp: string): string {
  let ip = String(rawIp || '').trim();
  if (!ip) return '';
  if (ip.startsWith('::ffff:')) {
    ip = ip.slice(7);
  }
  // Strip IPv4 port if present (e.g., 1.2.3.4:56789)
  const ipv4PortMatch = ip.match(/^(\d{1,3}(?:\.\d{1,3}){3}):\d+$/);
  if (ipv4PortMatch) {
    ip = ipv4PortMatch[1];
  }
  return ip;
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  if (!ip || ip === 'unknown' || ip === '::1' || ip === '0:0:0:0:0:0:0:1') return true;
  if (ip.startsWith('127.') || ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('169.254.')) {
    return true;
  }
  const match172 = ip.match(/^172\.(\d{1,3})\./);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  const lower = ip.toLowerCase();
  if (lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80:')) {
    return true;
  }
  return false;
}

function resolveCountryDisplayName(code: string): string {
  const upper = String(code || '').trim().toUpperCase();
  if (!upper || upper === 'XX' || upper === 'ZZ') return 'Unknown';
  if (upper === 'LOCAL') return 'Localhost / Private';
  try {
    const resolved = regionDisplayNames?.of(upper);
    return resolved || upper;
  } catch {
    return upper;
  }
}

function lookupGeoFromRequest(req: Request): { country: string; countryCode: string; city: string } {
  const cleanIp = normalizeIpForGeo(getClientIp(req));
  const proxyCountryHeader = String(
    req.headers['cf-ipcountry'] ||
      req.headers['x-vercel-ip-country'] ||
      req.headers['x-geoip-country'] ||
      ''
  )
    .trim()
    .toUpperCase();
  const proxyCityHeader = String(
    req.headers['cf-ipcity'] ||
      req.headers['x-vercel-ip-city'] ||
      req.headers['x-geoip-city'] ||
      ''
  ).trim();

  if (cleanIp && !isPrivateOrLoopbackIp(cleanIp)) {
    const geo = geoip.lookup(cleanIp);
    if (geo && geo.country) {
      const code = geo.country.toUpperCase();
      const city = (geo.city || '').trim() || (geo.region ? `${geo.region} Region` : 'Unknown');
      return {
        country: resolveCountryDisplayName(code),
        countryCode: code,
        city: city.slice(0, 80),
      };
    }
  }

  if (proxyCountryHeader && proxyCountryHeader !== 'XX' && proxyCountryHeader !== 'T1' && /^[A-Z]{2}$/.test(proxyCountryHeader)) {
    return {
      country: resolveCountryDisplayName(proxyCountryHeader),
      countryCode: proxyCountryHeader,
      city: (proxyCityHeader || 'Unknown').slice(0, 80),
    };
  }

  if (!cleanIp || isPrivateOrLoopbackIp(cleanIp)) {
    return {
      country: 'Localhost / Private',
      countryCode: 'LOCAL',
      city: 'Local Dev',
    };
  }

  return {
    country: 'Unknown',
    countryCode: 'XX',
    city: 'Unknown',
  };
}

function classifyTrafficSource(
  rawReferrer: unknown,
  requestHostHeader?: string
): { source: TrafficSourceLabel; referrerHost?: string } {
  const refStr = typeof rawReferrer === 'string' ? rawReferrer.trim().slice(0, 500) : '';
  if (!refStr) return { source: 'Direct' };
  try {
    const parsed = new URL(refStr);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    const reqHost = String(requestHostHeader || '')
      .split(':')[0]
      .toLowerCase()
      .replace(/^www\./, '');
    if (!host || (reqHost && host === reqHost)) {
      return { source: 'Direct' };
    }
    if (/(^|\.)google\.[a-z.]+$/.test(host)) {
      return { source: 'Google Search', referrerHost: host.slice(0, 80) };
    }
    if (
      /(^|\.)(facebook\.com|fb\.com|fb\.me|instagram\.com|tiktok\.com|t\.co|twitter\.com|x\.com|youtube\.com|youtu\.be|reddit\.com|pinterest\.com|pin\.it|linkedin\.com|snapchat\.com|threads\.net|whatsapp\.com|telegram\.org|t\.me)$/.test(
        host
      )
    ) {
      return { source: 'Social Media', referrerHost: host.slice(0, 80) };
    }
    return { source: 'Other Referral', referrerHost: host.slice(0, 80) };
  } catch {
    return { source: 'Direct' };
  }
}

function classifyDeviceType(req: Request, clientHint?: unknown): DeviceTypeLabel {
  if (clientHint === 'Mobile' || clientHint === 'Desktop') {
    return clientHint;
  }
  const ua = String(req.headers['user-agent'] || '');
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet/i.test(ua)) {
    return 'Mobile';
  }
  return 'Desktop';
}

function formatDurationTurkish(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins} dk ${secs} sn`;
}

function loadAnalytics() {
  analyticsSessionMap.clear();
  try {
    if (!fs.existsSync(ANALYTICS_FILE)) {
      analyticsStore = { sessions: [], videoPlays: {} };
      writeJsonAtomic(ANALYTICS_FILE, analyticsStore);
      return;
    }
    const raw = JSON.parse(fs.readFileSync(ANALYTICS_FILE, 'utf8')) as Partial<AnalyticsStore>;
    const sessions: AnalyticsSessionRecord[] = [];
    if (Array.isArray(raw?.sessions)) {
      for (const item of raw.sessions.slice(-MAX_ANALYTICS_SESSIONS)) {
        if (!item || typeof item !== 'object') continue;
        const rec = item as Partial<AnalyticsSessionRecord>;
        const sessionId = typeof rec.sessionId === 'string' ? rec.sessionId.trim() : '';
        if (!sessionId || analyticsSessionMap.has(sessionId)) continue;
        const startedAt =
          typeof rec.startedAt === 'string' && !Number.isNaN(Date.parse(rec.startedAt))
            ? rec.startedAt
            : new Date().toISOString();
        const visitorDate =
          typeof rec.visitorDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.visitorDate)
            ? rec.visitorDate
            : startedAt.slice(0, 10);
        const normalized: AnalyticsSessionRecord = {
          sessionId,
          visitorDate,
          startedAt,
          lastSeenAt:
            typeof rec.lastSeenAt === 'string' && !Number.isNaN(Date.parse(rec.lastSeenAt))
              ? rec.lastSeenAt
              : startedAt,
          durationSeconds: Math.max(0, Math.min(86400, Math.round(Number(rec.durationSeconds) || 0))),
          videosWatched: Math.max(0, Math.round(Number(rec.videosWatched) || 0)),
          source:
            rec.source === 'Google Search' ||
            rec.source === 'Social Media' ||
            rec.source === 'Direct' ||
            rec.source === 'Other Referral'
              ? rec.source
              : 'Direct',
          referrerHost: typeof rec.referrerHost === 'string' ? rec.referrerHost.slice(0, 80) : undefined,
          country: typeof rec.country === 'string' && rec.country ? rec.country.slice(0, 80) : 'Unknown',
          countryCode:
            typeof rec.countryCode === 'string' && rec.countryCode ? rec.countryCode.slice(0, 12) : 'XX',
          city: typeof rec.city === 'string' && rec.city ? rec.city.slice(0, 80) : 'Unknown',
          deviceType: rec.deviceType === 'Mobile' ? 'Mobile' : 'Desktop',
        };
        sessions.push(normalized);
        analyticsSessionMap.set(sessionId, normalized);
      }
    }

    const videoPlays: Record<string, AnalyticsVideoPlayRecord> = {};
    if (raw?.videoPlays && typeof raw.videoPlays === 'object') {
      for (const [k, v] of Object.entries(raw.videoPlays)) {
        if (!v || typeof v !== 'object') continue;
        const rec = v as Partial<AnalyticsVideoPlayRecord>;
        const videoId = typeof rec.videoId === 'string' && rec.videoId ? rec.videoId : k;
        videoPlays[k] = {
          videoId,
          title: typeof rec.title === 'string' ? rec.title.slice(0, 200) : videoId,
          slug: typeof rec.slug === 'string' ? rec.slug.slice(0, 120) : '',
          categoryLabel: typeof rec.categoryLabel === 'string' ? rec.categoryLabel.slice(0, 60) : 'Video',
          plays: Math.max(0, Math.round(Number(rec.plays) || 0)),
          lastWatchedAt:
            typeof rec.lastWatchedAt === 'string' && !Number.isNaN(Date.parse(rec.lastWatchedAt))
              ? rec.lastWatchedAt
              : new Date().toISOString(),
        };
      }
    }

    analyticsStore = { sessions, videoPlays };
  } catch {
    analyticsStore = { sessions: [], videoPlays: {} };
  }
}

function saveAnalyticsImmediate() {
  try {
    writeJsonAtomic(ANALYTICS_FILE, analyticsStore);
  } catch {
    // ignore disk write failure
  }
}

function scheduleSaveAnalytics() {
  if (saveAnalyticsTimer) return;
  saveAnalyticsTimer = setTimeout(() => {
    saveAnalyticsTimer = null;
    saveAnalyticsImmediate();
  }, 1200);
}

function ensureAnalyticsSession(
  sessionId: string,
  req: Request,
  referrerInput?: unknown,
  deviceHint?: unknown
): { session: AnalyticsSessionRecord; created: boolean } {
  const existing = analyticsSessionMap.get(sessionId);
  if (existing) {
    return { session: existing, created: false };
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const geo = lookupGeoFromRequest(req);
  const { source, referrerHost } = classifyTrafficSource(
    referrerInput ?? req.headers.referer,
    req.get('host')
  );
  const deviceType = classifyDeviceType(req, deviceHint);

  const createdSession: AnalyticsSessionRecord = {
    sessionId,
    visitorDate: nowIso.slice(0, 10),
    startedAt: nowIso,
    lastSeenAt: nowIso,
    durationSeconds: 0,
    videosWatched: 0,
    source,
    referrerHost,
    country: geo.country,
    countryCode: geo.countryCode,
    city: geo.city,
    deviceType,
  };

  analyticsStore.sessions.push(createdSession);
  analyticsSessionMap.set(sessionId, createdSession);
  if (analyticsStore.sessions.length > MAX_ANALYTICS_SESSIONS) {
    const removed = analyticsStore.sessions.shift();
    if (removed) analyticsSessionMap.delete(removed.sessionId);
  }
  return { session: createdSession, created: true };
}

const checkAnalyticsRateLimit = createIpRateLimiter(120, 60_000);

function slugifyText(input: string, fallback = 'video'): string {
  const cleaned = input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96);
  return cleaned || fallback;
}

function makeUniqueSlug(desired: string, used: Set<string>, fallbackId: string): string {
  const base = slugifyText(desired, `video-${fallbackId.toLowerCase()}`);
  let candidate = base;
  let n = 2;
  while (used.has(candidate)) {
    candidate = `${base}-${n}`;
    n++;
  }
  used.add(candidate);
  return candidate;
}

function sanitizeHttpUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/assets/') || trimmed.startsWith('/')) {
    return trimmed.startsWith('//') ? '' : trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function defaultAdsConfig(): AdsConfig {
  return {
    sidebar: {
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
    },
    inFeedInterval: 4,
    inFeedAds: [],
  };
}

function defaultSiteSettings(): SiteSettings {
  return {
    siteTitle: 'Popaholics TV — US Skincare & Extraction Video Feed',
    metaDescription:
      'Discover curated skincare, blackhead extraction, cyst removal, and relaxing spa videos.',
    footerDisclosure:
      'As an Amazon Associate I earn from qualifying purchases. Content on this site is for informational purposes only and is not medical advice.',
    copyrightText: '© 2026 Popaholics TV. All rights reserved.',
  };
}

let adsConfig: AdsConfig = defaultAdsConfig();
let saveAdsTimer: NodeJS.Timeout | null = null;
let siteSettings: SiteSettings = defaultSiteSettings();

function normalizeSidebarSlot(
  id: SidebarSlotId,
  raw: Partial<SidebarAdConfig> | undefined,
  fallbackLabel: string
): SidebarAdConfig {
  return {
    id,
    label: fallbackLabel,
    mode: raw?.mode === 'html' ? 'html' : 'media',
    htmlCode: typeof raw?.htmlCode === 'string' ? raw.htmlCode.slice(0, 20000) : '',
    mediaUrl: sanitizeHttpUrl(raw?.mediaUrl),
    mediaType: raw?.mediaType === 'video' ? 'video' : 'image',
    targetUrl: sanitizeHttpUrl(raw?.targetUrl),
    active: typeof raw?.active === 'boolean' ? raw.active : true,
    views: typeof raw?.views === 'number' && Number.isFinite(raw.views) && raw.views >= 0 ? Math.floor(raw.views) : 0,
    clicks: typeof raw?.clicks === 'number' && Number.isFinite(raw.clicks) && raw.clicks >= 0 ? Math.floor(raw.clicks) : 0,
  };
}

function normalizeInFeedAd(raw: Partial<InFeedAdItem>, index: number): InFeedAdItem {
  const idRaw = typeof raw.id === 'string' && /^[a-zA-Z0-9_-]{3,60}$/.test(raw.id)
    ? raw.id
    : `infeed-${Date.now()}-${index}`;
  return {
    id: idRaw,
    headline: typeof raw.headline === 'string' ? raw.headline.trim().slice(0, 140) || 'Sponsored Feature' : 'Sponsored Feature',
    ctaLabel: typeof raw.ctaLabel === 'string' && raw.ctaLabel.trim() ? raw.ctaLabel.trim().slice(0, 32) : 'Learn More',
    mode: raw.mode === 'html' ? 'html' : 'media',
    htmlCode: typeof raw.htmlCode === 'string' ? raw.htmlCode.slice(0, 20000) : '',
    mediaUrl: sanitizeHttpUrl(raw.mediaUrl),
    mediaType: raw.mediaType === 'image' ? 'image' : 'video',
    targetUrl: sanitizeHttpUrl(raw.targetUrl),
    active: typeof raw.active === 'boolean' ? raw.active : true,
    views: typeof raw.views === 'number' && Number.isFinite(raw.views) && raw.views >= 0 ? Math.floor(raw.views) : 0,
    clicks: typeof raw.clicks === 'number' && Number.isFinite(raw.clicks) && raw.clicks >= 0 ? Math.floor(raw.clicks) : 0,
  };
}

function loadAdsConfig() {
  const defaults = defaultAdsConfig();
  try {
    if (fs.existsSync(ADS_CONFIG_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(ADS_CONFIG_FILE, 'utf8')) as Partial<AdsConfig>;
      adsConfig = {
        sidebar: {
          left1: normalizeSidebarSlot('left1', parsed.sidebar?.left1, defaults.sidebar.left1.label),
          left2: normalizeSidebarSlot('left2', parsed.sidebar?.left2, defaults.sidebar.left2.label),
          right1: normalizeSidebarSlot('right1', parsed.sidebar?.right1, defaults.sidebar.right1.label),
          right2: normalizeSidebarSlot('right2', parsed.sidebar?.right2, defaults.sidebar.right2.label),
        },
        inFeedInterval: Math.min(30, Math.max(1, Number(parsed.inFeedInterval) || 4)),
        inFeedAds: Array.isArray(parsed.inFeedAds)
          ? parsed.inFeedAds.map((item, idx) => normalizeInFeedAd(item, idx))
          : [],
      };
      return;
    }
  } catch {
    // fallback to defaults
  }
  adsConfig = defaults;
  try {
    writeJsonAtomic(ADS_CONFIG_FILE, adsConfig);
  } catch {
    // ignore
  }
}

function saveAdsConfigImmediate() {
  writeJsonAtomic(ADS_CONFIG_FILE, adsConfig);
}

function scheduleSaveAdsConfig() {
  if (saveAdsTimer) return;
  saveAdsTimer = setTimeout(() => {
    saveAdsTimer = null;
    try {
      saveAdsConfigImmediate();
    } catch {
      // ignore
    }
  }, 500);
}

function loadSiteSettings() {
  const defaults = defaultSiteSettings();
  try {
    if (fs.existsSync(SITE_SETTINGS_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(SITE_SETTINGS_FILE, 'utf8')) as Partial<SiteSettings>;
      siteSettings = {
        siteTitle: typeof parsed.siteTitle === 'string' && parsed.siteTitle.trim() ? parsed.siteTitle.trim().slice(0, 120) : defaults.siteTitle,
        metaDescription: typeof parsed.metaDescription === 'string' && parsed.metaDescription.trim() ? parsed.metaDescription.trim().slice(0, 320) : defaults.metaDescription,
        footerDisclosure: typeof parsed.footerDisclosure === 'string' ? parsed.footerDisclosure.trim().slice(0, 500) : defaults.footerDisclosure,
        copyrightText: typeof parsed.copyrightText === 'string' && parsed.copyrightText.trim() ? parsed.copyrightText.trim().slice(0, 180) : defaults.copyrightText,
      };
      return;
    }
  } catch {
    // fallback
  }
  siteSettings = defaults;
  try {
    writeJsonAtomic(SITE_SETTINGS_FILE, siteSettings);
  } catch {
    // ignore
  }
}

function saveSiteSettings() {
  writeJsonAtomic(SITE_SETTINGS_FILE, siteSettings);
}

let studioYoutubeApiKey = 'AIzaSyB9aBKcug-hk5Xhan0knh_i-EsBopJiJps';

function loadYoutubeApiKey() {
  try {
    if (!fs.existsSync(YOUTUBE_CONFIG_FILE)) {
      studioYoutubeApiKey = 'AIzaSyB9aBKcug-hk5Xhan0knh_i-EsBopJiJps';
      saveYoutubeApiKey(studioYoutubeApiKey);
      return;
    }
    const parsed = JSON.parse(fs.readFileSync(YOUTUBE_CONFIG_FILE, 'utf8')) as {
      youtubeApiKey?: unknown;
    };
    if (typeof parsed.youtubeApiKey === 'string' && parsed.youtubeApiKey.trim()) {
      studioYoutubeApiKey = parsed.youtubeApiKey.trim();
    } else {
      studioYoutubeApiKey = 'AIzaSyB9aBKcug-hk5Xhan0knh_i-EsBopJiJps';
    }
  } catch {
    studioYoutubeApiKey = 'AIzaSyB9aBKcug-hk5Xhan0knh_i-EsBopJiJps';
  }
}

function saveYoutubeApiKey(nextKey: string) {
  studioYoutubeApiKey = nextKey.trim();
  ensureDataDir();
  if (!studioYoutubeApiKey) {
    if (fs.existsSync(YOUTUBE_CONFIG_FILE)) {
      fs.unlinkSync(YOUTUBE_CONFIG_FILE);
    }
    return;
  }
  writeJsonAtomic(YOUTUBE_CONFIG_FILE, { youtubeApiKey: studioYoutubeApiKey });
  try {
    fs.chmodSync(YOUTUBE_CONFIG_FILE, 0o600);
  } catch {
    // ignore on platforms without chmod
  }
}

function getEffectiveYoutubeApiKey(): string {
  const envKey = (process.env.YOUTUBE_API_KEY || '').trim();
  if (envKey) return envKey;
  return studioYoutubeApiKey;
}

function maskApiKey(key: string): string {
  if (!key) return '';
  if (key.length <= 8) return '••••••••';
  return `${key.slice(0, 4)}••••${key.slice(-4)}`;
}

function getYoutubeApiKeyMeta(): {
  youtubeApiKeyConfigured: boolean;
  youtubeApiKeySource: 'env' | 'studio' | 'none';
  youtubeApiKeyMasked: string;
} {
  const envKey = (process.env.YOUTUBE_API_KEY || '').trim();
  if (envKey) {
    return {
      youtubeApiKeyConfigured: true,
      youtubeApiKeySource: 'env',
      youtubeApiKeyMasked: maskApiKey(envKey),
    };
  }
  if (studioYoutubeApiKey) {
    return {
      youtubeApiKeyConfigured: true,
      youtubeApiKeySource: 'studio',
      youtubeApiKeyMasked: maskApiKey(studioYoutubeApiKey),
    };
  }
  return {
    youtubeApiKeyConfigured: false,
    youtubeApiKeySource: 'none',
    youtubeApiKeyMasked: '',
  };
}

// --- Persistent Self-Hosted Catalog ---
let catalogStore: CatalogStore = {
  videos: [],
  shorts: [...STARTER_SHORTS],
};

function normalizeCatalogSlugs(videos: VideoItem[]): { videos: VideoItem[]; changed: boolean } {
  const used = new Set<string>();
  let changed = false;
  const normalized = videos.map((v) => {
    const rawSlug = typeof v.slug === 'string' && v.slug.trim() ? v.slug.trim() : v.title;
    const unique = makeUniqueSlug(rawSlug, used, v.youtubeId);
    if (v.slug !== unique) changed = true;
    return {
      ...v,
      slug: unique,
    };
  });
  return { videos: normalized, changed };
}

function loadCatalog() {
  let rawVideos: VideoItem[] | null = null;
  let catalogVideosCount = -1;
  let shorts: ShortItem[] | null = null;
  let needsVideosSync = false;

  try {
    if (fs.existsSync(CATALOG_FILE)) {
      const raw = fs.readFileSync(CATALOG_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Partial<CatalogStore>;
      if (Array.isArray(parsed.shorts)) {
        shorts = parsed.shorts;
      }
      if (Array.isArray(parsed.videos)) {
        catalogVideosCount = parsed.videos.length;
        if (!fs.existsSync(VIDEOS_FILE)) {
          rawVideos = parsed.videos as VideoItem[];
          needsVideosSync = true;
        }
      }
    }
  } catch {
    // ignore catalog read errors and inspect videos.json / starter fallback
  }

  try {
    if (fs.existsSync(VIDEOS_FILE)) {
      const raw = fs.readFileSync(VIDEOS_FILE, 'utf8');
      const parsed = JSON.parse(raw) as VideoItem[] | { videos?: VideoItem[] };
      if (Array.isArray(parsed)) {
        rawVideos = parsed;
      } else if (parsed && Array.isArray(parsed.videos)) {
        rawVideos = parsed.videos;
      }
    }
  } catch {
    // ignore corrupt videos.json
  }

  if (rawVideos === null) {
    rawVideos = STARTER_VIDEOS.map((v) => ({
      ...v,
      slug: slugifyText(v.title, `video-${v.youtubeId.toLowerCase()}`),
    }));
    needsVideosSync = true;
  }

  const finalShorts = shorts ?? [...STARTER_SHORTS];
  const { videos, changed } = normalizeCatalogSlugs(rawVideos);
  catalogStore = { videos, shorts: finalShorts };

  if (needsVideosSync || changed || catalogVideosCount !== videos.length) {
    try {
      saveCatalog();
    } catch {
      // ignore if readonly
    }
  }
}

function saveCatalog() {
  writeJsonAtomic(VIDEOS_FILE, catalogStore.videos);
  writeJsonAtomic(CATALOG_FILE, catalogStore);
}

function deleteVideoFromStore(rawId: unknown): {
  valid: boolean;
  deleted: boolean;
  deletedId: string;
  totalVideos: number;
} {
  const targetId = typeof rawId === 'string' ? rawId.trim() : '';
  if (!targetId || targetId.length > 160) {
    return { valid: false, deleted: false, deletedId: '', totalVideos: catalogStore.videos.length };
  }
  const beforeCount = catalogStore.videos.length;
  const remaining = catalogStore.videos.filter(
    (v) => v.id !== targetId && v.youtubeId !== targetId
  );
  const deleted = remaining.length < beforeCount;
  if (deleted) {
    catalogStore = {
      ...catalogStore,
      videos: remaining,
    };
    saveCatalog();
  }
  return {
    valid: true,
    deleted,
    deletedId: targetId,
    totalVideos: catalogStore.videos.length,
  };
}

// --- Self-Hosted VPS Comments Store (data/comments.json) ---
const SAFE_COMMENT_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;
let commentsStore: VideoCommentRecord[] = [];

function normalizeCommentVideoId(rawId: unknown): string {
  const cleaned =
    typeof rawId === 'string'
      ? rawId.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128)
      : '';
  return SAFE_COMMENT_ID_REGEX.test(cleaned) ? cleaned : 'video-unknown';
}

function loadComments() {
  try {
    if (!fs.existsSync(COMMENTS_FILE)) {
      commentsStore = [];
      saveComments();
      return;
    }
    const parsed = JSON.parse(fs.readFileSync(COMMENTS_FILE, 'utf8')) as {
      comments?: unknown[];
    };
    if (!Array.isArray(parsed?.comments)) {
      commentsStore = [];
      return;
    }
    const normalized: VideoCommentRecord[] = [];
    for (const raw of parsed.comments) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Record<string, unknown>;
      const id = typeof item.id === 'string' && SAFE_COMMENT_ID_REGEX.test(item.id) ? item.id : '';
      const text = typeof item.text === 'string' ? item.text.trim().slice(0, 800) : '';
      if (!id || !text) continue;
      const isAnonymous = Boolean(item.isAnonymous);
      const authorName =
        isAnonymous || typeof item.authorName !== 'string' || !item.authorName.trim()
          ? 'Anonymous'
          : item.authorName.trim().slice(0, 50);
      normalized.push({
        id,
        videoId: normalizeCommentVideoId(item.videoId),
        authorName,
        isAnonymous,
        text,
        createdAt:
          typeof item.createdAt === 'string' && !Number.isNaN(Date.parse(item.createdAt))
            ? item.createdAt
            : new Date().toISOString(),
      });
    }
    commentsStore = normalized.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    commentsStore = [];
  }
}

function saveComments() {
  writeJsonAtomic(COMMENTS_FILE, {
    comments: commentsStore.slice(0, 10000),
  });
}

// --- Firebase Authentication (Google Sign-In) Admin Verification ---
function getAllowedAdminEmails(): Set<string> {
  const allowed = new Set<string>([PRIMARY_ADMIN_EMAIL.toLowerCase()]);
  const extra = (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  for (const email of extra) {
    allowed.add(email);
  }
  return allowed;
}

interface VerifiedAdminCaller {
  authenticated: boolean;
  authorized: boolean;
  email: string | null;
  reason?: string | null;
}

async function verifyAdminRequest(
  authHeader: string | undefined
): Promise<VerifiedAdminCaller> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return {
      authenticated: false,
      authorized: false,
      email: null,
      reason: null,
    };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return {
      authenticated: false,
      authorized: false,
      email: null,
      reason: 'token_invalid',
    };
  }
  if (!firebaseAdminApp) {
    return {
      authenticated: false,
      authorized: false,
      email: null,
      reason: 'firebase_not_configured',
    };
  }

  try {
    const decoded = await getFirebaseAdminAuth(firebaseAdminApp).verifyIdToken(token);
    const email =
      typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : null;
    if (!email || decoded.email_verified !== true) {
      return {
        authenticated: true,
        authorized: false,
        email,
        reason: 'email_unverified',
      };
    }
    const allowed = getAllowedAdminEmails();
    if (!allowed.has(email)) {
      return {
        authenticated: true,
        authorized: false,
        email,
        reason: 'not_authorized',
      };
    }
    return {
      authenticated: true,
      authorized: true,
      email,
      reason: null,
    };
  } catch (err: unknown) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
    return {
      authenticated: false,
      authorized: false,
      email: null,
      reason: code.includes('expired') ? 'token_expired' : 'token_invalid',
    };
  }
}

async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const caller = await verifyAdminRequest(req.headers.authorization);
  if (!caller.authenticated) {
    res.status(401).json({
      error:
        caller.reason === 'token_expired'
          ? 'Session expired. Please sign in again.'
          : 'Unauthorized',
    });
    return;
  }
  if (!caller.authorized) {
    res.status(403).json({ error: 'Forbidden: account is not an authorized admin.' });
    return;
  }
  next();
}

// --- Text & Category Helpers ---
function classifyVideo(title: string): CategoryKey {
  const lower = title.toLowerCase();
  if (/(cyst|steatocystoma|lipoma|abscess|kist|dilated pore|dpow)/.test(lower)) {
    return 'cysts';
  }
  if (/(sebum|pore|whitehead|filament|comedon)/.test(lower)) {
    return 'pores';
  }
  if (/(blackhead)/.test(lower)) {
    return 'blackheads';
  }
  if (/(sac dep|thuy truong|relaxing|satisfying|spa|massage|loan nguyen|hana)/.test(lower)) {
    return 'spa';
  }
  if (/(acne|pimple|mai ngoc|treatment|infected)/.test(lower)) {
    return 'acne';
  }
  return 'blackheads';
}

function extractHashtags(title: string): string[] {
  const matches = title.match(/#[a-zA-Z0-9_]+/g) || [];
  return matches.slice(0, 4).map((t) => t.replace('#', ''));
}

function cleanVideoTitle(raw: string): string {
  return raw.replace(/\s+#\S+/g, '').trim() || raw.trim() || 'Skincare Extraction Video';
}

function seededShuffle<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  let t = seed >>> 0;
  const rand = () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// --- Strict YouTube Input Parsing & Scraping Helpers ---
function parseYoutubeInput(
  raw: string
): { youtubeId: string; isShortHint: boolean } | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return { youtubeId: trimmed, isShortHint: false };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YT_HOSTS.has(host)) return null;

  if (host === 'youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
    if (/^[a-zA-Z0-9_-]{11}$/.test(seg)) {
      return { youtubeId: seg, isShortHint: false };
    }
    return null;
  }

  const vParam = parsed.searchParams.get('v') || '';
  if (/^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
    return { youtubeId: vParam, isShortHint: false };
  }

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (
    segments.length >= 2 &&
    (segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'live')
  ) {
    const idSeg = segments[1];
    if (/^[a-zA-Z0-9_-]{11}$/.test(idSeg)) {
      return { youtubeId: idSeg, isShortHint: segments[0] === 'shorts' };
    }
  }

  return null;
}

const PLATFORM_DEFAULT_TITLES: Record<VideoPlatform, string> = {
  youtube: 'YouTube Video',
  tiktok: 'TikTok Video',
  instagram: 'Instagram Video',
  facebook: 'Facebook Video',
  twitter: 'X Video Post',
  reddit: 'Reddit Video Post',
  rumble: 'Rumble Video',
  pinterest: 'Pinterest Video Pin',
  twitch: 'Twitch Video',
  vk: 'VK Video',
  vimeo: 'Vimeo Video',
  dailymotion: 'Dailymotion Video',
  direct: 'Direct Video',
  iframe: 'Embedded Video',
};

function isSafeHttpUrlServer(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function extractIframeSrcServer(raw: string): string | null {
  const match = raw.match(/<iframe\b[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  const src = (match?.[1] || match?.[2] || match?.[3] || '').trim();
  if (!src) return null;
  const decoded = src.replace(/&amp;/gi, '&').replace(/&#38;/g, '&');
  const normalized = decoded.startsWith('//') ? `https:${decoded}` : decoded;
  return isSafeHttpUrlServer(normalized) ? normalized : null;
}

interface ParsedUniversalVideoServer {
  platform: VideoPlatform;
  youtubeId: string;
  embedUrl: string;
  sourceUrl: string;
  thumbnailUrl: string;
  isShort: boolean;
}

function parseUniversalVideoUrlServer(rawUrl: string): ParsedUniversalVideoServer | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const candidate = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  if (!isSafeHttpUrlServer(candidate)) return null;

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const pathname = parsed.pathname;
  const segments = pathname.split('/').filter(Boolean);

  // 1. YouTube
  const yt = parseYoutubeInput(parsed.toString());
  if (yt) {
    return {
      platform: 'youtube',
      youtubeId: yt.youtubeId,
      embedUrl: `https://www.youtube.com/embed/${yt.youtubeId}`,
      sourceUrl: yt.isShortHint
        ? `https://www.youtube.com/shorts/${yt.youtubeId}`
        : `https://www.youtube.com/watch?v=${yt.youtubeId}`,
      thumbnailUrl: `https://i.ytimg.com/vi/${yt.youtubeId}/hqdefault.jpg`,
      isShort: yt.isShortHint,
    };
  }

  // 2. Direct Video Files
  if (/\.(mp4|webm|m3u8|mov|ogg)$/i.test(pathname)) {
    return {
      platform: 'direct',
      youtubeId: '',
      embedUrl: parsed.toString(),
      sourceUrl: parsed.toString(),
      thumbnailUrl: '',
      isShort: false,
    };
  }

  // 3. TikTok
  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    const idMatch = pathname.match(/\/(?:video|v|embed\/v2|player\/v1)\/(\d{6,25})/);
    const videoId = idMatch?.[1] || '';
    return {
      platform: 'tiktok',
      youtubeId: '',
      embedUrl: videoId ? `https://www.tiktok.com/embed/v2/${videoId}` : parsed.toString(),
      sourceUrl: parsed.toString(),
      thumbnailUrl: '',
      isShort: true,
    };
  }

  // 4. Instagram
  if (host === 'instagram.com' || host === 'instagr.am') {
    const igMatch = pathname.match(/^\/(reel|reels|p|tv)\/([a-zA-Z0-9_-]{4,40})/);
    if (igMatch) {
      const kind = igMatch[1] === 'reel' || igMatch[1] === 'reels' ? 'reel' : 'p';
      const code = igMatch[2];
      return {
        platform: 'instagram',
        youtubeId: '',
        embedUrl: `https://www.instagram.com/${kind}/${code}/embed/`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: kind === 'reel',
      };
    }
  }

  // 5. Facebook
  if (
    host === 'facebook.com' ||
    host === 'm.facebook.com' ||
    host === 'web.facebook.com' ||
    host === 'fb.watch'
  ) {
    const isPlugin = pathname.startsWith('/plugins/video.php');
    const embedUrl = isPlugin
      ? parsed.toString()
      : `https://www.facebook.com/plugins/video.php?href=${encodeURIComponent(
          parsed.toString()
        )}&show_text=false&autoplay=true`;
    return {
      platform: 'facebook',
      youtubeId: '',
      embedUrl,
      sourceUrl: parsed.toString(),
      thumbnailUrl: '',
      isShort: pathname.includes('/reel/'),
    };
  }

  // 6. Twitter / X
  if (host === 'twitter.com' || host === 'x.com' || host === 'platform.twitter.com') {
    const statusMatch = pathname.match(/\/status(?:es)?\/(\d{6,25})/);
    const qId = parsed.searchParams.get('id');
    const tweetId = statusMatch?.[1] || (qId && /^\d{6,25}$/.test(qId) ? qId : '');
    if (tweetId) {
      return {
        platform: 'twitter',
        youtubeId: '',
        embedUrl: `https://platform.twitter.com/embed/Tweet.html?id=${tweetId}&dnt=true`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
  }

  // 7. Reddit
  if (
    host === 'reddit.com' ||
    host === 'old.reddit.com' ||
    host === 'np.reddit.com' ||
    host === 'redditmedia.com' ||
    host === 'v.redd.it'
  ) {
    let embedUrl = parsed.toString();
    if (host === 'v.redd.it' && segments[0]) {
      embedUrl = `https://www.redditmedia.com/mediaembed/${segments[0]}`;
    } else if (host !== 'redditmedia.com') {
      const cleanPath = pathname.endsWith('/') ? pathname : `${pathname}/`;
      embedUrl = `https://www.redditmedia.com${cleanPath}?ref_source=embed&ref=share&embed=true`;
    }
    return {
      platform: 'reddit',
      youtubeId: '',
      embedUrl,
      sourceUrl: parsed.toString(),
      thumbnailUrl: '',
      isShort: false,
    };
  }

  // 8. Rumble
  if (host === 'rumble.com') {
    const embedMatch = pathname.match(/^\/embed\/([a-zA-Z0-9_-]+)/);
    return {
      platform: 'rumble',
      youtubeId: '',
      embedUrl: embedMatch ? `https://rumble.com/embed/${embedMatch[1]}/` : parsed.toString(),
      sourceUrl: parsed.toString(),
      thumbnailUrl: '',
      isShort: false,
    };
  }

  // 9. Pinterest
  if (host === 'pinterest.com' || /\.pinterest\.[a-z.]{2,}$/.test(host) || host === 'pin.it') {
    const pinMatch = pathname.match(/\/pin\/(\d{6,30})/);
    const qId = parsed.searchParams.get('id');
    const pinId = pinMatch?.[1] || (qId && /^\d{6,30}$/.test(qId) ? qId : '');
    return {
      platform: 'pinterest',
      youtubeId: '',
      embedUrl: pinId
        ? `https://assets.pinterest.com/ext/embed.html?id=${pinId}`
        : parsed.toString(),
      sourceUrl: parsed.toString(),
      thumbnailUrl: '',
      isShort: true,
    };
  }

  // 10. Twitch
  if (host === 'twitch.tv' || host === 'clips.twitch.tv' || host === 'player.twitch.tv') {
    if (host === 'clips.twitch.tv') {
      const clipSlug = parsed.searchParams.get('clip') || segments[0] || '';
      if (clipSlug) {
        return {
          platform: 'twitch',
          youtubeId: '',
          embedUrl: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(clipSlug)}&autoplay=true`,
          sourceUrl: `https://clips.twitch.tv/${clipSlug}`,
          thumbnailUrl: '',
          isShort: false,
        };
      }
    }
    const clipIdx = segments.indexOf('clip');
    if (clipIdx >= 0 && segments[clipIdx + 1]) {
      return {
        platform: 'twitch',
        youtubeId: '',
        embedUrl: `https://clips.twitch.tv/embed?clip=${encodeURIComponent(
          segments[clipIdx + 1]
        )}&autoplay=true`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
    if (segments[0] === 'videos' && segments[1] && /^\d+$/.test(segments[1])) {
      return {
        platform: 'twitch',
        youtubeId: '',
        embedUrl: `https://player.twitch.tv/?video=${segments[1]}&autoplay=true`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
    if (host === 'player.twitch.tv') {
      return {
        platform: 'twitch',
        youtubeId: '',
        embedUrl: parsed.toString(),
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
    if (segments[0]) {
      return {
        platform: 'twitch',
        youtubeId: '',
        embedUrl: `https://player.twitch.tv/?channel=${encodeURIComponent(segments[0])}&autoplay=true`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
  }

  // 11. VK Video
  if (host === 'vk.com' || host === 'vkvideo.ru' || host === 'm.vk.com') {
    if (pathname.startsWith('/video_ext.php')) {
      return {
        platform: 'vk',
        youtubeId: '',
        embedUrl: parsed.toString(),
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
    const zParam = parsed.searchParams.get('z') || '';
    const vkMatch = pathname.match(/video(-?\d+)_(\d+)/) || zParam.match(/video(-?\d+)_(\d+)/);
    if (vkMatch) {
      return {
        platform: 'vk',
        youtubeId: '',
        embedUrl: `https://vk.com/video_ext.php?oid=${vkMatch[1]}&id=${vkMatch[2]}&hd=2&autoplay=1`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
  }

  // 12. Vimeo
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const vimeoMatch = pathname.match(
      /\/(?:video\/|channels\/[^/]+\/|groups\/[^/]+\/videos\/)?(\d{5,15})/
    );
    if (vimeoMatch) {
      return {
        platform: 'vimeo',
        youtubeId: '',
        embedUrl: `https://player.vimeo.com/video/${vimeoMatch[1]}?autoplay=1`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: '',
        isShort: false,
      };
    }
  }

  // 13. Dailymotion
  if (host === 'dailymotion.com' || host === 'dai.ly' || host === 'geo.dailymotion.com') {
    let dmId = '';
    if (host === 'dai.ly' && segments[0]) {
      dmId = segments[0];
    } else {
      const dmMatch = pathname.match(/\/(?:embed\/)?video\/([a-zA-Z0-9]+)/);
      dmId = dmMatch?.[1] || '';
    }
    if (dmId) {
      return {
        platform: 'dailymotion',
        youtubeId: '',
        embedUrl: `https://www.dailymotion.com/embed/video/${dmId}?autoplay=1`,
        sourceUrl: parsed.toString(),
        thumbnailUrl: `https://www.dailymotion.com/thumbnail/video/${dmId}`,
        isShort: false,
      };
    }
  }

  return null;
}

function parseUniversalVideoInputServer(rawInput: string): ParsedUniversalVideoServer | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) {
    return {
      platform: 'youtube',
      youtubeId: trimmed,
      embedUrl: `https://www.youtube.com/embed/${trimmed}`,
      sourceUrl: `https://www.youtube.com/watch?v=${trimmed}`,
      thumbnailUrl: `https://i.ytimg.com/vi/${trimmed}/hqdefault.jpg`,
      isShort: false,
    };
  }

  if (/<iframe\b/i.test(trimmed)) {
    const iframeSrc = extractIframeSrcServer(trimmed);
    if (!iframeSrc) return null;
    const inner = parseUniversalVideoUrlServer(iframeSrc);
    if (inner) return inner;
    return {
      platform: 'iframe',
      youtubeId: '',
      embedUrl: iframeSrc,
      sourceUrl: iframeSrc,
      thumbnailUrl: '',
      isShort: false,
    };
  }

  return parseUniversalVideoUrlServer(trimmed);
}

async function lookupMultiPlatformOembed(parsed: ParsedUniversalVideoServer): Promise<{
  title?: string;
  author?: string;
  thumbnailUrl?: string;
  embedUrl?: string;
}> {
  let endpoint: string | null = null;
  if (parsed.platform === 'vimeo') {
    endpoint = `https://vimeo.com/api/oembed.json?url=${encodeURIComponent(parsed.sourceUrl)}`;
  } else if (parsed.platform === 'tiktok') {
    endpoint = `https://www.tiktok.com/oembed?url=${encodeURIComponent(parsed.sourceUrl)}`;
  } else if (parsed.platform === 'dailymotion') {
    endpoint = `https://www.dailymotion.com/services/oembed?url=${encodeURIComponent(parsed.sourceUrl)}`;
  } else if (parsed.platform === 'rumble') {
    endpoint = `https://rumble.com/api/Media/oembed.json?url=${encodeURIComponent(parsed.sourceUrl)}`;
  }
  if (!endpoint) return {};

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4500);
  try {
    const res = await fetch(endpoint, {
      signal: controller.signal,
      headers: { 'User-Agent': YT_UA },
    });
    if (!res.ok) return {};
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
      html?: string;
      embed_product_id?: string;
    };
    let resolvedEmbed: string | undefined;
    if (parsed.platform === 'rumble' && typeof data.html === 'string') {
      const src = extractIframeSrcServer(data.html);
      if (src && /rumble\.com\/embed\//i.test(src)) {
        resolvedEmbed = src;
      }
    }
    if (parsed.platform === 'tiktok' && typeof data.embed_product_id === 'string' && /^\d+$/.test(data.embed_product_id)) {
      resolvedEmbed = `https://www.tiktok.com/embed/v2/${data.embed_product_id}`;
    }
    const thumb =
      typeof data.thumbnail_url === 'string' && isSafeHttpUrlServer(data.thumbnail_url)
        ? data.thumbnail_url
        : undefined;
    return {
      title: typeof data.title === 'string' ? data.title.trim() : undefined,
      author: typeof data.author_name === 'string' ? data.author_name.trim() : undefined,
      thumbnailUrl: thumb,
      embedUrl: resolvedEmbed,
    };
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

function normalizeChannelPath(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (/^@[a-zA-Z0-9._-]{2,60}$/.test(trimmed)) {
    return `/${trimmed}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://www.youtube.com/${trimmed.replace(/^\/+/, '')}`);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (!ALLOWED_CHANNEL_HOSTS.has(parsed.hostname.toLowerCase())) return null;

  const segments = parsed.pathname.split('/').filter(Boolean);
  if (segments.length === 0) return null;

  if (segments[0].startsWith('@') && /^@[a-zA-Z0-9._-]{2,60}$/.test(segments[0])) {
    return `/${segments[0]}`;
  }

  if (
    segments.length >= 2 &&
    (segments[0] === 'channel' || segments[0] === 'c' || segments[0] === 'user') &&
    /^[a-zA-Z0-9._-]{2,80}$/.test(segments[1])
  ) {
    return `/${segments[0]}/${segments[1]}`;
  }

  return null;
}

// duplicate MatchedChannelInfo placeholder removed below

function parseApproxSubCount(text: string): number {
  const m = text.replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i);
  if (!m) return 0;
  const num = Number(m[1]) || 0;
  const mult = m[2]?.toUpperCase();
  if (mult === 'B') return num * 1_000_000_000;
  if (mult === 'M') return num * 1_000_000;
  if (mult === 'K') return num * 1_000;
  return num;
}

async function resolveChannelMatches(raw: string): Promise<{
  selectedPath: string;
  matchedChannels: MatchedChannelInfo[];
} | null> {
  const trimmed = raw.trim().slice(0, 120);
  if (!trimmed) return null;

  const direct = normalizeChannelPath(trimmed);
  if (direct) {
    return { selectedPath: direct, matchedChannels: [] };
  }

  // Reject arbitrary URLs that are not valid YouTube channel URLs
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('/')) {
    return null;
  }

  if (trimmed.length < 2) return null;

  // Search YouTube filtered to channels (sp=EgIQAg==)
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(trimmed)}&sp=EgIQAg%3D%3D`;
  const html = await fetchYoutubeText(searchUrl, 10000);
  const { data } = parseYoutubePageInit(html);
  if (!data) return null;

  const primary = (
    (data.contents as Record<string, unknown> | undefined)?.twoColumnSearchResultsRenderer as
      | Record<string, unknown>
      | undefined
  )?.primaryContents as Record<string, unknown> | undefined;
  const sections = (primary?.sectionListRenderer as Record<string, unknown> | undefined)?.contents;
  if (!Array.isArray(sections)) return null;

  const queryLower = trimmed.toLowerCase();
  const candidates: Array<MatchedChannelInfo & { score: number }> = [];
  const seenPaths = new Set<string>();

  for (const section of sections) {
    if (!section || typeof section !== 'object') continue;
    const secItems = (section as { itemSectionRenderer?: { contents?: unknown[] } })
      .itemSectionRenderer?.contents;
    if (!Array.isArray(secItems)) continue;

    for (const item of secItems) {
      if (!item || typeof item !== 'object') continue;
      const cr = (item as { channelRenderer?: Record<string, unknown> }).channelRenderer;
      if (!cr) continue;

      const canonical = (
        (cr.navigationEndpoint as Record<string, unknown> | undefined)?.browseEndpoint as
          | Record<string, unknown>
          | undefined
      )?.canonicalBaseUrl;

      let resolvedPath: string | null = null;
      if (typeof canonical === 'string') {
        resolvedPath = normalizeChannelPath(canonical);
      }
      if (!resolvedPath && typeof cr.channelId === 'string' && /^UC[a-zA-Z0-9_-]{10,40}$/.test(cr.channelId)) {
        resolvedPath = normalizeChannelPath(`/channel/${cr.channelId}`);
      }
      if (!resolvedPath || seenPaths.has(resolvedPath)) continue;
      seenPaths.add(resolvedPath);

      const title = extractTextField(cr.title) || resolvedPath.replace(/^\//, '');
      const subA = extractTextField(cr.subscriberCountText);
      const subB = extractTextField(cr.videoCountText);
      const subsRaw = /subscriber/i.test(subB) ? subB : subA;
      const handleRaw = /@/.test(subA) ? subA : resolvedPath.replace(/^\//, '');
      const subCount = parseApproxSubCount(subsRaw);

      const titleLower = title.toLowerCase();
      let score = Math.log10(Math.max(10, subCount)) * 10;
      if (titleLower === queryLower) score += 50;
      else if (titleLower.includes(queryLower)) score += 25;
      if (resolvedPath.toLowerCase().includes(queryLower.replace(/\s+/g, ''))) score += 20;

      const subtitle = [handleRaw, /subscriber/i.test(subsRaw) ? subsRaw : ''].filter(Boolean).join(' · ');
      candidates.push({
        path: resolvedPath,
        title,
        subtitle: subtitle || resolvedPath,
        score,
      });
    }
  }

  if (candidates.length === 0) return null;

  candidates.sort((a, b) => b.score - a.score);
  return {
    selectedPath: candidates[0].path,
    matchedChannels: candidates.slice(0, 6).map(({ path: p, title, subtitle }) => ({
      path: p,
      title,
      subtitle,
    })),
  };
}

async function fetchYoutubeText(url: string, timeoutMs = 10000): Promise<string> {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !ALLOWED_YT_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new Error('Disallowed URL');
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(parsed.toString(), {
      signal: controller.signal,
      headers: {
        'User-Agent': YT_UA,
        'Accept-Language': 'en-US,en;q=0.9',
        Cookie: 'SOCS=CAI',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function lookupYoutubeOembed(
  youtubeId: string,
  isShortHint: boolean,
  overrideCategory?: CategoryKey
): Promise<CandidateItem | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const targetWatch = isShortHint
      ? `https://www.youtube.com/shorts/${youtubeId}`
      : `https://www.youtube.com/watch?v=${youtubeId}`;
    const res = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(targetWatch)}&format=json`,
      {
        signal: controller.signal,
        headers: { 'User-Agent': YT_UA },
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      title?: string;
      author_name?: string;
      thumbnail_url?: string;
    };
    const rawTitle = (data.title || '').trim() || `YouTube Video ${youtubeId}`;
    const title = cleanVideoTitle(rawTitle);
    const category =
      overrideCategory && VALID_CATEGORIES.has(overrideCategory)
        ? overrideCategory
        : classifyVideo(rawTitle);
    const isShort = isShortHint || /#shorts?\b/i.test(rawTitle);
    return {
      youtubeId,
      title,
      channelHint: (data.author_name || '').trim() || 'Skincare Studio',
      thumbnailUrl: `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`,
      category,
      categoryLabel: CATEGORY_LABELS[category],
      isShort,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractTextField(field: unknown): string {
  if (!field || typeof field !== 'object') return '';
  const obj = field as { simpleText?: string; runs?: Array<{ text?: string }> };
  if (typeof obj.simpleText === 'string') return obj.simpleText;
  if (Array.isArray(obj.runs)) {
    return obj.runs.map((r) => r.text || '').join('');
  }
  return '';
}

function extractBalancedJson(source: string, markerRegex: RegExp): Record<string, unknown> | null {
  const m = source.match(markerRegex);
  if (!m || m.index === undefined) return null;
  const start = source.indexOf('{', m.index);
  if (start === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < source.length; i++) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(source.slice(start, i + 1)) as Record<string, unknown>;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function parseYoutubePageInit(html: string): {
  data: Record<string, unknown> | null;
  apiKey: string | null;
  clientVersion: string;
} {
  const dataMatch = html.match(/var ytInitialData\s*=\s*(\{.+?\});\s*(?:<\/script>|var |window)/);
  let data: Record<string, unknown> | null = null;
  if (dataMatch) {
    try {
      data = JSON.parse(dataMatch[1]) as Record<string, unknown>;
    } catch {
      data = null;
    }
  }
  if (!data) {
    data = extractBalancedJson(html, /var ytInitialData\s*=\s*\{/);
  }
  const apiKey = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] || null;
  const clientVersion =
    html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] || '2.20260101.00.00';
  return { data, apiKey, clientVersion };
}

function parseCandidateFromNode(
  node: unknown,
  defaultChannelHint: string,
  forceShort = false
): CandidateItem | null {
  if (!node || typeof node !== 'object') return null;
  const obj = node as Record<string, unknown>;
  const richContent = (obj.richItemRenderer as Record<string, unknown> | undefined)?.content as
    | Record<string, unknown>
    | undefined;

  const vr = (obj.videoRenderer ||
    obj.gridVideoRenderer ||
    richContent?.videoRenderer ||
    richContent?.gridVideoRenderer) as Record<string, unknown> | undefined;

  if (vr && typeof vr.videoId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(vr.videoId)) {
    const youtubeId = vr.videoId;
    const rawTitle = extractTextField(vr.title) || `Video ${youtubeId}`;
    const title = cleanVideoTitle(rawTitle);
    const owner =
      extractTextField(vr.ownerText) ||
      extractTextField(vr.shortBylineText) ||
      defaultChannelHint ||
      'Skincare Studio';
    const durationText = extractTextField(vr.lengthText);
    const navUrl =
      ((vr.navigationEndpoint as Record<string, unknown> | undefined)?.commandMetadata as
        | Record<string, unknown>
        | undefined)?.webCommandMetadata &&
      (((vr.navigationEndpoint as Record<string, unknown>).commandMetadata as Record<string, unknown>)
        .webCommandMetadata as Record<string, unknown>).url;
    const isShort =
      forceShort ||
      (typeof navUrl === 'string' && navUrl.startsWith('/shorts/')) ||
      /#shorts?\b/i.test(rawTitle);
    const category = classifyVideo(rawTitle);
    return {
      youtubeId,
      title,
      channelHint: owner,
      thumbnailUrl: `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`,
      category,
      categoryLabel: CATEGORY_LABELS[category],
      isShort,
      durationText: durationText || undefined,
    };
  }

  const sl = (obj.shortsLockupViewModel || richContent?.shortsLockupViewModel) as
    | Record<string, unknown>
    | undefined;

  if (sl) {
    const tapUrl = (
      (
        (sl.onTap as Record<string, unknown> | undefined)?.innertubeCommand as
          | Record<string, unknown>
          | undefined
      )?.commandMetadata as Record<string, unknown> | undefined
    )?.webCommandMetadata as Record<string, unknown> | undefined;
    const urlStr = typeof tapUrl?.url === 'string' ? tapUrl.url : '';
    const idMatch = urlStr.match(/\/shorts\/([a-zA-Z0-9_-]{11})/);
    const entityMatch =
      typeof sl.entityId === 'string'
        ? sl.entityId.match(/([a-zA-Z0-9_-]{11})$/)
        : null;
    const youtubeId = idMatch?.[1] || entityMatch?.[1] || '';
    if (!/^[a-zA-Z0-9_-]{11}$/.test(youtubeId)) return null;

    const overlayMeta = sl.overlayMetadata as Record<string, unknown> | undefined;
    const primaryText = (overlayMeta?.primaryText as Record<string, unknown> | undefined)?.content;
    const accessText = typeof sl.accessibilityText === 'string' ? sl.accessibilityText.split(',')[0] : '';
    const rawTitle =
      (typeof primaryText === 'string' ? primaryText : '') || accessText || `Short ${youtubeId}`;
    const title = cleanVideoTitle(rawTitle);
    const category = classifyVideo(rawTitle);

    return {
      youtubeId,
      title,
      channelHint: defaultChannelHint || 'Skincare Studio',
      thumbnailUrl: `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`,
      category,
      categoryLabel: CATEGORY_LABELS[category],
      isShort: true,
    };
  }

  const rr = (obj.reelItemRenderer || richContent?.reelItemRenderer) as
    | Record<string, unknown>
    | undefined;
  if (rr && typeof rr.videoId === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(rr.videoId)) {
    const youtubeId = rr.videoId;
    const rawTitle = extractTextField(rr.headline) || `Short ${youtubeId}`;
    const title = cleanVideoTitle(rawTitle);
    const category = classifyVideo(rawTitle);
    return {
      youtubeId,
      title,
      channelHint: defaultChannelHint || 'Skincare Studio',
      thumbnailUrl: `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`,
      category,
      categoryLabel: CATEGORY_LABELS[category],
      isShort: true,
    };
  }

  return null;
}

function getExistingYoutubeIds(): Set<string> {
  const existing = new Set<string>();
  for (const v of catalogStore.videos) existing.add(v.youtubeId);
  for (const s of catalogStore.shorts) existing.add(s.youtubeId);
  return existing;
}

function parseIsoDuration(iso: string | undefined): { text?: string; seconds: number } {
  if (!iso || typeof iso !== 'string') return { seconds: 0 };
  const m = iso.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/i);
  if (!m) return { seconds: 0 };
  const hours = Number(m[1] || 0);
  const mins = Number(m[2] || 0);
  const secs = Number(m[3] || 0);
  const totalSeconds = hours * 3600 + mins * 60 + secs;
  const pad = (n: number) => String(n).padStart(2, '0');
  const text =
    hours > 0
      ? `${hours}:${pad(mins)}:${pad(secs)}`
      : `${mins}:${pad(secs)}`;
  return { text, seconds: totalSeconds };
}

class YouTubeApiV3Error extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function youtubeDataApiFetch<T>(
  endpoint: 'search' | 'channels' | 'playlistItems' | 'videos',
  params: Record<string, string>,
  apiKey: string
): Promise<T> {
  const url = new URL(`https://www.googleapis.com/youtube/v3/${endpoint}`);
  for (const [k, v] of Object.entries(params)) {
    if (v) url.searchParams.set(k, v);
  }
  url.searchParams.set('key', apiKey);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url.toString(), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const data = (await res.json()) as {
      error?: { message?: string; errors?: Array<{ reason?: string; message?: string }> };
    } & T;
    if (!res.ok) {
      const apiMsg =
        data?.error?.errors?.[0]?.message ||
        data?.error?.message ||
        `YouTube API HTTP ${res.status}`;
      throw new YouTubeApiV3Error(res.status, apiMsg.replace(/key=[^&\s]+/gi, 'key=***'));
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

async function enrichVideosWithApiV3(
  videoIds: string[],
  apiKey: string
): Promise<
  Map<
    string,
    {
      title: string;
      description: string;
      publishedAt: string;
      channelTitle: string;
      durationText?: string;
      durationSeconds: number;
    }
  >
> {
  const map = new Map<
    string,
    {
      title: string;
      description: string;
      publishedAt: string;
      channelTitle: string;
      durationText?: string;
      durationSeconds: number;
    }
  >();
  if (videoIds.length === 0) return map;

  for (let i = 0; i < videoIds.length; i += 50) {
    const batch = videoIds.slice(i, i + 50);
    const data = await youtubeDataApiFetch<{
      items?: Array<{
        id?: string;
        snippet?: {
          title?: string;
          description?: string;
          publishedAt?: string;
          channelTitle?: string;
        };
        contentDetails?: { duration?: string };
      }>;
    }>(
      'videos',
      {
        part: 'snippet,contentDetails',
        id: batch.join(','),
        maxResults: '50',
      },
      apiKey
    );

    for (const item of data.items || []) {
      if (!item.id) continue;
      const dur = parseIsoDuration(item.contentDetails?.duration);
      map.set(item.id, {
        title: item.snippet?.title || '',
        description: (item.snippet?.description || '').trim(),
        publishedAt: item.snippet?.publishedAt || '',
        channelTitle: item.snippet?.channelTitle || '',
        durationText: dur.text,
        durationSeconds: dur.seconds,
      });
    }
  }
  return map;
}

async function searchYoutubeApiV3(params: {
  query: string;
  order: 'relevance' | 'viewCount' | 'date';
  targetType: 'auto' | 'video' | 'short';
  pageToken?: string;
  apiKey: string;
}): Promise<{
  items: CandidateItem[];
  nextPageToken: string | null;
  totalResults: number | null;
}> {
  const searchParams: Record<string, string> = {
    part: 'snippet',
    type: 'video',
    q: params.query,
    order: params.order,
    maxResults: '50',
  };
  if (params.targetType === 'short') {
    searchParams.videoDuration = 'short';
  }
  if (params.pageToken) {
    searchParams.pageToken = params.pageToken;
  }

  const data = await youtubeDataApiFetch<{
    nextPageToken?: string;
    pageInfo?: { totalResults?: number };
    items?: Array<{
      id?: { videoId?: string };
      snippet?: {
        title?: string;
        description?: string;
        publishedAt?: string;
        channelTitle?: string;
      };
    }>;
  }>('search', searchParams, params.apiKey);

  const rawItems = data.items || [];
  const ids = rawItems
    .map((it) => it.id?.videoId || '')
    .filter((id) => /^[a-zA-Z0-9_-]{11}$/.test(id));
  const enriched = await enrichVideosWithApiV3(ids, params.apiKey);
  const existing = getExistingYoutubeIds();
  const seen = new Set<string>();
  const candidates: CandidateItem[] = [];

  for (const raw of rawItems) {
    const ytId = raw.id?.videoId || '';
    if (!/^[a-zA-Z0-9_-]{11}$/.test(ytId) || seen.has(ytId)) continue;
    seen.add(ytId);
    const meta = enriched.get(ytId);
    const rawTitle = meta?.title || raw.snippet?.title || `Video ${ytId}`;
    const title = cleanVideoTitle(rawTitle);
    const description = (meta?.description || raw.snippet?.description || '').slice(0, 500);
    const publishedAt = meta?.publishedAt || raw.snippet?.publishedAt || new Date().toISOString();
    const channelHint = meta?.channelTitle || raw.snippet?.channelTitle || 'YouTube';
    const isShortDetected =
      params.targetType === 'short'
        ? true
        : params.targetType === 'video'
          ? false
          : /#shorts?\b/i.test(rawTitle) || (meta?.durationSeconds ? meta.durationSeconds <= 60 : false);
    const category = classifyVideo(`${title} ${description}`);

    candidates.push({
      youtubeId: ytId,
      title,
      description: description || undefined,
      publishedAt,
      channelHint,
      thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      category,
      categoryLabel: CATEGORY_LABELS[category],
      isShort: isShortDetected,
      durationText: meta?.durationText,
      alreadyInApp: existing.has(ytId),
    });
  }

  return {
    items: candidates,
    nextPageToken: data.nextPageToken || null,
    totalResults: typeof data.pageInfo?.totalResults === 'number' ? data.pageInfo.totalResults : null,
  };
}

function parseChannelLookupHint(raw: string): {
  channelId?: string;
  handle?: string;
  username?: string;
  query: string;
} {
  const trimmed = raw.trim();
  if (/^UC[a-zA-Z0-9_-]{20,30}$/.test(trimmed)) {
    return { channelId: trimmed, query: trimmed };
  }
  if (/^@[a-zA-Z0-9._-]{2,60}$/.test(trimmed)) {
    return { handle: trimmed, query: trimmed };
  }
  try {
    const u = new URL(trimmed.startsWith('http') ? trimmed : `https://www.youtube.com/${trimmed.replace(/^\/+/, '')}`);
    if (ALLOWED_CHANNEL_HOSTS.has(u.hostname.toLowerCase())) {
      const segs = u.pathname.split('/').filter(Boolean);
      if (segs[0] === 'channel' && segs[1] && /^UC[a-zA-Z0-9_-]{20,30}$/.test(segs[1])) {
        return { channelId: segs[1], query: trimmed };
      }
      if (segs[0]?.startsWith('@')) {
        return { handle: segs[0], query: trimmed };
      }
      if (segs[0] === 'user' && segs[1]) {
        return { username: segs[1], query: segs[1] };
      }
      if (segs[0] === 'c' && segs[1]) {
        return { query: segs[1] };
      }
    }
  } catch {
    // treat as plain query
  }
  return { query: trimmed };
}

async function fetchYoutubeChannelApiV3(params: {
  channelInput: string;
  mode: 'videos' | 'shorts' | 'both';
  pageToken?: string;
  uploadsPlaylistId?: string;
  channelNameOverride?: string;
  apiKey: string;
}): Promise<{
  channelName: string;
  channelId: string;
  uploadsPlaylistId: string;
  resolvedPath: string;
  matchedChannels: MatchedChannelInfo[];
  items: CandidateItem[];
  nextPageToken: string | null;
  totalResults: number | null;
}> {
  let channelId = '';
  let uploadsPlaylistId =
    params.uploadsPlaylistId && /^[a-zA-Z0-9_-]{10,60}$/.test(params.uploadsPlaylistId)
      ? params.uploadsPlaylistId
      : '';
  let channelName = params.channelNameOverride || params.channelInput;
  let resolvedPath = '';
  let matchedChannels: MatchedChannelInfo[] = [];

  type ChannelApiItem = {
    id?: string;
    snippet?: { title?: string; customUrl?: string };
    contentDetails?: { relatedPlaylists?: { uploads?: string } };
    statistics?: { videoCount?: string };
  };

  if (!uploadsPlaylistId) {
    const hint = parseChannelLookupHint(params.channelInput);
    let channelItems: ChannelApiItem[] = [];

    if (hint.channelId) {
      const res = await youtubeDataApiFetch<{ items?: ChannelApiItem[] }>(
        'channels',
        { part: 'snippet,contentDetails,statistics', id: hint.channelId },
        params.apiKey
      );
      channelItems = res.items || [];
    } else if (hint.handle) {
      const res = await youtubeDataApiFetch<{ items?: ChannelApiItem[] }>(
        'channels',
        { part: 'snippet,contentDetails,statistics', forHandle: hint.handle },
        params.apiKey
      );
      channelItems = res.items || [];
    } else if (hint.username) {
      const res = await youtubeDataApiFetch<{ items?: ChannelApiItem[] }>(
        'channels',
        { part: 'snippet,contentDetails,statistics', forUsername: hint.username },
        params.apiKey
      );
      channelItems = res.items || [];
    }

    if (channelItems.length === 0) {
      const searchCh = await youtubeDataApiFetch<{
        items?: Array<{ id?: { channelId?: string } }>;
      }>(
        'search',
        { part: 'snippet', type: 'channel', q: hint.query, maxResults: '6' },
        params.apiKey
      );
      const foundIds = (searchCh.items || [])
        .map((c) => c.id?.channelId || '')
        .filter(Boolean);
      if (foundIds.length > 0) {
        const res = await youtubeDataApiFetch<{ items?: ChannelApiItem[] }>(
          'channels',
          { part: 'snippet,contentDetails,statistics', id: foundIds.join(',') },
          params.apiKey
        );
        channelItems = res.items || [];
      }
    }

    const validChannels = channelItems.filter(
      (c) => c.id && c.contentDetails?.relatedPlaylists?.uploads
    );
    if (validChannels.length === 0) {
      throw new Error('CHANNEL_NOT_FOUND');
    }

    matchedChannels = validChannels.map((c) => ({
      path: c.id!,
      channelId: c.id!,
      uploadsPlaylistId: c.contentDetails!.relatedPlaylists!.uploads!,
      title: c.snippet?.title || c.id!,
      subtitle: [
        c.snippet?.customUrl,
        c.statistics?.videoCount ? `${Number(c.statistics.videoCount).toLocaleString('en-US')} videos` : '',
      ]
        .filter(Boolean)
        .join(' · '),
    }));

    const chosen = validChannels[0];
    channelId = chosen.id!;
    uploadsPlaylistId = chosen.contentDetails!.relatedPlaylists!.uploads!;
    channelName = chosen.snippet?.title || channelName;
    resolvedPath = chosen.snippet?.customUrl || `/channel/${channelId}`;
  }

  const plParams: Record<string, string> = {
    part: 'snippet,contentDetails',
    playlistId: uploadsPlaylistId,
    maxResults: '50',
  };
  if (params.pageToken) {
    plParams.pageToken = params.pageToken;
  }

  const plData = await youtubeDataApiFetch<{
    nextPageToken?: string;
    pageInfo?: { totalResults?: number };
    items?: Array<{
      snippet?: {
        title?: string;
        description?: string;
        publishedAt?: string;
        channelTitle?: string;
        resourceId?: { videoId?: string };
      };
      contentDetails?: { videoId?: string; videoPublishedAt?: string };
    }>;
  }>('playlistItems', plParams, params.apiKey);

  const rawItems = plData.items || [];
  const ids = rawItems
    .map((it) => it.contentDetails?.videoId || it.snippet?.resourceId?.videoId || '')
    .filter((id) => /^[a-zA-Z0-9_-]{11}$/.test(id));
  const enriched = await enrichVideosWithApiV3(ids, params.apiKey);
  const existing = getExistingYoutubeIds();
  const seen = new Set<string>();
  const items: CandidateItem[] = [];

  for (const raw of rawItems) {
    const ytId = raw.contentDetails?.videoId || raw.snippet?.resourceId?.videoId || '';
    if (!/^[a-zA-Z0-9_-]{11}$/.test(ytId) || seen.has(ytId)) continue;
    seen.add(ytId);

    const meta = enriched.get(ytId);
    const rawTitle = meta?.title || raw.snippet?.title || `Video ${ytId}`;
    if (rawTitle === 'Private video' || rawTitle === 'Deleted video') continue;

    const title = cleanVideoTitle(rawTitle);
    const description = (meta?.description || raw.snippet?.description || '').slice(0, 500);
    const publishedAt =
      meta?.publishedAt ||
      raw.contentDetails?.videoPublishedAt ||
      raw.snippet?.publishedAt ||
      new Date().toISOString();
    const isShort =
      /#shorts?\b/i.test(rawTitle) || (meta?.durationSeconds ? meta.durationSeconds > 0 && meta.durationSeconds <= 60 : false);

    if (params.mode === 'videos' && isShort) continue;
    if (params.mode === 'shorts' && !isShort) continue;

    const category = classifyVideo(`${title} ${description}`);
    items.push({
      youtubeId: ytId,
      title,
      description: description || undefined,
      publishedAt,
      channelHint: meta?.channelTitle || raw.snippet?.channelTitle || channelName,
      thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
      category,
      categoryLabel: CATEGORY_LABELS[category],
      isShort,
      durationText: meta?.durationText,
      alreadyInApp: existing.has(ytId),
    });
  }

  return {
    channelName,
    channelId,
    uploadsPlaylistId,
    resolvedPath: resolvedPath || uploadsPlaylistId,
    matchedChannels,
    items,
    nextPageToken: plData.nextPageToken || null,
    totalResults: typeof plData.pageInfo?.totalResults === 'number' ? plData.pageInfo.totalResults : null,
  };
}

async function searchYoutube(
  query: string,
  limit = 50,
  targetType: 'auto' | 'video' | 'short' = 'auto',
  order: 'relevance' | 'viewCount' | 'date' = 'relevance',
  pageToken?: string
): Promise<{
  items: CandidateItem[];
  nextPageToken: string | null;
  totalResults: number | null;
}> {
  const effectiveQuery =
    targetType === 'short' && !/\bshorts\b/i.test(query) ? `${query} #shorts` : query;
  const spMap: Record<string, string> = {
    relevance: '',
    viewCount: 'CAM%3D',
    date: 'CAI%3D',
  };
  const spSuffix = spMap[order] ? `&sp=${spMap[order]}` : '';
  const url = `https://www.youtube.com/results?search_query=${encodeURIComponent(effectiveQuery)}${spSuffix}`;

  const html = await fetchYoutubeText(url, 10000);
  const { data, apiKey, clientVersion } = parseYoutubePageInit(html);
  if (!data) return { items: [], nextPageToken: null, totalResults: null };

  const results: CandidateItem[] = [];
  const seen = new Set<string>();
  const existing = getExistingYoutubeIds();

  const collectFromSectionContents = (contents: unknown[]): string | null => {
    let contToken: string | null = null;
    for (const entry of contents) {
      if (!entry || typeof entry !== 'object') continue;
      const eObj = entry as Record<string, unknown>;
      if (eObj.continuationItemRenderer) {
        const tok = (
          (eObj.continuationItemRenderer as Record<string, unknown>).continuationEndpoint as
            | Record<string, unknown>
            | undefined
        )?.continuationCommand as Record<string, unknown> | undefined;
        if (typeof tok?.token === 'string') contToken = tok.token;
        continue;
      }

      const secItems = (eObj.itemSectionRenderer as Record<string, unknown> | undefined)?.contents;
      if (!Array.isArray(secItems)) continue;
      for (const item of secItems) {
        if (!item || typeof item !== 'object') continue;
        const itObj = item as Record<string, unknown>;
        if (itObj.reelShelfRenderer && Array.isArray((itObj.reelShelfRenderer as Record<string, unknown>).items)) {
          const shelfItems = (itObj.reelShelfRenderer as Record<string, unknown>).items as unknown[];
          for (const si of shelfItems) {
            const parsed = parseCandidateFromNode(si, 'YouTube Shorts', true);
            if (parsed && !seen.has(parsed.youtubeId)) {
              seen.add(parsed.youtubeId);
              results.push({
                ...parsed,
                isShort: targetType === 'video' ? false : targetType === 'short' ? true : parsed.isShort,
                alreadyInApp: existing.has(parsed.youtubeId),
              });
            }
          }
          continue;
        }
        const parsed = parseCandidateFromNode(item, 'YouTube');
        if (parsed && !seen.has(parsed.youtubeId)) {
          seen.add(parsed.youtubeId);
          results.push({
            ...parsed,
            isShort: targetType === 'video' ? false : targetType === 'short' ? true : parsed.isShort,
            alreadyInApp: existing.has(parsed.youtubeId),
          });
        }
      }
    }
    return contToken;
  };

  let nextToken: string | null = null;
  if (pageToken && apiKey) {
    nextToken = pageToken;
  } else {
    const primary = (
      (data.contents as Record<string, unknown> | undefined)?.twoColumnSearchResultsRenderer as
        | Record<string, unknown>
        | undefined
    )?.primaryContents as Record<string, unknown> | undefined;
    const sections = (primary?.sectionListRenderer as Record<string, unknown> | undefined)?.contents;
    nextToken = Array.isArray(sections) ? collectFromSectionContents(sections) : null;
  }

  let rounds = 0;
  const maxRounds = pageToken ? 2 : 3;
  while (nextToken && apiKey && results.length < limit && rounds < maxRounds) {
    rounds++;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const nextRes = await fetch(
        `https://www.youtube.com/youtubei/v1/search?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': YT_UA,
            'Accept-Language': 'en-US,en;q=0.9',
            Cookie: 'SOCS=CAI',
          },
          body: JSON.stringify({
            context: {
              client: { clientName: 'WEB', clientVersion, hl: 'en', gl: 'US' },
            },
            continuation: nextToken,
          }),
        }
      );
      clearTimeout(timer);
      if (!nextRes.ok) break;
      const nextJson = (await nextRes.json()) as {
        onResponseReceivedCommands?: Array<{
          appendContinuationItemsAction?: { continuationItems?: unknown[] };
        }>;
      };
      const items =
        nextJson.onResponseReceivedCommands?.[0]?.appendContinuationItemsAction?.continuationItems;
      if (!Array.isArray(items) || items.length === 0) {
        nextToken = null;
        break;
      }
      nextToken = collectFromSectionContents(items);
    } catch {
      break;
    }
  }

  return {
    items: results.slice(0, limit),
    nextPageToken: nextToken,
    totalResults: null,
  };
}

function extractContinuationTokenFromRenderer(renderer: Record<string, unknown>): string | null {
  const directTok = (
    renderer.continuationEndpoint as { continuationCommand?: { token?: string } } | undefined
  )?.continuationCommand?.token;
  if (typeof directTok === 'string' && directTok) return directTok;

  const btnTok = (
    (renderer.button as { buttonRenderer?: { command?: { continuationCommand?: { token?: string } } } } | undefined)
      ?.buttonRenderer?.command
  )?.continuationCommand?.token;
  if (typeof btnTok === 'string' && btnTok) return btnTok;

  return null;
}

async function fetchYoutubeChannel(
  channelInput: string,
  mode: 'videos' | 'shorts' | 'both',
  maxItems = 50,
  pageToken?: string
): Promise<{
  channelName: string;
  resolvedPath: string;
  matchedChannels: MatchedChannelInfo[];
  items: CandidateItem[];
  nextPageToken: string | null;
  totalResults: number | null;
}> {
  const resolved = await resolveChannelMatches(channelInput);
  if (!resolved) {
    throw new Error('CHANNEL_NOT_FOUND');
  }
  const { selectedPath: channelPath, matchedChannels } = resolved;

  const cappedMax = Math.min(100, Math.max(20, maxItems));
  const tabsToFetch: Array<'videos' | 'shorts' | 'streams'> =
    pageToken
      ? [mode === 'shorts' ? 'shorts' : 'videos']
      : mode === 'both'
        ? ['videos', 'shorts', 'streams']
        : mode === 'videos'
          ? ['videos', 'streams']
          : ['shorts'];

  let channelName = channelPath.replace(/^\//, '');
  const allItems: CandidateItem[] = [];
  const seen = new Set<string>();
  const existing = getExistingYoutubeIds();
  let finalNextToken: string | null = null;

  for (const tabKind of tabsToFetch) {
    if (allItems.length >= cappedMax) break;
    const forceShort = tabKind === 'shorts';
    const tabUrl = `https://www.youtube.com${channelPath}/${tabKind}`;

    let html = '';
    try {
      html = await fetchYoutubeText(tabUrl, 10000);
    } catch {
      continue;
    }

    const { data, apiKey, clientVersion } = parseYoutubePageInit(html);
    if (!data) continue;

    const metaTitle = (
      (data.metadata as Record<string, unknown> | undefined)?.channelMetadataRenderer as
        | Record<string, unknown>
        | undefined
    )?.title;
    if (typeof metaTitle === 'string' && metaTitle.trim()) {
      channelName = metaTitle.trim();
    }

    const tabs = (
      (data.contents as Record<string, unknown> | undefined)?.twoColumnBrowseResultsRenderer as
        | Record<string, unknown>
        | undefined
    )?.tabs as
      | Array<{
          tabRenderer?: {
            title?: string;
            selected?: boolean;
            content?: {
              richGridRenderer?: { contents?: unknown[] };
              sectionListRenderer?: { contents?: unknown[] };
            };
          };
        }>
      | undefined;

    const activeTab = Array.isArray(tabs)
      ? tabs.find((t) => t.tabRenderer?.selected) || tabs[0]
      : undefined;

    const selectedTitle = (activeTab?.tabRenderer?.title || '').toLowerCase();
    if (
      (tabKind === 'videos' && selectedTitle === 'home' && allItems.length > 0) ||
      (tabKind === 'streams' && selectedTitle === 'home') ||
      (tabKind === 'shorts' && selectedTitle === 'home')
    ) {
      continue;
    }

    const pushParsed = (node: unknown) => {
      if (allItems.length >= cappedMax) return;
      const parsed = parseCandidateFromNode(node, channelName, forceShort);
      if (parsed && !seen.has(parsed.youtubeId)) {
        seen.add(parsed.youtubeId);
        allItems.push({
          ...parsed,
          alreadyInApp: existing.has(parsed.youtubeId),
        });
      }
    };

    const extractGridAndToken = (grid: unknown[]): string | null => {
      let token: string | null = null;
      for (const item of grid) {
        if (!item || typeof item !== 'object') continue;
        const obj = item as Record<string, unknown>;
        if (obj.continuationItemRenderer) {
          const tok = extractContinuationTokenFromRenderer(
            obj.continuationItemRenderer as Record<string, unknown>
          );
          if (tok) token = tok;
          continue;
        }
        if (obj.richSectionRenderer) {
          const rsContent = (obj.richSectionRenderer as { content?: Record<string, unknown> }).content;
          const shelfItems =
            (rsContent?.richShelfRenderer as { contents?: unknown[] } | undefined)?.contents ||
            (rsContent?.shelfRenderer as { content?: { horizontalListRenderer?: { items?: unknown[] }; expandedShelfContentsRenderer?: { items?: unknown[] } } } | undefined)?.content?.horizontalListRenderer?.items ||
            (rsContent?.shelfRenderer as { content?: { expandedShelfContentsRenderer?: { items?: unknown[] } } } | undefined)?.content?.expandedShelfContentsRenderer?.items;
          if (Array.isArray(shelfItems)) {
            for (const sub of shelfItems) pushParsed(sub);
          }
          continue;
        }
        if (obj.itemSectionRenderer) {
          const secContents = (obj.itemSectionRenderer as { contents?: unknown[] }).contents;
          if (Array.isArray(secContents)) {
            for (const sc of secContents) {
              if (!sc || typeof sc !== 'object') continue;
              const scObj = sc as Record<string, unknown>;
              const nestedItems =
                (scObj.gridRenderer as { items?: unknown[] } | undefined)?.items ||
                (scObj.shelfRenderer as { content?: { horizontalListRenderer?: { items?: unknown[] }; expandedShelfContentsRenderer?: { items?: unknown[] } } } | undefined)?.content?.horizontalListRenderer?.items ||
                (scObj.shelfRenderer as { content?: { expandedShelfContentsRenderer?: { items?: unknown[] } } } | undefined)?.content?.expandedShelfContentsRenderer?.items;
              if (Array.isArray(nestedItems)) {
                for (const ni of nestedItems) pushParsed(ni);
              } else {
                pushParsed(sc);
              }
            }
          }
          continue;
        }
        pushParsed(item);
        if (allItems.length >= cappedMax) break;
      }
      return token;
    };

    let nextToken: string | null = null;
    if (pageToken && apiKey) {
      nextToken = pageToken;
    } else {
      const gridContents =
        activeTab?.tabRenderer?.content?.richGridRenderer?.contents ||
        activeTab?.tabRenderer?.content?.sectionListRenderer?.contents;
      nextToken = Array.isArray(gridContents) ? extractGridAndToken(gridContents) : null;
    }

    let rounds = 0;
    const maxRounds = pageToken ? 2 : 3;
    while (nextToken && apiKey && allItems.length < cappedMax && rounds < maxRounds) {
      rounds++;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const nextRes = await fetch(
          `https://www.youtube.com/youtubei/v1/browse?key=${encodeURIComponent(apiKey)}`,
          {
            method: 'POST',
            signal: controller.signal,
            headers: {
              'Content-Type': 'application/json',
              'User-Agent': YT_UA,
              'Accept-Language': 'en-US,en;q=0.9',
              Cookie: 'SOCS=CAI',
            },
            body: JSON.stringify({
              context: {
                client: { clientName: 'WEB', clientVersion, hl: 'en', gl: 'US' },
              },
              continuation: nextToken,
            }),
          }
        );
        clearTimeout(timer);
        if (!nextRes.ok) break;
        const nextJson = (await nextRes.json()) as {
          onResponseReceivedActions?: Array<{
            appendContinuationItemsAction?: { continuationItems?: unknown[] };
            reloadContinuationItemsCommand?: { continuationItems?: unknown[] };
          }>;
          onResponseReceivedEndpoints?: Array<{
            appendContinuationItemsAction?: { continuationItems?: unknown[] };
            reloadContinuationItemsCommand?: { continuationItems?: unknown[] };
          }>;
        };
        const actions = [
          ...(nextJson.onResponseReceivedActions || []),
          ...(nextJson.onResponseReceivedEndpoints || []),
        ];
        const items: unknown[] = [];
        for (const act of actions) {
          const list =
            act.appendContinuationItemsAction?.continuationItems ||
            act.reloadContinuationItemsCommand?.continuationItems;
          if (Array.isArray(list)) items.push(...list);
        }
        if (items.length === 0) {
          nextToken = null;
          break;
        }
        nextToken = extractGridAndToken(items);
      } catch {
        break;
      }
    }

    if (tabKind === 'videos' || (!finalNextToken && nextToken)) {
      finalNextToken = nextToken;
    }
  }

  return {
    channelName,
    resolvedPath: channelPath,
    matchedChannels,
    items: allItems.slice(0, cappedMax),
    nextPageToken: finalNextToken,
    totalResults: null,
  };
}

function diversifyShuffledOrder<T extends { category: string; channelHint: string }>(items: T[]): T[] {
  if (items.length <= 2) return items;
  const arr = [...items];
  for (let i = 1; i < arr.length; i++) {
    const prev = arr[i - 1];
    const curr = arr[i];
    const sameCat = curr.category === prev.category;
    const sameChannel =
      Boolean(curr.channelHint) &&
      Boolean(prev.channelHint) &&
      curr.channelHint.toLowerCase() === prev.channelHint.toLowerCase();
    if (!sameCat && !sameChannel) continue;

    const maxLookahead = Math.min(arr.length - 1, i + 12);
    let swapIdx = -1;
    for (let j = i + 1; j <= maxLookahead; j++) {
      const cand = arr[j];
      const candSameCat = cand.category === prev.category;
      const candSameChannel =
        Boolean(cand.channelHint) &&
        Boolean(prev.channelHint) &&
        cand.channelHint.toLowerCase() === prev.channelHint.toLowerCase();
      if (!candSameCat && !candSameChannel) {
        swapIdx = j;
        break;
      }
      if (swapIdx === -1 && !candSameChannel) {
        swapIdx = j;
      }
    }
    if (swapIdx !== -1) {
      [arr[i], arr[swapIdx]] = [arr[swapIdx], arr[i]];
    }
  }
  return arr;
}

function getLiveVideos(page: number, perPage: number, search: string, category: string, seed = 0) {
  let filtered = [...catalogStore.videos];

  if (category && category !== 'all' && category !== 'for-you') {
    filtered = filtered.filter((v) => v.category === category);
  }
  if (search) {
    const q = search.toLowerCase();
    filtered = filtered.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.channelHint.toLowerCase().includes(q) ||
        v.categoryLabel.toLowerCase().includes(q) ||
        (v.description || '').toLowerCase().includes(q) ||
        v.tags.some((t) => t.toLowerCase().includes(q))
    );
  }

  const pinned = filtered.filter((v) => v.pinned);
  const regular = filtered.filter((v) => !v.pinned);
  const effectiveSeed = seed > 0 ? seed : Math.floor(Math.random() * 1_000_000_000) + 1;
  const shuffledRegular = diversifyShuffledOrder(seededShuffle(regular, effectiveSeed));
  const ordered = [...pinned, ...shuffledRegular];

  const start = (page - 1) * perPage;
  const pageVideos = ordered.slice(start, start + perPage);

  return {
    videos: pageVideos.map(withViewCount),
    page,
    totalPages: Math.max(1, Math.ceil(ordered.length / perPage)),
    totalItems: ordered.length,
    seed: effectiveSeed,
    source: 'live' as const,
  };
}

function getLiveShorts(seed = 0) {
  const effectiveSeed = seed > 0 ? seed : Math.floor(Math.random() * 1_000_000_000) + 1;
  const list = seededShuffle(catalogStore.shorts, effectiveSeed);
  return {
    shorts: list.map(withViewCount),
    seed: effectiveSeed,
    source: 'live' as const,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeHtmlAttr(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function getPublicOrigin(req: Request): string {
  const configured = (process.env.APP_URL || '').trim();
  if (configured && /^https?:\/\//i.test(configured) && !configured.includes('MY_APP_URL')) {
    return configured.replace(/\/+$/, '');
  }
  const proto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() || req.protocol || 'https';
  const host = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() || req.get('host') || 'localhost:3000';
  return `${proto}://${host}`;
}

function extractYoutubeIdFromAnyText(text: string): string | null {
  if (!text) return null;
  const direct = parseYoutubeInput(text);
  if (direct) return direct.youtubeId;
  const regexes = [
    /(?:youtube\.com\/(?:embed\/|watch\?v=|shorts\/|v\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i,
    /[?&]v=([a-zA-Z0-9_-]{11})/i,
  ];
  for (const rx of regexes) {
    const m = text.match(rx);
    if (m?.[1] && /^[a-zA-Z0-9_-]{11}$/.test(m[1])) return m[1];
  }
  return null;
}

function stripCdataAndHtml(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseWordPressXmlItems(xmlText: string): Array<{
  title: string;
  slug: string;
  youtubeId: string;
  description: string;
  category: CategoryKey;
  publishedAt: string;
  tags: string[];
}> {
  const parsed: Array<{
    title: string;
    slug: string;
    youtubeId: string;
    description: string;
    category: CategoryKey;
    publishedAt: string;
    tags: string[];
  }> = [];
  const itemMatches = xmlText.match(/<item\b[\s\S]*?<\/item>/gi) || [];

  for (const itemXml of itemMatches.slice(0, 2000)) {
    const getTag = (tag: string) => {
      const m = itemXml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i'));
      return m ? m[1] : '';
    };
    const rawTitle = stripCdataAndHtml(getTag('title'));
    const rawPostName = stripCdataAndHtml(getTag('wp:post_name'));
    const rawLink = stripCdataAndHtml(getTag('link'));
    const rawContent = getTag('content:encoded') || getTag('description');
    const rawExcerpt = stripCdataAndHtml(getTag('excerpt:encoded') || getTag('description'));
    const rawDate = stripCdataAndHtml(getTag('wp:post_date_gmt') || getTag('pubDate'));
    const metaMatches = itemXml.match(/<wp:meta_value[^>]*>[\s\S]*?<\/wp:meta_value>/gi) || [];

    let ytId = extractYoutubeIdFromAnyText(rawContent);
    if (!ytId) {
      for (const mv of metaMatches) {
        ytId = extractYoutubeIdFromAnyText(mv);
        if (ytId) break;
      }
    }
    if (!ytId) continue;

    let slugCandidate = rawPostName;
    if (!slugCandidate && rawLink) {
      try {
        const u = new URL(rawLink);
        const segs = u.pathname.split('/').filter(Boolean);
        slugCandidate = segs[segs.length - 1] || '';
      } catch {
        slugCandidate = '';
      }
    }

    const title = cleanVideoTitle(rawTitle || `Video ${ytId}`);
    const slug = slugifyText(slugCandidate || title, `video-${ytId.toLowerCase()}`);
    const categoryMatches = itemXml.match(/<category[^>]*>([\s\S]*?)<\/category>/gi) || [];
    const tagList: string[] = [];
    for (const cm of categoryMatches.slice(0, 6)) {
      const val = stripCdataAndHtml(cm.replace(/<category[^>]*>|<\/category>/gi, ''));
      if (val) tagList.push(val);
    }

    const publishedIso = rawDate && !Number.isNaN(Date.parse(rawDate))
      ? new Date(rawDate).toISOString()
      : new Date().toISOString();

    parsed.push({
      title,
      slug,
      youtubeId: ytId,
      description: rawExcerpt.slice(0, 320),
      category: classifyVideo(`${title} ${tagList.join(' ')}`),
      publishedAt: publishedIso,
      tags: tagList.slice(0, 5),
    });
  }
  return parsed;
}

const PERMALINK_STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'on',
  'in',
  'at',
  'to',
  'of',
  'for',
  'and',
  'or',
  'with',
  'by',
  'from',
  'is',
  'are',
  'was',
  'were',
  'be',
  'it',
  'its',
  'this',
  'that',
  'as',
  'into',
  'out',
  'off',
  'up',
  'about',
  'video',
  'videos',
  'watch',
  'full',
]);

function cleanPermalinkInput(rawInput: string): string {
  let text = String(rawInput || '').trim();
  try {
    text = decodeURIComponent(text);
  } catch {
    // keep raw text if malformed URI sequence
  }
  text = text.split('#')[0].split('?')[0].trim();
  let cleaned = text.replace(/^\/+|\/+$/g, '');
  cleaned = cleaned.replace(/^video\/+/i, '').replace(/^\/+|\/+$/g, '');
  if (cleaned.includes('/')) {
    const parts = cleaned.split('/').map((p) => p.trim()).filter(Boolean);
    cleaned = parts[parts.length - 1] || '';
  }
  return cleaned;
}

function tokenizePermalinkWords(text: string): string[] {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else {
      edits++;
      if (edits > 1) return false;
      if (a.length > b.length) i++;
      else if (b.length > a.length) j++;
      else {
        i++;
        j++;
      }
    }
  }
  if (i < a.length || j < b.length) edits++;
  return edits <= 1;
}

function tokenMatchStrength(queryToken: string, candidateTokens: string[]): number {
  let best = 0;
  for (const cand of candidateTokens) {
    if (cand === queryToken) return 1.0;
    const minLen = Math.min(queryToken.length, cand.length);
    if (minLen >= 4 && (cand.startsWith(queryToken) || queryToken.startsWith(cand))) {
      best = Math.max(best, 0.85);
    } else if (minLen >= 5 && editDistanceAtMostOne(queryToken, cand)) {
      best = Math.max(best, 0.75);
    }
  }
  return best;
}

interface PermalinkResolution {
  matchType: 'exact' | 'fuzzy' | 'suggestions';
  cleanedSlug: string;
  queryText: string;
  queryTerms: string[];
  video: (VideoItem & { viewCount: number }) | null;
  related: Array<VideoItem & { viewCount: number }>;
  suggestions: Array<VideoItem & { viewCount: number }>;
}

function resolveVideoByPermalink(rawInput: string): PermalinkResolution {
  const stripped = cleanPermalinkInput(rawInput);
  const cleanSlug = slugifyText(stripped, '');
  const queryText = stripped.replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();

  if (!cleanSlug) {
    return {
      matchType: 'suggestions',
      cleanedSlug: '',
      queryText: '',
      queryTerms: [],
      video: null,
      related: [],
      suggestions: catalogStore.videos.slice(0, 12).map(withViewCount),
    };
  }

  // 1. Exact permalink slug match (or truncated-slug match for legacy >96-char WordPress slugs)
  const exact =
    catalogStore.videos.find((v) => v.slug === cleanSlug) ||
    catalogStore.videos.find((v) => slugifyText(v.slug, '') === cleanSlug) ||
    (cleanSlug.length >= 25
      ? catalogStore.videos.find(
          (v) => v.slug.length >= 25 && (cleanSlug.startsWith(v.slug) || v.slug.startsWith(cleanSlug))
        )
      : undefined);

  if (exact) {
    const related = catalogStore.videos
      .filter((v) => v.id !== exact.id && v.category === exact.category)
      .slice(0, 6)
      .map(withViewCount);
    return {
      matchType: 'exact',
      cleanedSlug: cleanSlug,
      queryText,
      queryTerms: [],
      video: withViewCount(exact),
      related,
      suggestions: [],
    };
  }

  // 2. Word-similarity fuzzy matching against all video titles
  const allQueryTokens = tokenizePermalinkWords(queryText);
  const filteredMeaningful = allQueryTokens.filter(
    (t) => !PERMALINK_STOP_WORDS.has(t) && t.length >= 2
  );
  const queryTerms = filteredMeaningful.length > 0 ? filteredMeaningful : allQueryTokens;

  if (queryTerms.length === 0 || catalogStore.videos.length === 0) {
    return {
      matchType: 'suggestions',
      cleanedSlug: cleanSlug,
      queryText,
      queryTerms: [],
      video: null,
      related: [],
      suggestions: catalogStore.videos.slice(0, 12).map(withViewCount),
    };
  }

  // Build document frequency across titles for IDF rarity weighting
  const totalDocs = catalogStore.videos.length;
  const docFreq = new Map<string, number>();
  const videoTitleTokens = new Map<string, string[]>();
  for (const v of catalogStore.videos) {
    const tokens = tokenizePermalinkWords(v.title);
    videoTitleTokens.set(v.id, tokens);
    const unique = new Set(tokens);
    for (const tok of unique) {
      docFreq.set(tok, (docFreq.get(tok) || 0) + 1);
    }
  }

  const queryWeights = queryTerms.map((qt) => {
    const df = docFreq.get(qt) || 0;
    return 1 + Math.log((totalDocs + 1) / (1 + df));
  });
  const totalQueryWeight = queryWeights.reduce((acc, w) => acc + w, 0) || 1;

  const scored: Array<{
    video: VideoItem;
    score: number;
    weightedRecall: number;
    titleDice: number;
    distinctTitleMatches: number;
  }> = [];

  for (const v of catalogStore.videos) {
    const rawTitleTokens = videoTitleTokens.get(v.id) || [];
    const meaningfulTitleTokens = Array.from(
      new Set(rawTitleTokens.filter((t) => !PERMALINK_STOP_WORDS.has(t) && t.length >= 2))
    );
    const titleCompareTokens =
      meaningfulTitleTokens.length > 0 ? meaningfulTitleTokens : rawTitleTokens;
    const secondaryTokens = tokenizePermalinkWords(`${v.tags.join(' ')} ${v.categoryLabel}`);

    let matchedWeight = 0;
    let distinctTitleMatches = 0;
    let anyMatchCount = 0;

    for (let i = 0; i < queryTerms.length; i++) {
      const qt = queryTerms[i];
      const weight = queryWeights[i];
      const titleStrength = tokenMatchStrength(qt, rawTitleTokens);
      if (titleStrength > 0) {
        matchedWeight += weight * titleStrength;
        anyMatchCount++;
        if (titleStrength >= 0.75) {
          distinctTitleMatches++;
        }
      } else if (secondaryTokens.length > 0) {
        const secStrength = tokenMatchStrength(qt, secondaryTokens);
        if (secStrength > 0) {
          matchedWeight += weight * secStrength * 0.45;
          anyMatchCount++;
        }
      }
    }

    if (anyMatchCount === 0) continue;

    // Consecutive bigram bonus inside the raw title
    let bigramHits = 0;
    const totalBigrams = Math.max(0, queryTerms.length - 1);
    if (totalBigrams > 0 && rawTitleTokens.length >= 2) {
      for (let i = 0; i < totalBigrams; i++) {
        const a = queryTerms[i];
        const b = queryTerms[i + 1];
        for (let j = 0; j < rawTitleTokens.length - 1; j++) {
          if (
            tokenMatchStrength(a, [rawTitleTokens[j]]) >= 0.75 &&
            tokenMatchStrength(b, [rawTitleTokens[j + 1]]) >= 0.75
          ) {
            bigramHits++;
            break;
          }
        }
      }
    }

    const weightedRecall = matchedWeight / totalQueryWeight;
    const titleDice =
      (2 * distinctTitleMatches) /
      Math.max(1, queryTerms.length + titleCompareTokens.length);
    const bigramRatio = totalBigrams > 0 ? bigramHits / totalBigrams : 0;
    const vc = viewCounts.get(v.youtubeId || v.id) ?? 0;
    const popTieBreaker = Math.min(0.015, Math.log10(1 + vc) * 0.003);

    const score =
      weightedRecall * 0.65 + titleDice * 0.25 + bigramRatio * 0.1 + popTieBreaker;

    scored.push({
      video: v,
      score,
      weightedRecall,
      titleDice,
      distinctTitleMatches,
    });
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.distinctTitleMatches - a.distinctTitleMatches;
  });

  const top = scored[0];
  const isConfidentFuzzy = Boolean(
    top &&
      (queryTerms.length === 1
        ? top.distinctTitleMatches >= 1 && top.titleDice >= 0.4
        : queryTerms.length === 2
        ? top.distinctTitleMatches >= 2 ||
          (top.distinctTitleMatches === 1 &&
            top.weightedRecall >= 0.55 &&
            top.titleDice >= 0.4)
        : (top.distinctTitleMatches >= 2 && top.weightedRecall >= 0.42) ||
          (top.distinctTitleMatches >= 3 && top.weightedRecall >= 0.34) ||
          (top.titleDice >= 0.5 && top.distinctTitleMatches >= 2))
  );

  if (isConfidentFuzzy && top) {
    const matchedVideo = withViewCount(top.video);
    const usedIds = new Set<string>([matchedVideo.id]);
    const relatedList: Array<VideoItem & { viewCount: number }> = [];

    for (const item of scored.slice(1, 5)) {
      if (!usedIds.has(item.video.id)) {
        usedIds.add(item.video.id);
        relatedList.push(withViewCount(item.video));
      }
    }
    for (const v of catalogStore.videos) {
      if (relatedList.length >= 6) break;
      if (!usedIds.has(v.id) && v.category === matchedVideo.category) {
        usedIds.add(v.id);
        relatedList.push(withViewCount(v));
      }
    }

    return {
      matchType: 'fuzzy',
      cleanedSlug: cleanSlug,
      queryText,
      queryTerms,
      video: matchedVideo,
      related: relatedList.slice(0, 6),
      suggestions: [],
    };
  }

  // 3. No confident match found — return top keyword-similar videos (and popular fallback if needed)
  const usedIds = new Set<string>();
  const suggestions: Array<VideoItem & { viewCount: number }> = [];
  for (const item of scored.slice(0, 12)) {
    if (!usedIds.has(item.video.id)) {
      usedIds.add(item.video.id);
      suggestions.push(withViewCount(item.video));
    }
  }
  if (suggestions.length < 8) {
    const popularPool = [...catalogStore.videos].sort((a, b) => {
      const va = viewCounts.get(a.youtubeId || a.id) ?? 0;
      const vb = viewCounts.get(b.youtubeId || b.id) ?? 0;
      return vb - va;
    });
    for (const v of popularPool) {
      if (suggestions.length >= 12) break;
      if (!usedIds.has(v.id)) {
        usedIds.add(v.id);
        suggestions.push(withViewCount(v));
      }
    }
  }

  return {
    matchType: 'suggestions',
    cleanedSlug: cleanSlug,
    queryText,
    queryTerms,
    video: null,
    related: [],
    suggestions,
  };
}

function injectRouteSeoHtml(html: string, reqPath: string, origin: string): string {
  const cleanSlug = reqPath.replace(/^\/+|\/+$/g, '');
  let pageTitle = siteSettings.siteTitle;
  let metaDesc = siteSettings.metaDescription;
  let jsonLdScript = '';

  if (cleanSlug && cleanSlug.startsWith('guides/')) {
    const blogSlug = cleanSlug.slice('guides/'.length).replace(/\/+$/g, '');
    const matchedBlog = blogsStore.find((b) => b.slug === blogSlug);
    if (matchedBlog) {
      pageTitle = `${matchedBlog.title} — Skincare Guides | Popaholics TV`;
      metaDesc = (matchedBlog.summary || matchedBlog.subtitle || siteSettings.metaDescription).slice(0, 300);
      const articleSchema = {
        '@context': 'https://schema.org',
        '@type': 'Article',
        headline: matchedBlog.title,
        description: metaDesc,
        image: matchedBlog.coverImageUrl.startsWith('http')
          ? [matchedBlog.coverImageUrl]
          : [`${origin}${matchedBlog.coverImageUrl}`],
        datePublished: matchedBlog.publishedAt,
        author: {
          '@type': 'Person',
          name: matchedBlog.authorName,
        },
        publisher: {
          '@type': 'Organization',
          name: 'Popaholics TV',
        },
        mainEntityOfPage: `${origin}/guides/${matchedBlog.slug}/`,
      };
      const safeJson = JSON.stringify(articleSchema).replace(/</g, '\\u003c');
      jsonLdScript = `<script id="article-jsonld" type="application/ld+json">${safeJson}</script>`;
    }
  } else if (cleanSlug === 'guides') {
    pageTitle = 'Skincare Guides & Clinical Pore Care Library — Popaholics TV';
    metaDesc =
      'Explore 50+ evidence-based dermatology guides covering safe blackhead extraction, pore science, cysts, acne treatments, and calming spa recovery.';
  } else if (cleanSlug && cleanSlug !== 'sitemap.xml') {
    const resolved = resolveVideoByPermalink(reqPath);
    if (resolved.video) {
      const matched = resolved.video;
      pageTitle = `${matched.title} — Popaholics TV`;
      const plainDesc = (matched.description || '')
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<\/(?:p|h[1-6]|li|div|blockquote)>/gi, ' ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/\s+/g, ' ')
        .trim();
      metaDesc = (plainDesc || `${matched.title} · ${matched.categoryLabel} video on Popaholics TV.`).slice(0, 300);
      const embedUrl =
        matched.embedUrl ||
        (matched.youtubeId ? `https://www.youtube.com/embed/${matched.youtubeId}` : matched.sourceUrl);
      const videoSchema = {
        '@context': 'https://schema.org',
        '@type': 'VideoObject',
        name: matched.title,
        description: metaDesc,
        thumbnailUrl: matched.thumbnailUrl ? [matched.thumbnailUrl] : undefined,
        uploadDate: matched.publishedAt,
        embedUrl,
        url: `${origin}/${matched.slug}/`,
      };
      const safeJson = JSON.stringify(videoSchema).replace(/</g, '\\u003c');
      jsonLdScript = `<script id="video-jsonld" type="application/ld+json">${safeJson}</script>`;
    } else if (resolved.queryText) {
      pageTitle = `Related Videos for "${resolved.queryText}" — Popaholics TV`;
      metaDesc = `Browse skincare and extraction videos related to ${resolved.queryText} on Popaholics TV.`;
    }
  }

  let out = html
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtmlAttr(pageTitle)}</title>`)
    .replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${escapeHtmlAttr(metaDesc)}" />`
    )
    .replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:title" content="${escapeHtmlAttr(pageTitle)}" />`
    )
    .replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:description" content="${escapeHtmlAttr(metaDesc)}" />`
    );

  if (jsonLdScript) {
    out = out.replace('</head>', `  ${jsonLdScript}\n  </head>`);
  }
  return out;
}

async function startServer() {
  loadViewCounts();
  loadEngagementCounts();
  loadCatalog();
  loadComments();
  loadBlogs();
  loadAdsConfig();
  loadSiteSettings();
  loadYoutubeApiKey();
  loadAnalytics();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '10mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      indexedVideos: catalogStore.videos.length,
      indexedShorts: catalogStore.shorts.length,
      catalogComplete: true,
    });
  });

  app.get('/api/public/bootstrap', (_req, res) => {
    res.json({
      ads: {
        sidebar: adsConfig.sidebar,
        inFeedInterval: adsConfig.inFeedInterval,
        inFeedAds: adsConfig.inFeedAds.filter((ad) => ad.active),
      },
      settings: siteSettings,
    });
  });

  function loadContactMessages(): Array<{
    id: string;
    name: string;
    email: string;
    topic: string;
    message: string;
    createdAt: string;
    read: boolean;
  }> {
    try {
      if (!fs.existsSync(CONTACT_MESSAGES_FILE)) return [];
      const parsed = JSON.parse(fs.readFileSync(CONTACT_MESSAGES_FILE, 'utf8')) as {
        messages?: Array<{
          id: string;
          name: string;
          email: string;
          topic: string;
          message: string;
          createdAt: string;
          read?: boolean;
        }>;
      };
      if (!Array.isArray(parsed?.messages)) return [];
      return parsed.messages.map((m) => ({
        id: String(m.id || ''),
        name: String(m.name || ''),
        email: String(m.email || ''),
        topic: String(m.topic || 'General Inquiry'),
        message: String(m.message || ''),
        createdAt: String(m.createdAt || new Date().toISOString()),
        read: Boolean(m.read),
      }));
    } catch {
      return [];
    }
  }

  app.post('/api/contact', (req, res) => {
    const rate = checkContactPostRateLimit(getClientIp(req));
    if (!rate.allowed) {
      res.status(429).json({ error: 'Too many messages. Please wait a few minutes and try again.' });
      return;
    }
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 100) : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().slice(0, 160) : '';
    const topic = typeof req.body?.topic === 'string' ? req.body.topic.trim().slice(0, 80) : 'General Inquiry';
    const message = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 2000) : '';

    if (name.length < 2) {
      res.status(400).json({ error: 'Please enter your name.' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (message.length < 10) {
      res.status(400).json({ error: 'Please enter a message (at least 10 characters).' });
      return;
    }

    const existingMessages = loadContactMessages();
    const entry = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name,
      email,
      topic: topic || 'General Inquiry',
      message,
      createdAt: new Date().toISOString(),
      read: false,
    };
    writeJsonAtomic(CONTACT_MESSAGES_FILE, {
      messages: [entry, ...existingMessages].slice(0, 500),
    });
    res.json({ ok: true, id: entry.id });
  });

  app.get('/api/video-by-slug/*', (req, res) => {
    const rawParam = String((req.params as Record<string, string>)[0] || '');
    const resolved = resolveVideoByPermalink(rawParam);
    res.json(resolved);
  });

  // --- Visitor Tracking & Analytics Endpoints (data/analytics.json) ---
  app.post(
    '/api/analytics/track',
    express.text({ type: 'text/plain', limit: '32kb' }),
    (req, res) => {
      const rate = checkAnalyticsRateLimit(getClientIp(req));
      if (!rate.allowed) {
        res.status(429).json({ error: 'Too many analytics events' });
        return;
      }

      let bodyObj: Record<string, unknown> = {};
      if (typeof req.body === 'string') {
        try {
          const parsed = JSON.parse(req.body) as unknown;
          if (parsed && typeof parsed === 'object') {
            bodyObj = parsed as Record<string, unknown>;
          }
        } catch {
          res.status(400).json({ error: 'Invalid analytics payload' });
          return;
        }
      } else if (req.body && typeof req.body === 'object') {
        bodyObj = req.body as Record<string, unknown>;
      }

      const rawSessionId = typeof bodyObj.sessionId === 'string' ? bodyObj.sessionId.trim() : '';
      if (!/^[a-zA-Z0-9_-]{8,80}$/.test(rawSessionId)) {
        res.status(400).json({ error: 'Invalid sessionId' });
        return;
      }

      const eventType = typeof bodyObj.event === 'string' ? bodyObj.event.trim() : '';
      const nowIso = new Date().toISOString();

      if (eventType === 'session_start') {
        const existedBefore = analyticsSessionMap.has(rawSessionId);
        const { session } = ensureAnalyticsSession(
          rawSessionId,
          req,
          bodyObj.referrer,
          bodyObj.deviceType
        );
        if (!existedBefore) {
          saveAnalyticsImmediate();
        }
        res.json({
          ok: true,
          deduplicated: existedBefore,
          sessionId: session.sessionId,
          country: session.country,
          city: session.city,
          source: session.source,
          deviceType: session.deviceType,
        });
        return;
      }

      if (eventType === 'video_watch') {
        const rawVideoId = typeof bodyObj.videoId === 'string' ? bodyObj.videoId.trim().slice(0, 100) : '';
        if (!rawVideoId) {
          res.status(400).json({ error: 'videoId required' });
          return;
        }

        const { session } = ensureAnalyticsSession(
          rawSessionId,
          req,
          bodyObj.referrer,
          bodyObj.deviceType
        );
        session.videosWatched += 1;
        session.lastSeenAt = nowIso;

        const matchedVideo = catalogStore.videos.find(
          (v) => v.id === rawVideoId || v.youtubeId === rawVideoId
        );
        const matchedShort = !matchedVideo
          ? catalogStore.shorts.find((s) => s.id === rawVideoId || s.youtubeId === rawVideoId)
          : undefined;

        const videoKey = matchedVideo?.id || matchedShort?.id || rawVideoId;
        const resolvedTitle =
          matchedVideo?.title ||
          matchedShort?.title ||
          (typeof bodyObj.videoTitle === 'string' && bodyObj.videoTitle.trim()
            ? bodyObj.videoTitle.trim().slice(0, 200)
            : videoKey);
        const resolvedSlug =
          matchedVideo?.slug ||
          (typeof bodyObj.videoSlug === 'string' ? bodyObj.videoSlug.trim().slice(0, 120) : '');
        const resolvedCategory =
          matchedVideo?.categoryLabel ||
          matchedShort?.categoryLabel ||
          (typeof bodyObj.categoryLabel === 'string' && bodyObj.categoryLabel.trim()
            ? bodyObj.categoryLabel.trim().slice(0, 60)
            : 'Video');

        const existingPlay = analyticsStore.videoPlays[videoKey];
        analyticsStore.videoPlays[videoKey] = {
          videoId: videoKey,
          title: resolvedTitle,
          slug: resolvedSlug,
          categoryLabel: resolvedCategory,
          plays: (existingPlay?.plays || 0) + 1,
          lastWatchedAt: nowIso,
        };

        scheduleSaveAnalytics();
        res.json({
          ok: true,
          videosWatched: session.videosWatched,
          videoPlays: analyticsStore.videoPlays[videoKey].plays,
        });
        return;
      }

      if (eventType === 'session_end' || eventType === 'heartbeat') {
        const rawDuration = Number(bodyObj.durationSeconds);
        const cleanDuration = Number.isFinite(rawDuration)
          ? Math.max(0, Math.min(86400, Math.round(rawDuration)))
          : 0;

        const { session } = ensureAnalyticsSession(
          rawSessionId,
          req,
          bodyObj.referrer,
          bodyObj.deviceType
        );
        if (cleanDuration > session.durationSeconds) {
          session.durationSeconds = cleanDuration;
        }
        session.lastSeenAt = nowIso;

        scheduleSaveAnalytics();
        res.json({
          ok: true,
          durationSeconds: session.durationSeconds,
        });
        return;
      }

      res.status(400).json({ error: 'Unsupported analytics event' });
    }
  );

  app.get('/api/analytics/stats', requireAdmin, (_req, res) => {
    const sessions = analyticsStore.sessions;
    const totalUniqueVisitors = sessions.length;
    const today = new Date().toISOString().slice(0, 10);

    let dailyUniqueVisitors = 0;
    let totalDurationSeconds = 0;
    let totalVideosWatched = 0;
    let mobileCount = 0;
    let desktopCount = 0;

    const countryCounts = new Map<string, { name: string; code: string; count: number }>();
    const cityCounts = new Map<string, { name: string; country: string; count: number }>();
    const sourceCounts = new Map<TrafficSourceLabel, number>([
      ['Google Search', 0],
      ['Social Media', 0],
      ['Direct', 0],
      ['Other Referral', 0],
    ]);

    const dailyMap = new Map<string, { date: string; visitors: number; videosWatched: number }>();
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(Date.now() - offset * 86_400_000).toISOString().slice(0, 10);
      dailyMap.set(d, { date: d, visitors: 0, videosWatched: 0 });
    }

    for (const s of sessions) {
      if (s.visitorDate === today) {
        dailyUniqueVisitors += 1;
      }
      totalDurationSeconds += s.durationSeconds;
      totalVideosWatched += s.videosWatched;

      if (s.deviceType === 'Mobile') mobileCount += 1;
      else desktopCount += 1;

      const dayEntry = dailyMap.get(s.visitorDate);
      if (dayEntry) {
        dayEntry.visitors += 1;
        dayEntry.videosWatched += s.videosWatched;
      }

      const cKey = `${s.country}__${s.countryCode}`;
      const existingCountry = countryCounts.get(cKey);
      if (existingCountry) {
        existingCountry.count += 1;
      } else {
        countryCounts.set(cKey, { name: s.country, code: s.countryCode, count: 1 });
      }

      const cityKey = `${s.city}__${s.country}`;
      const existingCity = cityCounts.get(cityKey);
      if (existingCity) {
        existingCity.count += 1;
      } else {
        cityCounts.set(cityKey, { name: s.city, country: s.country, count: 1 });
      }

      sourceCounts.set(s.source, (sourceCounts.get(s.source) || 0) + 1);
    }

    const avgDurationSeconds =
      totalUniqueVisitors > 0 ? Math.round(totalDurationSeconds / totalUniqueVisitors) : 0;
    const avgVideosPerVisitor =
      totalUniqueVisitors > 0
        ? Number((totalVideosWatched / totalUniqueVisitors).toFixed(2))
        : 0;

    const denom = Math.max(1, totalUniqueVisitors);
    const topCountries = Array.from(countryCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 12)
      .map((item) => ({
        ...item,
        percentage: Number(((item.count / denom) * 100).toFixed(1)),
      }));

    const topCities = Array.from(cityCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 12)
      .map((item) => ({
        ...item,
        percentage: Number(((item.count / denom) * 100).toFixed(1)),
      }));

    const trafficSources = Array.from(sourceCounts.entries())
      .map(([source, count]) => ({
        source,
        count,
        percentage: totalUniqueVisitors > 0 ? Number(((count / denom) * 100).toFixed(1)) : 0,
      }))
      .sort((a, b) => b.count - a.count);

    const mobilePercent =
      totalUniqueVisitors > 0 ? Number(((mobileCount / denom) * 100).toFixed(1)) : 0;
    const desktopPercent =
      totalUniqueVisitors > 0 ? Number(((desktopCount / denom) * 100).toFixed(1)) : 0;

    const topVideos = Object.values(analyticsStore.videoPlays)
      .map((entry) => {
        const liveVideo = catalogStore.videos.find(
          (v) => v.id === entry.videoId || v.youtubeId === entry.videoId
        );
        const liveShort = !liveVideo
          ? catalogStore.shorts.find(
              (s) => s.id === entry.videoId || s.youtubeId === entry.videoId
            )
          : undefined;
        return {
          videoId: entry.videoId,
          title: liveVideo?.title || liveShort?.title || entry.title,
          slug: liveVideo?.slug || entry.slug || '',
          categoryLabel: liveVideo?.categoryLabel || liveShort?.categoryLabel || entry.categoryLabel,
          plays: entry.plays,
          lastWatchedAt: entry.lastWatchedAt,
        };
      })
      .sort((a, b) => b.plays - a.plays)
      .slice(0, 10);

    const recentSessions = [...sessions]
      .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt))
      .slice(0, 20)
      .map((s) => ({
        sessionId: s.sessionId,
        startedAt: s.startedAt,
        lastSeenAt: s.lastSeenAt,
        durationSeconds: s.durationSeconds,
        durationFormatted: formatDurationTurkish(s.durationSeconds),
        videosWatched: s.videosWatched,
        source: s.source,
        country: s.country,
        countryCode: s.countryCode,
        city: s.city,
        deviceType: s.deviceType,
      }));

    let totalViews = 0;
    for (const count of viewCounts.values()) {
      totalViews += count;
    }
    let totalLikes = 0;
    let totalSaves = 0;
    let totalShares = 0;
    for (const rec of engagementCounts.values()) {
      totalLikes += rec.likes;
      totalSaves += rec.saves;
      totalShares += rec.shares;
    }

    res.json({
      totalUniqueVisitors,
      dailyUniqueVisitors,
      todayDate: today,
      avgDurationSeconds,
      avgDurationFormatted: formatDurationTurkish(avgDurationSeconds),
      totalVideosWatched,
      avgVideosPerVisitor,
      topCountries,
      topCities,
      trafficSources,
      deviceBreakdown: {
        mobile: mobileCount,
        desktop: desktopCount,
        mobilePercent,
        desktopPercent,
      },
      topVideos,
      dailyTrend: Array.from(dailyMap.values()),
      recentSessions,
      engagementTotals: {
        totalViews,
        totalLikes,
        totalSaves,
        totalShares,
        totalComments: commentsStore.length,
      },
      generatedAt: new Date().toISOString(),
    });
  });

  app.post('/api/ads/:adId/view', (req, res) => {
    const adId = String(req.params.adId || '').trim();
    if (adId === 'left1' || adId === 'left2' || adId === 'right1' || adId === 'right2') {
      adsConfig.sidebar[adId].views += 1;
      scheduleSaveAdsConfig();
      res.json({ id: adId, views: adsConfig.sidebar[adId].views, clicks: adsConfig.sidebar[adId].clicks });
      return;
    }
    const inFeed = adsConfig.inFeedAds.find((a) => a.id === adId);
    if (!inFeed) {
      res.status(404).json({ error: 'Ad not found' });
      return;
    }
    inFeed.views += 1;
    scheduleSaveAdsConfig();
    res.json({ id: adId, views: inFeed.views, clicks: inFeed.clicks });
  });

  app.post('/api/ads/:adId/click', (req, res) => {
    const adId = String(req.params.adId || '').trim();
    if (adId === 'left1' || adId === 'left2' || adId === 'right1' || adId === 'right2') {
      adsConfig.sidebar[adId].clicks += 1;
      scheduleSaveAdsConfig();
      res.json({ id: adId, views: adsConfig.sidebar[adId].views, clicks: adsConfig.sidebar[adId].clicks });
      return;
    }
    const inFeed = adsConfig.inFeedAds.find((a) => a.id === adId);
    if (!inFeed) {
      res.status(404).json({ error: 'Ad not found' });
      return;
    }
    inFeed.clicks += 1;
    scheduleSaveAdsConfig();
    res.json({ id: adId, views: inFeed.views, clicks: inFeed.clicks });
  });

  app.get('/sitemap.xml', (req, res) => {
    const origin = getPublicOrigin(req);

    const sortedItems = catalogStore.videos
      .filter((v) => !v.isShort && Boolean((v.slug || '').replace(/^\/+|\/+$/g, '')))
      .map((v) => ({
        id: v.id,
        slug: (v.slug || '').replace(/^\/+|\/+$/g, ''),
        publishedAt: v.publishedAt || '',
        pinned: Boolean(v.pinned),
      }))
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.publishedAt.localeCompare(a.publishedAt);
      });

    const seenSlugs = new Set<string>();
    const uniqueVideos: Array<{ slug: string; publishedAt: string }> = [];
    for (const item of sortedItems) {
      if (seenSlugs.has(item.slug)) continue;
      seenSlugs.add(item.slug);
      uniqueVideos.push(item);
      if (uniqueVideos.length >= 49_999) break;
    }

    const today = new Date().toISOString().slice(0, 10);
    const urls = [
      `  <url>\n    <loc>${escapeXml(`${origin}/`)}</loc>\n    <changefreq>daily</changefreq>\n    <priority>1.0</priority>\n  </url>`,
      `  <url>\n    <loc>${escapeXml(`${origin}/guides/`)}</loc>\n    <changefreq>daily</changefreq>\n    <priority>0.9</priority>\n  </url>`,
      ...blogsStore.map((b) => {
        const lastmod = b.publishedAt ? b.publishedAt.slice(0, 10) : today;
        return `  <url>\n    <loc>${escapeXml(`${origin}/guides/${b.slug}/`)}</loc>\n    <lastmod>${escapeXml(lastmod)}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.85</priority>\n  </url>`;
      }),
      ...uniqueVideos.map((v) => {
        const lastmod = v.publishedAt ? v.publishedAt.slice(0, 10) : today;
        return `  <url>\n    <loc>${escapeXml(`${origin}/${v.slug}/`)}</loc>\n    <lastmod>${escapeXml(lastmod)}</lastmod>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`;
      }),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>`;
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.type('application/xml').send(xml);
  });

  app.get('/api/videos', (req, res) => {
    const page = Math.max(1, Number(req.query.page || 1) || 1);
    const perPage = Math.min(30, Math.max(4, Number(req.query.per_page || 15) || 15));
    const search = typeof req.query.search === 'string' ? req.query.search.trim().slice(0, 80) : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : 'all';
    const seed = Math.max(0, Number(req.query.seed || 0) || 0);

    res.setHeader('Cache-Control', 'no-store');
    res.json(getLiveVideos(page, perPage, search, category, seed));
  });

  app.get('/api/shorts', (req, res) => {
    const seed = Math.max(0, Number(req.query.seed || 0) || 0);
    res.setHeader('Cache-Control', 'no-store');
    res.json(getLiveShorts(seed));
  });

  app.post('/api/videos/:youtubeId/view', (req, res) => {
    const videoKey = String(req.params.youtubeId || '').trim();
    if (!/^[a-zA-Z0-9_.:-]{2,160}$/.test(videoKey)) {
      res.status(400).json({ error: 'Invalid video id' });
      return;
    }
    const viewCount = incrementViewCount(videoKey);
    res.json({ youtubeId: videoKey, viewCount });
  });

  app.post('/api/videos/:key/engage', (req, res) => {
    const rate = checkEngageRateLimit(getClientIp(req));
    if (!rate.allowed) {
      res.status(429).json({ error: 'Too many requests' });
      return;
    }
    const videoKey = String(req.params.key || '').trim();
    if (!/^[a-zA-Z0-9_.:-]{2,160}$/.test(videoKey)) {
      res.status(400).json({ error: 'Invalid video key' });
      return;
    }
    const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';
    if (
      action !== 'like' &&
      action !== 'unlike' &&
      action !== 'save' &&
      action !== 'unsave' &&
      action !== 'share'
    ) {
      res.status(400).json({ error: 'Unsupported engagement action' });
      return;
    }
    const updated = applyEngagementAction(videoKey, action);
    res.json({
      key: videoKey,
      likeCount: updated.likes,
      saveCount: updated.saves,
      shareCount: updated.shares,
    });
  });

  // --- Self-Hosted VPS Comments API (data/comments.json) ---
  app.get('/api/comments/counts', (_req, res) => {
    const counts: Record<string, number> = {};
    for (const c of commentsStore) {
      counts[c.videoId] = (counts[c.videoId] || 0) + 1;
    }
    res.json({ counts });
  });

  app.get('/api/videos/:id/comments', (req, res) => {
    const videoId = normalizeCommentVideoId(req.params.id);
    const comments = commentsStore
      .filter((c) => c.videoId === videoId)
      .slice(0, 100);
    res.json({ comments });
  });

  app.post('/api/videos/:id/comments', (req, res) => {
    const rate = checkCommentPostRateLimit(getClientIp(req));
    if (!rate.allowed) {
      res.status(429).json({
        error: `Too many comments. Please wait ${rate.retryAfterSec}s before posting again.`,
      });
      return;
    }

    const videoId = normalizeCommentVideoId(req.params.id);
    const rawText = typeof req.body?.text === 'string' ? req.body.text : '';
    const text = rawText
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
      .trim()
      .slice(0, 800);
    if (!text) {
      res.status(400).json({ error: 'Please enter a comment.' });
      return;
    }

    const rawAuthor = typeof req.body?.authorName === 'string' ? req.body.authorName : '';
    const trimmedAuthor = rawAuthor.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 50);
    const isAnonymous = Boolean(req.body?.isAnonymous) || !trimmedAuthor;
    const authorName = isAnonymous ? 'Anonymous' : trimmedAuthor;

    const created: VideoCommentRecord = {
      id: `cmt-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`,
      videoId,
      authorName,
      isAnonymous,
      text,
      createdAt: new Date().toISOString(),
    };

    commentsStore = [created, ...commentsStore].slice(0, 10000);
    saveComments();
    res.status(201).json({ comment: created });
  });

  app.delete('/api/admin/comments/:commentId', requireAdmin, (req, res) => {
    const commentId = String(req.params.commentId || '').trim();
    if (!SAFE_COMMENT_ID_REGEX.test(commentId)) {
      res.status(400).json({ error: 'Invalid comment id' });
      return;
    }
    const before = commentsStore.length;
    commentsStore = commentsStore.filter((c) => c.id !== commentId);
    if (commentsStore.length === before) {
      res.status(404).json({ error: 'Comment not found' });
      return;
    }
    saveComments();
    res.json({ ok: true, deletedId: commentId });
  });

  // --- Skincare Guides / Blog API ---
  app.get('/api/blogs', (_req, res) => {
    res.json({ blogs: blogsStore });
  });

  app.get('/api/blogs/:slug', (req, res) => {
    const slug = String(req.params.slug || '').trim().toLowerCase();
    const blog = blogsStore.find((b) => b.slug === slug);
    if (!blog) {
      res.status(404).json({ error: 'Blog post not found' });
      return;
    }
    const related = blogsStore
      .filter((b) => b.id !== blog.id)
      .slice(0, 3);
    res.json({ blog, related });
  });

  app.get('/api/admin/blogs', requireAdmin, (_req, res) => {
    res.json({ blogs: blogsStore });
  });

  app.post('/api/admin/blogs', requireAdmin, (req, res) => {
    const title = typeof req.body?.title === 'string' ? req.body.title.trim().slice(0, 200) : '';
    if (!title) {
      res.status(400).json({ error: 'Blog title is required' });
      return;
    }
    const id = `blog-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
    const usedSlugs = new Set(blogsStore.map((b) => b.slug));
    const customSlug = typeof req.body?.slug === 'string' ? req.body.slug.trim() : '';
    const slug = makeUniqueSlug(customSlug || title, usedSlugs, id);
    const summary = typeof req.body?.summary === 'string' ? req.body.summary.trim().slice(0, 500) : '';
    const contentHtml = typeof req.body?.contentHtml === 'string' ? req.body.contentHtml.slice(0, 100000) : '';
    const category = VALID_CATEGORIES.has(req.body?.category) ? (req.body.category as CategoryKey) : 'blackheads';
    const categoryLabel = CATEGORY_LABELS[category] || 'Skincare';
    const coverImageUrl = sanitizeHttpUrl(req.body?.coverImageUrl) || '/src/assets/images/academic_comedone_anatomy_1797082622912.jpg';
    const readTimeMinutes = Math.max(1, Number(req.body?.readTimeMinutes) || 5);
    const authorName = typeof req.body?.authorName === 'string' && req.body.authorName.trim() ? req.body.authorName.trim().slice(0, 80) : 'Skincare Expert';
    const affiliateProducts = Array.isArray(req.body?.affiliateProducts)
      ? req.body.affiliateProducts.map((p: any, idx: number) => ({
          id: typeof p.id === 'string' ? p.id : `prod-${Date.now()}-${idx}`,
          title: typeof p.title === 'string' ? p.title.trim().slice(0, 120) : 'Product',
          description: typeof p.description === 'string' ? p.description.trim().slice(0, 250) : '',
          priceHint: typeof p.priceHint === 'string' ? p.priceHint.trim().slice(0, 30) : undefined,
          imageUrl: sanitizeHttpUrl(p.imageUrl),
          affiliateUrl: sanitizeHttpUrl(p.affiliateUrl),
          ctaLabel: typeof p.ctaLabel === 'string' ? p.ctaLabel.trim().slice(0, 40) : 'Check Price on Amazon',
        }))
      : [];

    const newBlog: BlogPostItem = {
      id,
      slug,
      title,
      subtitle: typeof req.body?.subtitle === 'string' ? req.body.subtitle.trim().slice(0, 250) : undefined,
      summary,
      contentHtml,
      category,
      categoryLabel,
      coverImageUrl,
      readTimeMinutes,
      publishedAt: new Date().toISOString(),
      authorName,
      affiliateProducts,
      pinned: Boolean(req.body?.pinned),
    };

    blogsStore = [newBlog, ...blogsStore].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.publishedAt.localeCompare(a.publishedAt);
    });
    saveBlogs();
    res.status(201).json({ blog: newBlog });
  });

  app.put('/api/admin/blogs/:id', requireAdmin, (req, res) => {
    const targetId = String(req.params.id || '').trim();
    const idx = blogsStore.findIndex((b) => b.id === targetId);
    if (idx === -1) {
      res.status(404).json({ error: 'Blog post not found' });
      return;
    }
    const existing = blogsStore[idx];
    const title = typeof req.body?.title === 'string' && req.body.title.trim() ? req.body.title.trim().slice(0, 200) : existing.title;
    const usedSlugs = new Set(blogsStore.filter((b) => b.id !== targetId).map((b) => b.slug));
    const customSlug = typeof req.body?.slug === 'string' ? req.body.slug.trim() : '';
    const slug = makeUniqueSlug(customSlug || title, usedSlugs, existing.id);
    const summary = typeof req.body?.summary === 'string' ? req.body.summary.trim().slice(0, 500) : existing.summary;
    const contentHtml = typeof req.body?.contentHtml === 'string' ? req.body.contentHtml.slice(0, 100000) : existing.contentHtml;
    const category = VALID_CATEGORIES.has(req.body?.category) ? (req.body.category as CategoryKey) : existing.category;
    const categoryLabel = CATEGORY_LABELS[category] || existing.categoryLabel;
    const coverImageUrl = typeof req.body?.coverImageUrl === 'string' ? (sanitizeHttpUrl(req.body.coverImageUrl) || existing.coverImageUrl) : existing.coverImageUrl;
    const readTimeMinutes = Math.max(1, Number(req.body?.readTimeMinutes) || existing.readTimeMinutes);
    const authorName = typeof req.body?.authorName === 'string' && req.body.authorName.trim() ? req.body.authorName.trim().slice(0, 80) : existing.authorName;
    const affiliateProducts = Array.isArray(req.body?.affiliateProducts)
      ? req.body.affiliateProducts.map((p: any, idx: number) => ({
          id: typeof p.id === 'string' ? p.id : `prod-${Date.now()}-${idx}`,
          title: typeof p.title === 'string' ? p.title.trim().slice(0, 120) : 'Product',
          description: typeof p.description === 'string' ? p.description.trim().slice(0, 250) : '',
          priceHint: typeof p.priceHint === 'string' ? p.priceHint.trim().slice(0, 30) : undefined,
          imageUrl: sanitizeHttpUrl(p.imageUrl),
          affiliateUrl: sanitizeHttpUrl(p.affiliateUrl),
          ctaLabel: typeof p.ctaLabel === 'string' ? p.ctaLabel.trim().slice(0, 40) : 'Check Price on Amazon',
        }))
      : existing.affiliateProducts;

    const updated: BlogPostItem = {
      ...existing,
      slug,
      title,
      subtitle: typeof req.body?.subtitle === 'string' ? req.body.subtitle.trim().slice(0, 250) : existing.subtitle,
      summary,
      contentHtml,
      category,
      categoryLabel,
      coverImageUrl,
      readTimeMinutes,
      authorName,
      affiliateProducts,
      pinned: typeof req.body?.pinned === 'boolean' ? req.body.pinned : Boolean(existing.pinned),
    };

    blogsStore[idx] = updated;
    blogsStore.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.publishedAt.localeCompare(a.publishedAt);
    });
    saveBlogs();
    res.json({ blog: updated });
  });

  app.delete('/api/admin/blogs/:id', requireAdmin, (req, res) => {
    const targetId = String(req.params.id || '').trim();
    const before = blogsStore.length;
    blogsStore = blogsStore.filter((b) => b.id !== targetId);
    if (blogsStore.length === before) {
      res.status(404).json({ error: 'Blog post not found' });
      return;
    }
    saveBlogs();
    res.json({ ok: true, deletedId: targetId });
  });

  app.get('/api/notifications/latest', (_req, res) => {
    const feed = getLiveVideos(1, 5, '', 'all', 0);
    const latest = feed.videos[0] || null;
    res.json({
      latest,
      recent: feed.videos.slice(0, 4),
      source: feed.source,
    });
  });

  // --- Admin Studio Google Auth Verification Route ---
  app.get('/api/admin/status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const caller = await verifyAdminRequest(req.headers.authorization);
    res.json({
      mode: 'google',
      authenticated: caller.authenticated,
      authorized: caller.authorized,
      email: caller.email,
      reason: caller.reason ?? null,
    });
  });

  // --- Protected Video Deletion Routes (persists to data/videos.json) ---
  app.delete('/api/videos/:id', requireAdmin, (req, res) => {
    const result = deleteVideoFromStore(req.params.id);
    if (!result.valid) {
      res.status(400).json({ error: 'Invalid video id' });
      return;
    }
    if (!result.deleted) {
      res.status(404).json({ error: 'Video not found' });
      return;
    }
    res.json({
      ok: true,
      deletedId: result.deletedId,
      totalVideos: result.totalVideos,
    });
  });

  app.post('/api/videos/delete', requireAdmin, (req, res) => {
    const result = deleteVideoFromStore(req.body?.id);
    if (!result.valid) {
      res.status(400).json({ error: 'Invalid video id' });
      return;
    }
    if (!result.deleted) {
      res.status(404).json({ error: 'Video not found' });
      return;
    }
    res.json({
      ok: true,
      deletedId: result.deletedId,
      totalVideos: result.totalVideos,
    });
  });

  // --- Admin Studio Protected YouTube Fetch & Catalog Routes ---
  app.post('/api/admin/youtube/lookup', requireAdmin, async (req, res) => {
    const rawInputs = Array.isArray(req.body?.inputs) ? req.body.inputs : [];
    const targetType =
      req.body?.targetType === 'video' || req.body?.targetType === 'short'
        ? req.body.targetType
        : 'auto';
    const overrideCategory = VALID_CATEGORIES.has(req.body?.category)
      ? (req.body.category as CategoryKey)
      : undefined;

    const parsedList: Array<{ youtubeId: string; isShortHint: boolean }> = [];
    const seen = new Set<string>();
    let skipped = 0;

    for (const entry of rawInputs.slice(0, 50)) {
      if (typeof entry !== 'string') continue;
      const parsed = parseYoutubeInput(entry);
      if (!parsed) {
        if (entry.trim()) skipped++;
        continue;
      }
      if (!seen.has(parsed.youtubeId)) {
        seen.add(parsed.youtubeId);
        parsedList.push(parsed);
      }
    }

    const existing = getExistingYoutubeIds();
    const items: CandidateItem[] = [];

    for (let i = 0; i < parsedList.length; i += 10) {
      const batch = parsedList.slice(i, i + 10);
      const lookedUp = await Promise.all(
        batch.map((p) =>
          lookupYoutubeOembed(
            p.youtubeId,
            targetType === 'short' ? true : targetType === 'video' ? false : p.isShortHint,
            overrideCategory
          )
        )
      );
      for (const item of lookedUp) {
        if (item) {
          items.push({
            ...item,
            isShort:
              targetType === 'short' ? true : targetType === 'video' ? false : item.isShort,
            alreadyInApp: existing.has(item.youtubeId),
          });
        } else {
          skipped++;
        }
      }
    }

    res.json({ items, skipped });
  });

  app.post('/api/admin/youtube/search', requireAdmin, async (req, res) => {
    const query = typeof req.body?.query === 'string' ? req.body.query.trim().slice(0, 120) : '';
    if (!query) {
      res.status(400).json({ error: 'Search query is required' });
      return;
    }
    const targetType =
      req.body?.targetType === 'video' || req.body?.targetType === 'short'
        ? req.body.targetType
        : 'auto';
    const order =
      req.body?.order === 'viewCount' || req.body?.order === 'date'
        ? req.body.order
        : 'relevance';
    const pageToken =
      typeof req.body?.pageToken === 'string' && req.body.pageToken.trim()
        ? req.body.pageToken.trim().slice(0, 400)
        : undefined;
    const ytKey = getEffectiveYoutubeApiKey();

    try {
      if (ytKey) {
        const result = await searchYoutubeApiV3({
          query,
          order,
          targetType,
          pageToken,
          apiKey: ytKey,
        });
        res.json({
          items: result.items,
          nextPageToken: result.nextPageToken,
          totalResults: result.totalResults,
          source: 'youtube-api-v3',
        });
        return;
      }

      const fallbackResult = await searchYoutube(query, 50, targetType, order, pageToken);
      res.json({
        items: fallbackResult.items,
        nextPageToken: fallbackResult.nextPageToken,
        totalResults: fallbackResult.totalResults,
        source: 'fallback',
      });
    } catch (err) {
      if (err instanceof YouTubeApiV3Error) {
        res.status(err.status >= 400 && err.status < 500 ? 400 : 502).json({ error: err.message });
        return;
      }
      res.status(502).json({ error: 'Failed to search YouTube right now' });
    }
  });

  app.post('/api/admin/youtube/channel', requireAdmin, async (req, res) => {
    const channel = typeof req.body?.channel === 'string' ? req.body.channel.trim().slice(0, 160) : '';
    const mode =
      req.body?.mode === 'videos' || req.body?.mode === 'shorts' || req.body?.mode === 'both'
        ? req.body.mode
        : 'both';
    const pageToken =
      typeof req.body?.pageToken === 'string' && req.body.pageToken.trim()
        ? req.body.pageToken.trim().slice(0, 400)
        : undefined;
    const uploadsPlaylistId =
      typeof req.body?.uploadsPlaylistId === 'string'
        ? req.body.uploadsPlaylistId.trim().slice(0, 80)
        : undefined;
    const channelNameOverride =
      typeof req.body?.channelName === 'string' ? req.body.channelName.trim().slice(0, 120) : undefined;
    const ytKey = getEffectiveYoutubeApiKey();

    if (channel.length < 2 && !uploadsPlaylistId) {
      res.status(400).json({ error: 'Enter a YouTube channel URL, @handle, Channel ID, or name' });
      return;
    }

    try {
      if (ytKey) {
        const result = await fetchYoutubeChannelApiV3({
          channelInput: channel,
          mode,
          pageToken,
          uploadsPlaylistId,
          channelNameOverride,
          apiKey: ytKey,
        });
        res.json({
          channelName: result.channelName,
          channelId: result.channelId,
          uploadsPlaylistId: result.uploadsPlaylistId,
          resolvedPath: result.resolvedPath,
          matchedChannels: result.matchedChannels,
          items: result.items,
          nextPageToken: result.nextPageToken,
          totalResults: result.totalResults,
          source: 'youtube-api-v3',
        });
        return;
      }

      if ((/^https?:\/\//i.test(channel) || channel.includes('/')) && !normalizeChannelPath(channel)) {
        res.status(400).json({ error: 'Enter a valid YouTube channel URL, @handle, or channel name' });
        return;
      }

      const result = await fetchYoutubeChannel(channel, mode, 50, pageToken);
      res.json({
        channelName: result.channelName,
        resolvedPath: result.resolvedPath,
        matchedChannels: result.matchedChannels,
        items: result.items,
        nextPageToken: result.nextPageToken,
        totalResults: result.totalResults,
        source: 'fallback',
      });
    } catch (err) {
      if (err instanceof YouTubeApiV3Error) {
        res.status(err.status >= 400 && err.status < 500 ? 400 : 502).json({ error: err.message });
        return;
      }
      if (err instanceof Error && err.message === 'CHANNEL_NOT_FOUND') {
        res.status(404).json({
          error: 'No matching YouTube channel found. Try another URL, @handle, or Channel ID.',
        });
        return;
      }
      res.status(502).json({ error: 'Could not load channel videos from YouTube' });
    }
  });

  app.get('/api/admin/catalog', requireAdmin, (_req, res) => {
    res.json({
      videos: catalogStore.videos.map(withViewCount),
      shorts: catalogStore.shorts.map(withViewCount),
    });
  });

  app.post('/api/admin/catalog/import', requireAdmin, (req, res) => {
    const incoming = Array.isArray(req.body?.items) ? req.body.items : [];
    if (incoming.length === 0) {
      res.status(400).json({ error: 'No videos selected to import' });
      return;
    }

    const videoIds = new Set(catalogStore.videos.map((v) => v.youtubeId));
    const shortIds = new Set(catalogStore.shorts.map((s) => s.youtubeId));
    const newVideos: VideoItem[] = [];
    const newShorts: ShortItem[] = [];
    const nowIso = new Date().toISOString();
    let wpCounter = Date.now();

    for (const raw of incoming.slice(0, 600)) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as Partial<CandidateItem>;
      const ytId = typeof item.youtubeId === 'string' ? item.youtubeId.trim() : '';
      if (!/^[a-zA-Z0-9_-]{11}$/.test(ytId)) continue;

      const title = cleanVideoTitle(
        typeof item.title === 'string' ? item.title.slice(0, 180) : `Video ${ytId}`
      );
      const description =
        typeof item.description === 'string' && item.description.trim()
          ? item.description.trim().slice(0, 500)
          : undefined;
      const publishedAt =
        typeof item.publishedAt === 'string' && !Number.isNaN(Date.parse(item.publishedAt))
          ? new Date(item.publishedAt).toISOString()
          : nowIso;
      const channelHint =
        typeof item.channelHint === 'string' && item.channelHint.trim()
          ? item.channelHint.trim().slice(0, 80)
          : 'Skincare Studio';
      const isShort = Boolean(item.isShort);
      const category: CategoryKey =
        item.category && VALID_CATEGORIES.has(item.category)
          ? item.category
          : classifyVideo(`${title} ${description || ''}`);

      if (isShort) {
        if (shortIds.has(ytId)) continue;
        shortIds.add(ytId);
        newShorts.push({
          id: `short-${ytId}`,
          youtubeId: ytId,
          title,
          categoryLabel: 'Shorts',
          thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
          channelHint,
        });
      } else {
        if (videoIds.has(ytId)) continue;
        videoIds.add(ytId);
        wpCounter++;
        const usedSlugs = new Set(
          [...catalogStore.videos, ...newVideos].map((v) => v.slug).filter(Boolean)
        );
        const slug = makeUniqueSlug(title, usedSlugs, ytId);
        newVideos.push({
          id: `yt-${ytId}`,
          wpId: wpCounter,
          youtubeId: ytId,
          slug,
          title,
          description,
          category,
          categoryLabel: CATEGORY_LABELS[category],
          publishedAt,
          sourceUrl: `https://www.youtube.com/watch?v=${ytId}`,
          thumbnailUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`,
          channelHint,
          tags: extractHashtags(title),
        });
      }
    }

    catalogStore = {
      videos: [...newVideos, ...catalogStore.videos],
      shorts: [...newShorts, ...catalogStore.shorts],
    };
    saveCatalog();

    res.json({
      addedVideos: newVideos.length,
      addedShorts: newShorts.length,
      videos: newVideos.map(withViewCount),
      shorts: newShorts.map(withViewCount),
      importedIds: [
        ...newVideos.map((v) => v.youtubeId),
        ...newShorts.map((s) => s.youtubeId),
      ],
      totalVideos: catalogStore.videos.length,
      totalShorts: catalogStore.shorts.length,
    });
  });

  app.post('/api/admin/catalog/verify', requireAdmin, async (req, res) => {
    const requestedIdsRaw: unknown[] = Array.isArray(req.body?.youtubeIds) ? req.body.youtubeIds : [];
    const requestedSet = new Set<string>(
      requestedIdsRaw
        .filter((id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id.trim()))
        .map((id: string) => id.trim())
    );

    const targets: Array<{ youtubeId: string; kind: 'video' | 'short'; title: string; inCatalog: boolean }> = [];
    const seen = new Set<string>();

    for (const v of catalogStore.videos) {
      if (requestedSet.size > 0 && !requestedSet.has(v.youtubeId)) continue;
      if (seen.has(`video:${v.youtubeId}`)) continue;
      seen.add(`video:${v.youtubeId}`);
      targets.push({ youtubeId: v.youtubeId, kind: 'video', title: v.title, inCatalog: true });
    }
    for (const s of catalogStore.shorts) {
      if (requestedSet.size > 0 && !requestedSet.has(s.youtubeId)) continue;
      if (seen.has(`short:${s.youtubeId}`)) continue;
      seen.add(`short:${s.youtubeId}`);
      targets.push({ youtubeId: s.youtubeId, kind: 'short', title: s.title, inCatalog: true });
    }

    for (const reqId of requestedSet) {
      if (!seen.has(`video:${reqId}`) && !seen.has(`short:${reqId}`)) {
        targets.push({
          youtubeId: reqId,
          kind: 'video',
          title: `Video ${reqId}`,
          inCatalog: false,
        });
      }
    }

    const cappedTargets = targets.slice(0, 1500);
    const results: Array<{
      youtubeId: string;
      kind: 'video' | 'short';
      title: string;
      inCatalog: boolean;
      playable: boolean;
      status: 'verified' | 'unplayable' | 'missing';
      reason: string;
    }> = [];

    const checkOne = async (target: (typeof cappedTargets)[number]) => {
      if (!target.inCatalog) {
        return {
          ...target,
          playable: false,
          status: 'missing' as const,
          reason: 'Not found in saved catalog',
        };
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      try {
        const watchUrl =
          target.kind === 'short'
            ? `https://www.youtube.com/shorts/${target.youtubeId}`
            : `https://www.youtube.com/watch?v=${target.youtubeId}`;
        const oembedRes = await fetch(
          `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
          {
            signal: controller.signal,
            headers: { 'User-Agent': YT_UA },
          }
        );
        if (oembedRes.ok) {
          return {
            ...target,
            playable: true,
            status: 'verified' as const,
            reason: 'Loaded & Playable',
          };
        }
        if (oembedRes.status === 401 || oembedRes.status === 403) {
          return {
            ...target,
            playable: false,
            status: 'unplayable' as const,
            reason: 'Embed disabled by uploader',
          };
        }
        if (oembedRes.status === 404) {
          return {
            ...target,
            playable: false,
            status: 'unplayable' as const,
            reason: 'Unavailable or removed on YouTube',
          };
        }
        return {
          ...target,
          playable: false,
          status: 'unplayable' as const,
          reason: `YouTube returned HTTP ${oembedRes.status}`,
        };
      } catch {
        return {
          ...target,
          playable: false,
          status: 'unplayable' as const,
          reason: 'Verification timed out',
        };
      } finally {
        clearTimeout(timer);
      }
    };

    for (let i = 0; i < cappedTargets.length; i += 35) {
      const batch = cappedTargets.slice(i, i + 35);
      const batchResults = await Promise.all(batch.map(checkOne));
      results.push(...batchResults);
    }

    const verifiedCount = results.filter((r) => r.status === 'verified').length;
    const issueCount = results.length - verifiedCount;

    res.json({
      checkedAt: new Date().toISOString(),
      totalChecked: results.length,
      verifiedCount,
      issueCount,
      results,
    });
  });

  app.post('/api/admin/catalog/remove-batch', requireAdmin, (req, res) => {
    const rawIds: unknown[] = Array.isArray(req.body?.youtubeIds) ? req.body.youtubeIds : [];
    const targetIds = new Set<string>(
      rawIds
        .filter((id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9_-]{11}$/.test(id.trim()))
        .map((id: string) => id.trim())
    );
    if (targetIds.size === 0) {
      res.status(400).json({ error: 'No valid video IDs provided' });
      return;
    }

    const prevTotal = catalogStore.videos.length + catalogStore.shorts.length;
    catalogStore = {
      videos: catalogStore.videos.filter((v) => !targetIds.has(v.youtubeId)),
      shorts: catalogStore.shorts.filter((s) => !targetIds.has(s.youtubeId)),
    };
    saveCatalog();
    const newTotal = catalogStore.videos.length + catalogStore.shorts.length;

    res.json({
      removedCount: Math.max(0, prevTotal - newTotal),
      totalVideos: catalogStore.videos.length,
      totalShorts: catalogStore.shorts.length,
    });
  });

  app.delete('/api/admin/catalog/:kind/:id', requireAdmin, (req, res) => {
    const kind = req.params.kind;
    const targetId = String(req.params.id || '').trim();
    if (kind === 'video') {
      const result = deleteVideoFromStore(targetId);
      if (!result.valid) {
        res.status(400).json({ error: 'Invalid video id' });
        return;
      }
      if (!result.deleted) {
        res.status(404).json({ error: 'Video not found' });
        return;
      }
    } else if (kind === 'short') {
      const before = catalogStore.shorts.length;
      const nextShorts = catalogStore.shorts.filter(
        (s) => s.id !== targetId && s.youtubeId !== targetId
      );
      if (nextShorts.length === before) {
        res.status(404).json({ error: 'Short not found' });
        return;
      }
      catalogStore = {
        ...catalogStore,
        shorts: nextShorts,
      };
      saveCatalog();
    } else {
      res.status(400).json({ error: 'Invalid catalog type' });
      return;
    }
    res.json({
      totalVideos: catalogStore.videos.length,
      totalShorts: catalogStore.shorts.length,
    });
  });

  app.post('/api/admin/videos', requireAdmin, async (req, res) => {
    const rawVideoInput =
      typeof req.body?.videoUrl === 'string' && req.body.videoUrl.trim()
        ? req.body.videoUrl.trim()
        : typeof req.body?.youtubeUrl === 'string'
          ? req.body.youtubeUrl.trim()
          : '';
    const parsedSource = parseUniversalVideoInputServer(rawVideoInput);
    if (!parsedSource) {
      res.status(400).json({
        error:
          'Enter a valid video URL (YouTube, TikTok, Instagram, Facebook, X, Reddit, Rumble, Pinterest, Twitch, VK, Vimeo, Dailymotion, MP4/M3U8) or a valid <iframe> embed code',
      });
      return;
    }

    if (
      parsedSource.youtubeId &&
      catalogStore.videos.some((v) => v.youtubeId === parsedSource.youtubeId)
    ) {
      res.status(409).json({ error: 'This YouTube video is already in your catalog' });
      return;
    }
    if (
      !parsedSource.youtubeId &&
      catalogStore.videos.some(
        (v) =>
          v.sourceUrl === parsedSource.sourceUrl ||
          (v.embedUrl && v.embedUrl === parsedSource.embedUrl)
      )
    ) {
      res.status(409).json({ error: 'This video URL is already in your catalog' });
      return;
    }

    let rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    let channelHint = PLATFORM_DEFAULT_TITLES[parsedSource.platform].replace(/\s+Video.*$/, '') || 'Popaholics TV';
    let autoThumb = parsedSource.thumbnailUrl;
    let resolvedEmbedUrl = parsedSource.embedUrl;

    if (parsedSource.platform === 'youtube' && parsedSource.youtubeId) {
      if (!rawTitle) {
        const oembed = await lookupYoutubeOembed(parsedSource.youtubeId, false);
        rawTitle = oembed?.title || `Video ${parsedSource.youtubeId}`;
        channelHint = oembed?.channelHint || 'Skincare Studio';
      } else {
        channelHint = 'Skincare Studio';
      }
    } else {
      const meta = await lookupMultiPlatformOembed(parsedSource);
      if (!rawTitle && meta.title) rawTitle = meta.title;
      if (meta.author) channelHint = meta.author;
      if (!autoThumb && meta.thumbnailUrl) autoThumb = meta.thumbnailUrl;
      if (meta.embedUrl) resolvedEmbedUrl = meta.embedUrl;
    }

    const customThumbnailRaw =
      typeof req.body?.customThumbnailUrl === 'string' ? req.body.customThumbnailUrl.trim() : '';
    if (customThumbnailRaw && !isSafeHttpUrlServer(customThumbnailRaw)) {
      res.status(400).json({ error: 'Custom Thumbnail URL must be a valid http(s) URL' });
      return;
    }

    const fallbackTitle = PLATFORM_DEFAULT_TITLES[parsedSource.platform];
    const title = cleanVideoTitle((rawTitle || fallbackTitle).slice(0, 180));
    const category: CategoryKey = VALID_CATEGORIES.has(req.body?.category)
      ? (req.body.category as CategoryKey)
      : classifyVideo(title);
    const customSlug = typeof req.body?.slug === 'string' ? req.body.slug.trim() : '';
    const usedSlugs = new Set(catalogStore.videos.map((v) => v.slug));
    const idSeed = parsedSource.youtubeId
      ? parsedSource.youtubeId
      : crypto
          .createHash('sha1')
          .update(`${parsedSource.platform}:${resolvedEmbedUrl}`)
          .digest('hex')
          .slice(0, 10);
    const slug = makeUniqueSlug(customSlug || title, usedSlugs, idSeed);
    const description =
      typeof req.body?.description === 'string'
        ? req.body.description
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/<style[\s\S]*?<\/style>/gi, '')
            .replace(/<(?:iframe|object|embed|svg|math|form|input|button|textarea|select)[^>]*>[\s\S]*?<\/(?:iframe|object|embed|svg|math|form|input|button|textarea|select)>/gi, '')
            .replace(/\bon\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
            .replace(/javascript:/gi, '')
            .trim()
            .slice(0, 60000)
        : '';
    const tagsRaw = Array.isArray(req.body?.tags)
      ? req.body.tags
      : typeof req.body?.tags === 'string'
        ? req.body.tags.split(',').map((t: string) => t.trim())
        : [];
    const tags = (tagsRaw as string[])
      .filter((t) => typeof t === 'string' && t.trim())
      .map((t) => t.trim().slice(0, 32))
      .slice(0, 8);

    const newVideo: VideoItem = {
      id: parsedSource.youtubeId ? `yt-${parsedSource.youtubeId}` : `ext-${parsedSource.platform}-${idSeed}`,
      wpId: Date.now(),
      youtubeId: parsedSource.youtubeId,
      platform: parsedSource.platform,
      embedUrl: resolvedEmbedUrl,
      customThumbnailUrl: customThumbnailRaw || undefined,
      slug,
      title,
      description: description || undefined,
      category,
      categoryLabel: CATEGORY_LABELS[category],
      publishedAt: new Date().toISOString(),
      sourceUrl: parsedSource.sourceUrl,
      thumbnailUrl: customThumbnailRaw || autoThumb,
      channelHint,
      tags,
      isShort: parsedSource.isShort || undefined,
      pinned: Boolean(req.body?.pinned),
    };

    catalogStore = {
      ...catalogStore,
      videos: [newVideo, ...catalogStore.videos],
    };
    saveCatalog();
    res.json({ video: withViewCount(newVideo), totalVideos: catalogStore.videos.length });
  });

  app.patch('/api/admin/catalog/video/:id', requireAdmin, async (req, res) => {
    const targetId = String(req.params.id || '').trim();
    const idx = catalogStore.videos.findIndex(
      (v) => v.id === targetId || (v.youtubeId && v.youtubeId === targetId)
    );
    if (idx === -1) {
      res.status(404).json({ error: 'Video not found' });
      return;
    }

    const existing = catalogStore.videos[idx];
    const nextTitle =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 180)
        : existing.title;
    const nextDesc =
      typeof req.body?.description === 'string'
        ? req.body.description
            .replace(/<script[\s\S]*?<\/script>/gi, '')
            .replace(/<style[\s\S]*?<\/style>/gi, '')
            .replace(/<(?:iframe|object|embed|svg|math|form|input|button|textarea|select)[^>]*>[\s\S]*?<\/(?:iframe|object|embed|svg|math|form|input|button|textarea|select)>/gi, '')
            .replace(/\bon\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
            .replace(/javascript:/gi, '')
            .trim()
            .slice(0, 60000)
        : existing.description;
    const nextCategory: CategoryKey = VALID_CATEGORIES.has(req.body?.category)
      ? (req.body.category as CategoryKey)
      : existing.category;
    const nextPinned =
      typeof req.body?.pinned === 'boolean' ? req.body.pinned : Boolean(existing.pinned);

    let nextYoutubeId = existing.youtubeId;
    let nextPlatform: VideoPlatform | undefined = existing.platform;
    let nextEmbedUrl = existing.embedUrl;
    let nextSourceUrl = existing.sourceUrl;
    let autoThumb =
      existing.youtubeId && !existing.customThumbnailUrl
        ? `https://i.ytimg.com/vi/${existing.youtubeId}/hqdefault.jpg`
        : existing.thumbnailUrl;

    const rawVideoInput =
      typeof req.body?.videoUrl === 'string'
        ? req.body.videoUrl.trim()
        : typeof req.body?.sourceUrl === 'string'
          ? req.body.sourceUrl.trim()
          : '';
    if (rawVideoInput && rawVideoInput !== existing.sourceUrl && rawVideoInput !== existing.embedUrl) {
      const parsedSource = parseUniversalVideoInputServer(rawVideoInput);
      if (!parsedSource) {
        res.status(400).json({
          error: 'Enter a valid video URL from a supported platform or a valid <iframe> embed code',
        });
        return;
      }
      nextYoutubeId = parsedSource.youtubeId;
      nextPlatform = parsedSource.platform;
      nextEmbedUrl = parsedSource.embedUrl;
      nextSourceUrl = parsedSource.sourceUrl;
      autoThumb = parsedSource.thumbnailUrl;
      if (parsedSource.platform !== 'youtube') {
        const meta = await lookupMultiPlatformOembed(parsedSource);
        if (meta.embedUrl) nextEmbedUrl = meta.embedUrl;
        if (!autoThumb && meta.thumbnailUrl) autoThumb = meta.thumbnailUrl;
      }
    }

    let nextCustomThumb = existing.customThumbnailUrl;
    let nextThumbnailUrl = existing.thumbnailUrl;
    if (typeof req.body?.customThumbnailUrl === 'string') {
      const trimmedThumb = req.body.customThumbnailUrl.trim();
      if (trimmedThumb) {
        if (!isSafeHttpUrlServer(trimmedThumb)) {
          res.status(400).json({ error: 'Custom Thumbnail URL must be a valid http(s) URL' });
          return;
        }
        nextCustomThumb = trimmedThumb;
        nextThumbnailUrl = trimmedThumb;
      } else {
        nextCustomThumb = undefined;
        nextThumbnailUrl = autoThumb || '';
      }
    } else if (rawVideoInput && !nextCustomThumb && autoThumb) {
      nextThumbnailUrl = autoThumb;
    }

    let nextSlug = existing.slug;
    if (typeof req.body?.slug === 'string' && req.body.slug.trim()) {
      const used = new Set(
        catalogStore.videos.filter((v) => v.id !== existing.id).map((v) => v.slug)
      );
      nextSlug = makeUniqueSlug(req.body.slug.trim(), used, nextYoutubeId || existing.id);
    }

    const updated: VideoItem = {
      ...existing,
      youtubeId: nextYoutubeId,
      platform: nextPlatform,
      embedUrl: nextEmbedUrl,
      sourceUrl: nextSourceUrl,
      customThumbnailUrl: nextCustomThumb,
      thumbnailUrl: nextThumbnailUrl,
      title: nextTitle,
      description: nextDesc || undefined,
      category: nextCategory,
      categoryLabel: CATEGORY_LABELS[nextCategory],
      slug: nextSlug,
      pinned: nextPinned,
    };

    const nextVideos = [...catalogStore.videos];
    nextVideos[idx] = updated;
    catalogStore = { ...catalogStore, videos: nextVideos };
    saveCatalog();
    res.json({ video: withViewCount(updated) });
  });

  app.post('/api/admin/import/wordpress', requireAdmin, (req, res) => {
    const format = req.body?.format === 'xml' ? 'xml' : 'json';
    const rawItems: Array<{
      title: string;
      slug: string;
      youtubeId: string;
      description: string;
      category: CategoryKey;
      publishedAt: string;
      tags: string[];
    }> = [];

    if (format === 'xml') {
      const content = typeof req.body?.content === 'string' ? req.body.content : '';
      if (!content.trim()) {
        res.status(400).json({ error: 'WordPress XML content is required' });
        return;
      }
      rawItems.push(...parseWordPressXmlItems(content));
    } else {
      const list = Array.isArray(req.body?.items)
        ? req.body.items
        : Array.isArray(req.body)
          ? req.body
          : [];
      for (const entry of (list as Array<Record<string, unknown>>).slice(0, 2000)) {
        if (!entry || typeof entry !== 'object') continue;
        const ytCandidate =
          (typeof entry.youtubeId === 'string' && entry.youtubeId) ||
          (typeof entry.youtubeUrl === 'string' && entry.youtubeUrl) ||
          (typeof entry.embedUrl === 'string' && entry.embedUrl) ||
          (typeof entry.url === 'string' && entry.url) ||
          (typeof entry.content === 'string' && entry.content) ||
          (typeof (entry.content as Record<string, unknown> | undefined)?.rendered === 'string'
            ? ((entry.content as Record<string, unknown>).rendered as string)
            : '');
        const ytId = extractYoutubeIdFromAnyText(ytCandidate);
        if (!ytId) continue;

        const rawTitle =
          typeof entry.title === 'string'
            ? entry.title
            : typeof (entry.title as Record<string, unknown> | undefined)?.rendered === 'string'
              ? ((entry.title as Record<string, unknown>).rendered as string)
              : `Video ${ytId}`;
        const title = cleanVideoTitle(stripCdataAndHtml(rawTitle)).slice(0, 180);

        let slugStr =
          (typeof entry.slug === 'string' && entry.slug) ||
          (typeof entry.post_name === 'string' && entry.post_name) ||
          '';
        if (!slugStr && typeof entry.link === 'string') {
          try {
            const u = new URL(entry.link);
            const segs = u.pathname.split('/').filter(Boolean);
            slugStr = segs[segs.length - 1] || '';
          } catch {
            slugStr = '';
          }
        }
        const descRaw =
          typeof entry.description === 'string'
            ? entry.description
            : typeof entry.excerpt === 'string'
              ? entry.excerpt
              : typeof (entry.excerpt as Record<string, unknown> | undefined)?.rendered === 'string'
                ? ((entry.excerpt as Record<string, unknown>).rendered as string)
                : '';
        const publishedRaw =
          typeof entry.publishedAt === 'string'
            ? entry.publishedAt
            : typeof entry.date_gmt === 'string'
              ? entry.date_gmt
              : typeof entry.date === 'string'
                ? entry.date
                : '';
        const publishedAt =
          publishedRaw && !Number.isNaN(Date.parse(publishedRaw))
            ? new Date(publishedRaw).toISOString()
            : new Date().toISOString();
        const category = VALID_CATEGORIES.has(entry.category as CategoryKey)
          ? (entry.category as CategoryKey)
          : classifyVideo(title);
        const tags = Array.isArray(entry.tags)
          ? entry.tags.filter((t): t is string => typeof t === 'string').slice(0, 6)
          : extractHashtags(title);

        rawItems.push({
          title,
          slug: slugifyText(slugStr || title, `video-${ytId.toLowerCase()}`),
          youtubeId: ytId,
          description: stripCdataAndHtml(descRaw).slice(0, 320),
          category,
          publishedAt,
          tags,
        });
      }
    }

    if (rawItems.length === 0) {
      res.status(400).json({ error: 'No valid posts with YouTube videos found in the uploaded file' });
      return;
    }

    const existingYtIds = new Set(catalogStore.videos.map((v) => v.youtubeId));
    const usedSlugs = new Set(catalogStore.videos.map((v) => v.slug));
    const added: VideoItem[] = [];
    let skippedDuplicates = 0;
    let wpCounter = Date.now();

    for (const item of rawItems) {
      if (existingYtIds.has(item.youtubeId)) {
        skippedDuplicates++;
        continue;
      }
      existingYtIds.add(item.youtubeId);
      const uniqueSlug = makeUniqueSlug(item.slug, usedSlugs, item.youtubeId);
      wpCounter++;
      added.push({
        id: `yt-${item.youtubeId}`,
        wpId: wpCounter,
        youtubeId: item.youtubeId,
        slug: uniqueSlug,
        title: item.title,
        description: item.description || undefined,
        category: item.category,
        categoryLabel: CATEGORY_LABELS[item.category],
        publishedAt: item.publishedAt,
        sourceUrl: `https://www.youtube.com/watch?v=${item.youtubeId}`,
        thumbnailUrl: `https://i.ytimg.com/vi/${item.youtubeId}/hqdefault.jpg`,
        channelHint: 'Popaholics TV',
        tags: item.tags,
      });
    }

    catalogStore = {
      ...catalogStore,
      videos: [...added, ...catalogStore.videos],
    };
    saveCatalog();

    res.json({
      importedCount: added.length,
      skippedDuplicates,
      totalVideos: catalogStore.videos.length,
      sampleSlugs: added.slice(0, 5).map((v) => `/${v.slug}/`),
      videos: added.map(withViewCount),
    });
  });

  // --- Admin Ads & Settings Routes ---
  app.get('/api/admin/ads', requireAdmin, (_req, res) => {
    res.json(adsConfig);
  });

  app.put('/api/admin/ads', requireAdmin, (req, res) => {
    const incoming = req.body as Partial<AdsConfig>;
    const defaults = defaultAdsConfig();

    const mergeSidebar = (id: SidebarSlotId): SidebarAdConfig => {
      const current = adsConfig.sidebar[id];
      const next = incoming.sidebar?.[id];
      if (!next) return current;
      return {
        ...normalizeSidebarSlot(id, next, defaults.sidebar[id].label),
        views: current.views,
        clicks: current.clicks,
      };
    };

    const existingStatsMap = new Map<string, { views: number; clicks: number }>();
    for (const ad of adsConfig.inFeedAds) {
      existingStatsMap.set(ad.id, { views: ad.views, clicks: ad.clicks });
    }

    const nextInFeed = Array.isArray(incoming.inFeedAds)
      ? incoming.inFeedAds.map((raw, idx) => {
          const normalized = normalizeInFeedAd(raw, idx);
          const prevStats = existingStatsMap.get(normalized.id);
          return prevStats
            ? { ...normalized, views: prevStats.views, clicks: prevStats.clicks }
            : normalized;
        })
      : adsConfig.inFeedAds;

    adsConfig = {
      sidebar: {
        left1: mergeSidebar('left1'),
        left2: mergeSidebar('left2'),
        right1: mergeSidebar('right1'),
        right2: mergeSidebar('right2'),
      },
      inFeedInterval:
        typeof incoming.inFeedInterval === 'number'
          ? Math.min(30, Math.max(1, Math.floor(incoming.inFeedInterval)))
          : adsConfig.inFeedInterval,
      inFeedAds: nextInFeed,
    };
    saveAdsConfigImmediate();
    res.json(adsConfig);
  });

  app.post('/api/admin/ads/bulk', requireAdmin, (req, res) => {
    const itemsRaw = Array.isArray(req.body?.items) ? req.body.items : [];
    if (itemsRaw.length === 0) {
      res.status(400).json({ error: 'No ad items provided' });
      return;
    }
    const added: InFeedAdItem[] = [];
    for (let i = 0; i < itemsRaw.length && i < 500; i++) {
      const raw = itemsRaw[i] as Partial<InFeedAdItem>;
      if (!raw || typeof raw !== 'object') continue;
      added.push(
        normalizeInFeedAd(
          {
            ...raw,
            id: `infeed-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
            views: 0,
            clicks: 0,
          },
          i
        )
      );
    }
    adsConfig = {
      ...adsConfig,
      inFeedAds: [...adsConfig.inFeedAds, ...added],
    };
    saveAdsConfigImmediate();
    res.json({ addedCount: added.length, adsConfig });
  });

  app.post('/api/admin/ads/:adId/reset', requireAdmin, (req, res) => {
    const adId = String(req.params.adId || '').trim();
    if (adId === 'left1' || adId === 'left2' || adId === 'right1' || adId === 'right2') {
      adsConfig.sidebar[adId].views = 0;
      adsConfig.sidebar[adId].clicks = 0;
      saveAdsConfigImmediate();
      res.json(adsConfig);
      return;
    }
    const idx = adsConfig.inFeedAds.findIndex((a) => a.id === adId);
    if (idx === -1) {
      res.status(404).json({ error: 'Ad not found' });
      return;
    }
    adsConfig.inFeedAds[idx] = { ...adsConfig.inFeedAds[idx], views: 0, clicks: 0 };
    saveAdsConfigImmediate();
    res.json(adsConfig);
  });

  app.delete('/api/admin/ads/infeed/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id || '').trim();
    adsConfig = {
      ...adsConfig,
      inFeedAds: adsConfig.inFeedAds.filter((a) => a.id !== id),
    };
    saveAdsConfigImmediate();
    res.json(adsConfig);
  });

  app.get('/api/admin/settings', requireAdmin, (_req, res) => {
    res.json({
      ...siteSettings,
      ...getYoutubeApiKeyMeta(),
    });
  });

  app.put('/api/admin/settings', requireAdmin, (req, res) => {
    const incoming = req.body as Partial<SiteSettings> & {
      youtubeApiKey?: string;
      clearYoutubeApiKey?: boolean;
    };
    const defaults = defaultSiteSettings();
    siteSettings = {
      siteTitle:
        typeof incoming.siteTitle === 'string' && incoming.siteTitle.trim()
          ? incoming.siteTitle.trim().slice(0, 120)
          : defaults.siteTitle,
      metaDescription:
        typeof incoming.metaDescription === 'string' && incoming.metaDescription.trim()
          ? incoming.metaDescription.trim().slice(0, 320)
          : defaults.metaDescription,
      footerDisclosure:
        typeof incoming.footerDisclosure === 'string'
          ? incoming.footerDisclosure.trim().slice(0, 500)
          : defaults.footerDisclosure,
      copyrightText:
        typeof incoming.copyrightText === 'string' && incoming.copyrightText.trim()
          ? incoming.copyrightText.trim().slice(0, 180)
          : defaults.copyrightText,
    };
    saveSiteSettings();

    if (incoming.clearYoutubeApiKey === true) {
      saveYoutubeApiKey('');
    } else if (typeof incoming.youtubeApiKey === 'string' && incoming.youtubeApiKey.trim()) {
      saveYoutubeApiKey(incoming.youtubeApiKey.trim().slice(0, 160));
    }

    res.json({
      ...siteSettings,
      ...getYoutubeApiKeyMeta(),
    });
  });

  app.get('/api/admin/messages', requireAdmin, (_req, res) => {
    const messages = loadContactMessages();
    const unreadCount = messages.filter((m) => !m.read).length;
    res.json({ messages, unreadCount });
  });

  app.patch('/api/admin/messages/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id || '').trim();
    const messages = loadContactMessages();
    const idx = messages.findIndex((m) => m.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'Message not found' });
      return;
    }
    const nextRead =
      typeof req.body?.read === 'boolean' ? req.body.read : !messages[idx].read;
    const updated = { ...messages[idx], read: nextRead };
    const nextList = messages.map((m, i) => (i === idx ? updated : m));
    writeJsonAtomic(CONTACT_MESSAGES_FILE, { messages: nextList });
    const unreadCount = nextList.filter((m) => !m.read).length;
    res.json({ message: updated, unreadCount });
  });

  app.delete('/api/admin/messages/:id', requireAdmin, (req, res) => {
    const id = String(req.params.id || '').trim();
    const messages = loadContactMessages();
    const nextList = messages.filter((m) => m.id !== id);
    writeJsonAtomic(CONTACT_MESSAGES_FILE, { messages: nextList });
    const unreadCount = nextList.filter((m) => !m.read).length;
    res.json({ ok: true, unreadCount });
  });

  app.post('/api/admin/catalog/clear', requireAdmin, (req, res) => {
    const scope =
      req.body?.scope === 'videos' || req.body?.scope === 'shorts' || req.body?.scope === 'all'
        ? req.body.scope
        : 'all';
    if (scope === 'videos') {
      catalogStore = { ...catalogStore, videos: [] };
    } else if (scope === 'shorts') {
      catalogStore = { ...catalogStore, shorts: [] };
    } else {
      catalogStore = { videos: [], shorts: [] };
    }
    saveCatalog();
    res.json({
      totalVideos: catalogStore.videos.length,
      totalShorts: catalogStore.shorts.length,
    });
  });

  const httpServer = http.createServer(app);
  const isDev =
    process.argv.includes('--dev') || process.env.NODE_ENV === 'development';
  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'custom',
    });
    app.use(vite.middlewares);
    app.get('*', async (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const seoHtml = injectRouteSeoHtml(transformed, req.path, getPublicOrigin(req));
        res.status(200).set({ 'Content-Type': 'text/html' }).end(seoHtml);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        const rawHtml = fs.readFileSync(indexHtml, 'utf8');
        const seoHtml = injectRouteSeoHtml(rawHtml, req.path, getPublicOrigin(req));
        res.status(200).set({ 'Content-Type': 'text/html' }).end(seoHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Popaholics TV server listening on http://localhost:${PORT}`);
  });
}

startServer();
