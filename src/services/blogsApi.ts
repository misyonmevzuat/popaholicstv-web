import type { BlogPostItem } from '../types';

export async function fetchBlogs(): Promise<BlogPostItem[]> {
  const res = await fetch('/api/blogs');
  if (!res.ok) return [];
  const data = (await res.json()) as { blogs?: BlogPostItem[] };
  return Array.isArray(data.blogs) ? data.blogs : [];
}

export async function fetchBlogBySlug(
  slug: string
): Promise<{ blog: BlogPostItem; related: BlogPostItem[] } | null> {
  const res = await fetch(`/api/blogs/${encodeURIComponent(slug)}`);
  if (!res.ok) return null;
  const data = (await res.json()) as { blog?: BlogPostItem; related?: BlogPostItem[] };
  if (!data.blog) return null;
  return { blog: data.blog, related: Array.isArray(data.related) ? data.related : [] };
}
