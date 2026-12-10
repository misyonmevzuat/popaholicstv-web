import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  writeBatch,
  type DocumentData,
  type Query,
  type QueryDocumentSnapshot,
  type QuerySnapshot,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import type { ShortItem, VideoCategoryId, VideoItem, VideoPlatform } from '../types';

const VALID_VIDEO_CATEGORIES = new Set<Exclude<VideoCategoryId, 'all' | 'for-you'>>([
  'blackheads',
  'cysts',
  'acne',
  'spa',
  'pores',
]);

const CATEGORY_LABELS: Record<Exclude<VideoCategoryId, 'all' | 'for-you'>, string> = {
  blackheads: 'Blackheads',
  cysts: 'Cysts & Lipomas',
  acne: 'Acne Treatments',
  spa: 'Relaxing Spa',
  pores: 'Pores & Sebum',
};

const VALID_PLATFORMS = new Set<VideoPlatform>([
  'youtube',
  'tiktok',
  'instagram',
  'facebook',
  'twitter',
  'reddit',
  'rumble',
  'pinterest',
  'twitch',
  'vk',
  'vimeo',
  'dailymotion',
  'direct',
  'iframe',
]);

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export interface CloudCatalogState {
  cloudVideos: VideoItem[];
  deletedIds: Set<string>;
  cloudVideoIds: Set<string>;
}

export function isValidFirestoreDocId(id: string): boolean {
  return SAFE_ID_REGEX.test(id);
}

export function isVideoDeletedInCloud(
  video: Pick<VideoItem, 'id' | 'youtubeId'>,
  deletedIds: Set<string>
): boolean {
  if (deletedIds.size === 0) return false;
  if (video.id && deletedIds.has(video.id)) return true;
  if (video.youtubeId) {
    if (deletedIds.has(video.youtubeId)) return true;
    if (deletedIds.has(`yt-${video.youtubeId}`)) return true;
  }
  return false;
}

function sanitizeVideoId(rawId: string, youtubeId: string): string {
  const cleaned = rawId.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  if (SAFE_ID_REGEX.test(cleaned)) return cleaned;
  if (youtubeId && SAFE_ID_REGEX.test(`yt-${youtubeId}`)) {
    return `yt-${youtubeId}`;
  }
  return `vid-${Date.now()}`;
}

function toCloudVideoFields(video: VideoItem) {
  const youtubeId = typeof video.youtubeId === 'string' ? video.youtubeId.trim().slice(0, 64) : '';
  const id = sanitizeVideoId(video.id || (youtubeId ? `yt-${youtubeId}` : `vid-${Date.now()}`), youtubeId);
  const platform: VideoPlatform =
    video.platform && VALID_PLATFORMS.has(video.platform)
      ? video.platform
      : youtubeId
        ? 'youtube'
        : 'iframe';
  const category: Exclude<VideoCategoryId, 'all' | 'for-you'> = VALID_VIDEO_CATEGORIES.has(video.category)
    ? video.category
    : 'blackheads';
  const categoryLabel = (video.categoryLabel || CATEGORY_LABELS[category]).trim().slice(0, 60) || CATEGORY_LABELS[category];
  const title = (video.title || 'Skincare Extraction Video').trim().slice(0, 200) || 'Skincare Extraction Video';
  const slug = (video.slug || id).trim().slice(0, 128) || id;
  const sourceUrl = (video.sourceUrl || (youtubeId ? `https://www.youtube.com/watch?v=${youtubeId}` : '')).trim().slice(0, 2000);
  const embedUrl = (video.embedUrl || (youtubeId ? `https://www.youtube.com/embed/${youtubeId}` : sourceUrl)).trim().slice(0, 2000);
  const customThumbnailUrl = (video.customThumbnailUrl || '').trim().slice(0, 2000);
  const thumbnailUrl = (
    video.thumbnailUrl ||
    customThumbnailUrl ||
    (youtubeId ? `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg` : '')
  ).trim().slice(0, 2000);
  const publishedAt = (video.publishedAt || new Date().toISOString()).trim().slice(0, 64);
  const description = (video.description || '').trim().slice(0, 600);
  const channelHint = (video.channelHint || '').trim().slice(0, 100);
  const tags = Array.isArray(video.tags)
    ? video.tags
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 40))
        .slice(0, 10)
    : [];
  const wpId =
    typeof video.wpId === 'number' && Number.isFinite(video.wpId) && video.wpId >= 0
      ? Math.floor(video.wpId)
      : Date.now();
  const viewCount =
    typeof video.viewCount === 'number' && Number.isFinite(video.viewCount) && video.viewCount >= 0
      ? Math.floor(video.viewCount)
      : 0;

  return {
    id,
    wpId,
    youtubeId,
    platform,
    embedUrl,
    customThumbnailUrl,
    slug,
    title,
    description,
    category,
    categoryLabel,
    publishedAt,
    sourceUrl,
    thumbnailUrl,
    channelHint,
    tags,
    isShort: Boolean(video.isShort),
    pinned: Boolean(video.pinned),
    viewCount,
  };
}

function docToVideoItem(data: Record<string, unknown>, docId: string): VideoItem | null {
  if (typeof data.title !== 'string' || typeof data.slug !== 'string') return null;
  const youtubeId = typeof data.youtubeId === 'string' ? data.youtubeId : '';
  const category = VALID_VIDEO_CATEGORIES.has(data.category as Exclude<VideoCategoryId, 'all' | 'for-you'>)
    ? (data.category as Exclude<VideoCategoryId, 'all' | 'for-you'>)
    : 'blackheads';
  const platform = VALID_PLATFORMS.has(data.platform as VideoPlatform)
    ? (data.platform as VideoPlatform)
    : youtubeId
      ? 'youtube'
      : 'iframe';
  const customThumbnailUrl =
    typeof data.customThumbnailUrl === 'string' && data.customThumbnailUrl.trim()
      ? data.customThumbnailUrl.trim()
      : undefined;
  const description =
    typeof data.description === 'string' && data.description.trim()
      ? data.description.trim()
      : undefined;

  return {
    id: typeof data.id === 'string' && data.id ? data.id : docId,
    wpId: typeof data.wpId === 'number' ? data.wpId : 0,
    youtubeId,
    platform,
    embedUrl: typeof data.embedUrl === 'string' && data.embedUrl ? data.embedUrl : undefined,
    customThumbnailUrl,
    slug: data.slug,
    title: data.title,
    description,
    category,
    categoryLabel:
      typeof data.categoryLabel === 'string' && data.categoryLabel
        ? data.categoryLabel
        : CATEGORY_LABELS[category],
    publishedAt: typeof data.publishedAt === 'string' ? data.publishedAt : new Date().toISOString(),
    sourceUrl: typeof data.sourceUrl === 'string' ? data.sourceUrl : '',
    thumbnailUrl: typeof data.thumbnailUrl === 'string' ? data.thumbnailUrl : '',
    channelHint: typeof data.channelHint === 'string' ? data.channelHint : '',
    tags: Array.isArray(data.tags) ? data.tags.filter((t): t is string => typeof t === 'string') : [],
    isShort: Boolean(data.isShort) || undefined,
    pinned: Boolean(data.pinned) || undefined,
    viewCount: typeof data.viewCount === 'number' ? data.viewCount : 0,
  };
}

const CLOUD_PAGE_SIZE = 500;
const CLOUD_MAX_PAGES = 20;

async function fetchCollectionPaginated(
  collectionName: string
): Promise<QueryDocumentSnapshot<DocumentData>[]> {
  const allDocs: QueryDocumentSnapshot<DocumentData>[] = [];
  let lastDoc: QueryDocumentSnapshot<DocumentData> | null = null;

  for (let pageIdx = 0; pageIdx < CLOUD_MAX_PAGES; pageIdx++) {
    const q: Query<DocumentData> = lastDoc
      ? query(
          collection(db, collectionName),
          orderBy(documentId()),
          startAfter(lastDoc),
          limit(CLOUD_PAGE_SIZE)
        )
      : query(collection(db, collectionName), orderBy(documentId()), limit(CLOUD_PAGE_SIZE));
    const snap: QuerySnapshot<DocumentData> = await getDocs(q);
    allDocs.push(...snap.docs);
    if (snap.docs.length < CLOUD_PAGE_SIZE) break;
    lastDoc = snap.docs[snap.docs.length - 1];
  }

  return allDocs;
}

export async function fetchCloudCatalogState(): Promise<CloudCatalogState> {
  let cloudDocs: QueryDocumentSnapshot<DocumentData>[] = [];
  try {
    cloudDocs = await fetchCollectionPaginated('cloud_videos');
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'cloud_videos');
  }

  let deletedDocs: QueryDocumentSnapshot<DocumentData>[] = [];
  try {
    deletedDocs = await fetchCollectionPaginated('deleted_videos');
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'deleted_videos');
  }

  const deletedIds = new Set<string>();
  for (const docSnap of deletedDocs) {
    const data = docSnap.data() as { videoId?: unknown };
    const vid = typeof data.videoId === 'string' && data.videoId ? data.videoId : docSnap.id;
    if (vid) deletedIds.add(vid);
  }

  const cloudVideos: VideoItem[] = [];
  const cloudVideoIds = new Set<string>();
  for (const docSnap of cloudDocs) {
    const item = docToVideoItem(docSnap.data() as Record<string, unknown>, docSnap.id);
    if (!item) continue;
    if (isVideoDeletedInCloud(item, deletedIds)) continue;
    cloudVideos.push(item);
    cloudVideoIds.add(item.id);
  }

  cloudVideos.sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    return b.publishedAt.localeCompare(a.publishedAt);
  });

  return { cloudVideos, deletedIds, cloudVideoIds };
}

export async function saveCloudVideo(
  video: VideoItem,
  options?: { knownDeletedIds?: Set<string> }
): Promise<VideoItem> {
  const fields = toCloudVideoFields(video);
  const videoRef = doc(db, 'cloud_videos', fields.id);

  try {
    const existingSnap = await getDoc(videoRef);
    if (existingSnap.exists()) {
      const { id: _ignoredId, ...updatableFields } = fields;
      await updateDoc(videoRef, {
        ...updatableFields,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(videoRef, {
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `cloud_videos/${fields.id}`);
  }

  if (!options?.knownDeletedIds || options.knownDeletedIds.has(fields.id)) {
    try {
      await deleteDoc(doc(db, 'deleted_videos', fields.id));
    } catch {
      // ignore if tombstone didn't exist or non-critical
    }
  }

  return {
    ...video,
    id: fields.id,
    wpId: fields.wpId,
    youtubeId: fields.youtubeId,
    platform: fields.platform,
    embedUrl: fields.embedUrl || undefined,
    customThumbnailUrl: fields.customThumbnailUrl || undefined,
    slug: fields.slug,
    title: fields.title,
    description: fields.description || undefined,
    category: fields.category,
    categoryLabel: fields.categoryLabel,
    publishedAt: fields.publishedAt,
    sourceUrl: fields.sourceUrl,
    thumbnailUrl: fields.thumbnailUrl,
    channelHint: fields.channelHint,
    tags: fields.tags,
    isShort: fields.isShort || undefined,
    pinned: fields.pinned || undefined,
    viewCount: fields.viewCount,
  };
}

export async function saveCloudVideosBatch(
  videos: VideoItem[],
  knownCloudIds?: Set<string>,
  knownDeletedIds?: Set<string>
): Promise<number> {
  if (videos.length === 0) return 0;

  let existingIds = knownCloudIds;
  let deletedIds = knownDeletedIds;
  if (!existingIds) {
    try {
      const state = await fetchCloudCatalogState();
      existingIds = state.cloudVideoIds;
      if (!deletedIds) deletedIds = state.deletedIds;
    } catch {
      existingIds = new Set<string>();
    }
  }

  let savedCount = 0;
  const CHUNK_SIZE = 180;
  for (let i = 0; i < videos.length; i += CHUNK_SIZE) {
    const slice = videos.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const video of slice) {
      const fields = toCloudVideoFields(video);
      const ref = doc(db, 'cloud_videos', fields.id);
      if (existingIds.has(fields.id)) {
        const { id: _ignoredId, ...updatableFields } = fields;
        batch.update(ref, {
          ...updatableFields,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, {
          ...fields,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        existingIds.add(fields.id);
      }
      if (deletedIds?.has(fields.id)) {
        batch.delete(doc(db, 'deleted_videos', fields.id));
        deletedIds.delete(fields.id);
      }
      savedCount++;
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'cloud_videos');
    }
  }

  return savedCount;
}

export function shortToCloudVideoItem(short: ShortItem, wpId = Date.now()): VideoItem {
  const cleanId = short.id || `short-${short.youtubeId}`;
  return {
    id: cleanId,
    wpId,
    youtubeId: short.youtubeId,
    platform: 'youtube',
    embedUrl: `https://www.youtube.com/embed/${short.youtubeId}`,
    slug: cleanId,
    title: short.title || `Short ${short.youtubeId}`,
    category: 'blackheads',
    categoryLabel: short.categoryLabel || 'Shorts',
    publishedAt: new Date().toISOString(),
    sourceUrl: `https://www.youtube.com/shorts/${short.youtubeId}`,
    thumbnailUrl: short.thumbnailUrl || `https://i.ytimg.com/vi/${short.youtubeId}/hqdefault.jpg`,
    channelHint: short.channelHint || 'Popaholics TV',
    tags: [],
    isShort: true,
    viewCount: short.viewCount ?? 0,
  };
}

export async function markVideoDeletedInCloud(
  target: Pick<VideoItem, 'id' | 'youtubeId'> | string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) {
    throw new Error('Google Admin session required for cloud deletion.');
  }

  const rawId = typeof target === 'string' ? target.trim() : target.id.trim();
  const safeIds = new Set<string>();
  if (isValidFirestoreDocId(rawId)) safeIds.add(rawId);
  if (typeof target !== 'string' && target.youtubeId) {
    const ytDocId = `yt-${target.youtubeId.trim()}`;
    if (isValidFirestoreDocId(ytDocId)) safeIds.add(ytDocId);
  }
  if (safeIds.size === 0) return;

  const batch = writeBatch(db);
  for (const id of safeIds) {
    batch.delete(doc(db, 'cloud_videos', id));
    batch.set(doc(db, 'deleted_videos', id), {
      videoId: id,
      deletedByUid: uid,
      deletedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `cloud_videos/${rawId}`);
  }
}

export async function markVideosDeletedBatch(rawIds: string[]): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || rawIds.length === 0) return;

  const uniqueIds = Array.from(
    new Set(
      rawIds
        .map((id) => id.trim())
        .flatMap((id) => (/^[a-zA-Z0-9_-]{11}$/.test(id) ? [`yt-${id}`, id] : [id]))
        .filter(isValidFirestoreDocId)
    )
  );
  if (uniqueIds.length === 0) return;

  const CHUNK_SIZE = 200;
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const slice = uniqueIds.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const id of slice) {
      batch.delete(doc(db, 'cloud_videos', id));
      batch.set(doc(db, 'deleted_videos', id), {
        videoId: id,
        deletedByUid: uid,
        deletedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'deleted_videos');
    }
  }
}

export function matchesCloudFilter(
  video: VideoItem,
  category: VideoCategoryId,
  search: string
): boolean {
  if (category !== 'all' && category !== 'for-you' && video.category !== category) {
    return false;
  }
  const q = search.trim().toLowerCase();
  if (!q) return true;
  return (
    video.title.toLowerCase().includes(q) ||
    video.categoryLabel.toLowerCase().includes(q) ||
    video.channelHint.toLowerCase().includes(q) ||
    video.slug.toLowerCase().includes(q) ||
    video.tags.some((t) => t.toLowerCase().includes(q))
  );
}

function hashItemWithSeed(id: string, seed: number): number {
  let h = (seed ^ 0x9e3779b9) >>> 0;
  for (let i = 0; i < id.length; i++) {
    h = Math.imul(h ^ id.charCodeAt(i), 2246822519) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 3266489917) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

export function deterministicShuffle<T extends { id: string }>(items: T[], seed: number): T[] {
  if (!seed || seed <= 0 || items.length <= 1) return items;
  return [...items].sort((a, b) => hashItemWithSeed(a.id, seed) - hashItemWithSeed(b.id, seed));
}

export function mergeVideosWithCloud(
  serverVideos: VideoItem[],
  cloudState: CloudCatalogState,
  options?: {
    prependCloud?: boolean;
    category?: VideoCategoryId;
    search?: string;
    seed?: number;
  }
): VideoItem[] {
  const { cloudVideos, deletedIds } = cloudState;
  const cloudById = new Map<string, VideoItem>();
  for (const cv of cloudVideos) {
    if (!cv.isShort && !isVideoDeletedInCloud(cv, deletedIds)) {
      cloudById.set(cv.id, cv);
    }
  }

  const seen = new Set<string>();
  const mergedServer: VideoItem[] = [];
  for (const sv of serverVideos) {
    if (isVideoDeletedInCloud(sv, deletedIds)) continue;
    const override = cloudById.get(sv.id);
    const resolved = override
      ? {
          ...override,
          viewCount: Math.max(override.viewCount ?? 0, sv.viewCount ?? 0),
        }
      : sv;
    if (!seen.has(resolved.id)) {
      seen.add(resolved.id);
      mergedServer.push(resolved);
    }
  }

  const seed = options?.seed ?? 0;

  if (options?.prependCloud) {
    const category = options.category ?? 'all';
    const search = options.search ?? '';
    const extraCloud = cloudVideos.filter(
      (cv) =>
        !cv.isShort &&
        !seen.has(cv.id) &&
        !isVideoDeletedInCloud(cv, deletedIds) &&
        matchesCloudFilter(cv, category, search)
    );
    const combined = [...extraCloud, ...mergedServer];
    const pinned = combined.filter((v) => v.pinned);
    const regular = combined.filter((v) => !v.pinned);
    return [...pinned, ...(seed > 0 ? deterministicShuffle(regular, seed) : regular)];
  }

  const pinned = mergedServer.filter((v) => v.pinned);
  const regular = mergedServer.filter((v) => !v.pinned);
  return [...pinned, ...(seed > 0 ? deterministicShuffle(regular, seed) : regular)];
}

export function mergeShortsWithCloud(
  serverShorts: ShortItem[],
  cloudState: CloudCatalogState,
  seed?: number
): ShortItem[] {
  const { cloudVideos, deletedIds } = cloudState;
  const seenYt = new Set<string>();
  const merged: ShortItem[] = [];

  for (const cv of cloudVideos) {
    if (!cv.isShort || isVideoDeletedInCloud(cv, deletedIds)) continue;
    if (cv.youtubeId && seenYt.has(cv.youtubeId)) continue;
    if (cv.youtubeId) seenYt.add(cv.youtubeId);
    merged.push({
      id: cv.id,
      youtubeId: cv.youtubeId,
      title: cv.title,
      categoryLabel: cv.categoryLabel || 'Shorts',
      thumbnailUrl: cv.thumbnailUrl,
      channelHint: cv.channelHint,
      viewCount: cv.viewCount,
    });
  }

  for (const s of serverShorts) {
    if (
      deletedIds.has(s.id) ||
      (s.youtubeId && (deletedIds.has(s.youtubeId) || deletedIds.has(`yt-${s.youtubeId}`)))
    ) {
      continue;
    }
    if (s.youtubeId && seenYt.has(s.youtubeId)) continue;
    if (s.youtubeId) seenYt.add(s.youtubeId);
    merged.push(s);
  }

  return seed && seed > 0 ? deterministicShuffle(merged, seed) : merged;
}
