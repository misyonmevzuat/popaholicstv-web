import type { VideoComment } from '../types';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function normalizeCommentVideoId(rawId: string): string {
  const cleaned = rawId.trim().replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return SAFE_ID_REGEX.test(cleaned) ? cleaned : 'video-unknown';
}

export async function fetchCommentCountsMap(): Promise<Record<string, number>> {
  const res = await fetch('/api/comments/counts');
  if (!res.ok) return {};
  const data = (await res.json()) as { counts?: Record<string, number> };
  return data.counts && typeof data.counts === 'object' ? data.counts : {};
}

export async function fetchCommentsForVideo(rawVideoId: string): Promise<VideoComment[]> {
  const videoId = normalizeCommentVideoId(rawVideoId);
  const res = await fetch(`/api/videos/${encodeURIComponent(videoId)}/comments`);
  if (!res.ok) {
    throw new Error('Could not load comments right now.');
  }
  const data = (await res.json()) as { comments?: VideoComment[] };
  return Array.isArray(data.comments) ? data.comments : [];
}

export async function addVideoComment(input: {
  videoId: string;
  authorName: string;
  isAnonymous: boolean;
  text: string;
}): Promise<VideoComment> {
  const videoId = normalizeCommentVideoId(input.videoId);
  const res = await fetch(`/api/videos/${encodeURIComponent(videoId)}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      authorName: input.authorName,
      isAnonymous: input.isAnonymous,
      text: input.text,
    }),
  });
  const data = (await res.json().catch(() => null)) as {
    comment?: VideoComment;
    error?: string;
  } | null;
  if (!res.ok || !data?.comment) {
    throw new Error(data?.error || 'Could not post comment.');
  }
  return data.comment;
}

export async function deleteVideoComment(
  commentId: string,
  adminToken?: string | null
): Promise<void> {
  if (!adminToken) {
    throw new Error('Admin session required to delete comments.');
  }
  const safeCommentId = commentId.trim();
  if (!SAFE_ID_REGEX.test(safeCommentId)) return;

  const res = await fetch(`/api/admin/comments/${encodeURIComponent(safeCommentId)}`, {
    method: 'DELETE',
    headers: {
      Authorization: `Bearer ${adminToken}`,
    },
  });
  if (!res.ok && res.status !== 404) {
    const data = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(data?.error || 'Failed to delete comment.');
  }
}
