import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Calendar,
  Clock,
  ExternalLink,
  Microscope,
  Pin,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import type { BlogPostItem } from '../types';
import { plainTextFromRichHtml } from '../utils/richDescription';
import { RichDescriptionView } from './RichDescriptionView';

interface SkincareGuidesViewProps {
  blogs: BlogPostItem[];
  loading: boolean;
  selectedSlug: string | null;
  onSelectSlug: (slug: string | null) => void;
}

const GUIDES_PER_PAGE = 12;

function estimateWordCount(html: string): number {
  const text = plainTextFromRichHtml(html);
  if (!text) return 0;
  return text.split(/\s+/).filter(Boolean).length;
}

export const SkincareGuidesView: React.FC<SkincareGuidesViewProps> = ({
  blogs,
  loading,
  selectedSlug,
  onSelectSlug,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [visibleCount, setVisibleCount] = useState<number>(GUIDES_PER_PAGE);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: blogs.length,
      blackheads: 0,
      pores: 0,
      acne: 0,
      cysts: 0,
      spa: 0,
    };
    for (const b of blogs) {
      counts[b.category] = (counts[b.category] || 0) + 1;
    }
    return counts;
  }, [blogs]);

  const currentBlog = useMemo(() => {
    if (!selectedSlug) return null;
    return blogs.find((b) => b.slug === selectedSlug) || null;
  }, [blogs, selectedSlug]);

  const relatedBlogs = useMemo(() => {
    if (!currentBlog) return [];
    const sameCategory = blogs.filter((b) => b.id !== currentBlog.id && b.category === currentBlog.category);
    const others = blogs.filter((b) => b.id !== currentBlog.id && b.category !== currentBlog.category);
    return [...sameCategory, ...others].slice(0, 3);
  }, [blogs, currentBlog]);

  const filteredBlogs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return blogs.filter((b) => {
      if (activeCategory !== 'all' && b.category !== activeCategory) return false;
      if (
        q &&
        !`${b.title} ${b.subtitle || ''} ${b.summary} ${b.categoryLabel} ${b.authorName}`
          .toLowerCase()
          .includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [blogs, searchTerm, activeCategory]);

  const visibleBlogs = useMemo(() => {
    return filteredBlogs.slice(0, visibleCount);
  }, [filteredBlogs, visibleCount]);

  useEffect(() => {
    setVisibleCount(GUIDES_PER_PAGE);
  }, [searchTerm, activeCategory]);

  useEffect(() => {
    if (selectedSlug) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [selectedSlug]);

  if (selectedSlug && loading && !currentBlog) {
    return (
      <div className="w-full max-w-[1160px] mx-auto px-3 sm:px-4 py-6 space-y-6">
        <div className="h-9 w-48 rounded-xl bg-zinc-200 dark:bg-zinc-800 animate-pulse" />
        <div className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 overflow-hidden animate-pulse">
          <div className="aspect-[21/9] w-full bg-zinc-200 dark:bg-zinc-800" />
          <div className="p-6 space-y-3">
            <div className="h-6 w-3/4 rounded bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-4 w-full rounded bg-zinc-200 dark:bg-zinc-800" />
            <div className="h-4 w-5/6 rounded bg-zinc-200 dark:bg-zinc-800" />
          </div>
        </div>
      </div>
    );
  }

  if (selectedSlug && !loading && !currentBlog) {
    return (
      <div className="w-full max-w-[780px] mx-auto px-3 sm:px-4 py-10">
        <div className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 p-8 text-center space-y-3">
          <h1 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
            Skincare Guide Not Found
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 break-words">
            The requested guide <span className="font-mono">/guides/{selectedSlug}/</span> could not be found.
          </p>
          <button
            type="button"
            onClick={() => onSelectSlug(null)}
            className="min-h-[40px] px-5 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Browse All Skincare Guides</span>
          </button>
        </div>
      </div>
    );
  }

  if (currentBlog) {
    const wordCount = estimateWordCount(currentBlog.contentHtml);
    const hasTools = Boolean(currentBlog.affiliateProducts && currentBlog.affiliateProducts.length > 0);

    return (
      <div className="w-full max-w-[1180px] mx-auto px-3 sm:px-4 py-6 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => onSelectSlug(null)}
            className="min-h-[38px] px-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#151921] text-xs font-medium text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to All Skincare Guides</span>
          </button>

          <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 inline-flex items-center gap-1.5">
            <Microscope className="w-3.5 h-3.5 text-[#E07E33]" aria-hidden="true" />
            <span>Evidence-Based US Dermatology Guide · {wordCount.toLocaleString('en-US')} words</span>
          </span>
        </div>

        <div
          className={
            hasTools
              ? 'grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_330px] gap-6 lg:gap-8 items-start'
              : 'max-w-[900px] mx-auto'
          }
        >
          {/* Main Editorial Article Column */}
          <article className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 overflow-hidden shadow-sm">
            <div className="aspect-[16/9] sm:aspect-[21/9] w-full relative overflow-hidden bg-zinc-900">
              <img
                src={currentBlog.coverImageUrl}
                alt={currentBlog.title}
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent flex flex-col justify-end p-5 sm:p-8">
                <div className="flex flex-wrap items-center gap-2 mb-2.5">
                  <span className="px-3 py-1 rounded-lg bg-[#E07E33] text-white text-xs font-semibold">
                    {currentBlog.categoryLabel}
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/50 backdrop-blur-md text-zinc-100 text-xs font-medium">
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{currentBlog.readTimeMinutes} min read</span>
                  </span>
                  {currentBlog.pinned && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500/90 text-white text-xs font-semibold">
                      <Pin className="w-3 h-3" aria-hidden="true" />
                      <span>Featured</span>
                    </span>
                  )}
                </div>
                <h1 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-white tracking-tight leading-snug">
                  {currentBlog.title}
                </h1>
                {currentBlog.subtitle && (
                  <p className="mt-1.5 text-xs sm:text-sm text-zinc-200/90 line-clamp-2 max-w-2xl">
                    {currentBlog.subtitle}
                  </p>
                )}
              </div>
            </div>

            <div className="px-5 sm:px-8 py-6 sm:py-8 space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 pb-5 border-b border-zinc-200 dark:border-zinc-800 text-xs text-zinc-500 dark:text-zinc-400">
                <div className="flex items-center gap-2.5">
                  <span className="w-8 h-8 rounded-full bg-[#E07E33]/15 text-[#C8641B] dark:text-[#EE8B42] flex items-center justify-center font-bold text-sm">
                    {currentBlog.authorName.charAt(0)}
                  </span>
                  <div>
                    <p className="font-semibold text-zinc-900 dark:text-zinc-100">
                      {currentBlog.authorName}
                    </p>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      Popaholics TV Clinical Skincare Desk
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {new Date(currentBlog.publishedAt).toLocaleDateString('en-US', {
                      month: 'long',
                      day: 'numeric',
                      year: 'numeric',
                    })}
                  </span>
                </div>
              </div>

              {/* Article Body Typography */}
              <div className="max-w-none">
                <RichDescriptionView html={currentBlog.contentHtml} variant="article" />
              </div>

              {/* Medical Disclaimer & Amazon Affiliate Notice */}
              <div className="mt-8 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/50 p-4 text-xs text-zinc-600 dark:text-zinc-400 space-y-2">
                <div className="flex items-center gap-1.5 font-semibold text-zinc-800 dark:text-zinc-200">
                  <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                  <span>Medical Disclaimer &amp; Amazon Associates Disclosure</span>
                </div>
                <p className="leading-relaxed">
                  As an Amazon Associate I earn from qualifying purchases. Content on this site is for informational purposes only and is not medical advice. Always consult a board-certified dermatologist before attempting extractions or starting new prescription or over-the-counter skincare treatments.
                </p>
              </div>
            </div>
          </article>

          {/* Right Rail (Desktop Sticky) / Below Body (Mobile): Recommended Skincare Tools */}
          {hasTools && (
            <aside
              aria-label="Recommended Skincare Tools"
              className="lg:sticky lg:top-[84px] rounded-2xl border border-[#E07E33]/35 bg-gradient-to-br from-amber-50/70 via-orange-50/30 to-white dark:from-[#261B13]/80 dark:via-[#181B23] dark:to-[#151921] p-5 space-y-4 shadow-sm"
            >
              <div className="flex items-start gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-[#E07E33] text-white flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" aria-hidden="true" />
                </span>
                <div>
                  <h2 className="text-sm sm:text-base font-bold text-zinc-900 dark:text-zinc-50">
                    Recommended Skincare Tools
                  </h2>
                  <p className="text-[11px] text-zinc-600 dark:text-zinc-400 leading-snug mt-0.5">
                    Dermatologist-vetted picks paired with this guide.
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                {currentBlog.affiliateProducts!.map((prod) => (
                  <div
                    key={prod.id}
                    className="rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900/90 p-3.5 space-y-3 shadow-xs hover:border-[#E07E33]/60 transition-colors"
                  >
                    <div className="flex items-start gap-3">
                      <img
                        src={prod.imageUrl || currentBlog.coverImageUrl}
                        alt={prod.title}
                        className="w-16 h-16 rounded-lg object-cover bg-zinc-100 dark:bg-zinc-800 shrink-0"
                        referrerPolicy="no-referrer"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <h3 className="text-xs font-bold text-zinc-900 dark:text-zinc-100 line-clamp-2 leading-snug">
                          {prod.title}
                        </h3>
                        <p className="text-[11px] text-zinc-500 dark:text-zinc-400 line-clamp-3 leading-snug">
                          {prod.description}
                        </p>
                        {prod.priceHint && (
                          <p className="text-xs font-mono font-bold text-[#C8641B] dark:text-[#EE8B42]">
                            {prod.priceHint}
                          </p>
                        )}
                      </div>
                    </div>

                    <a
                      href={prod.affiliateUrl}
                      target="_blank"
                      rel="nofollow noopener sponsored"
                      className="w-full min-h-[38px] px-3.5 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-95 transition-opacity shadow-xs"
                    >
                      <span>{prod.ctaLabel || 'Check Price on Amazon'}</span>
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                    </a>
                  </div>
                ))}
              </div>

              <p className="text-[10px] leading-relaxed text-zinc-500 dark:text-zinc-400 border-t border-zinc-200/70 dark:border-zinc-800 pt-3">
                Paid Links: As an Amazon Associate I earn from qualifying purchases at no additional cost to you.
              </p>
            </aside>
          )}
        </div>

        {relatedBlogs.length > 0 && (
          <section className="space-y-4 pt-2">
            <h2 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
              More Skincare Guides
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              {relatedBlogs.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => onSelectSlug(b.slug)}
                  className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 overflow-hidden text-left hover:border-[#E07E33]/60 transition-colors flex flex-col group"
                >
                  <div className="aspect-video w-full overflow-hidden bg-zinc-900">
                    <img
                      src={b.coverImageUrl}
                      alt={b.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                    <div>
                      <span className="text-[10px] font-semibold text-[#C8641B] dark:text-[#EE8B42] uppercase tracking-wider">
                        {b.categoryLabel}
                      </span>
                      <h3 className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100 line-clamp-2 mt-1">
                        {b.title}
                      </h3>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span>{b.readTimeMinutes} min read</span>
                      <span>{new Date(b.publishedAt).toLocaleDateString('en-US')}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="w-full max-w-[1320px] mx-auto px-3 sm:px-4 py-6 space-y-6">
      {/* Header Banner */}
      <div className="rounded-2xl bg-gradient-to-r from-amber-500/10 via-orange-500/5 to-transparent border border-zinc-200 dark:border-zinc-800 p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-[#E07E33]/15 text-[#C8641B] dark:text-[#EE8B42] text-xs font-semibold">
            <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <span>US Clinical Dermatology Library · {blogs.length} Guides</span>
          </div>
          <h1 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-zinc-900 dark:text-zinc-50">
            Skincare Guides &amp; Extraction Tutorials
          </h1>
          <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 max-w-2xl leading-relaxed">
            In-depth, science-backed American English skincare guides covering safe blackhead removal, pore architecture, acne actives, cyst triage, and barrier recovery.
          </p>
        </div>
      </div>

      {/* Search & Category Filter */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Search skincare guides by ingredient, condition, or author..."
            className="w-full min-h-[44px] pl-10 pr-10 rounded-xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#E07E33]"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
          {[
            { id: 'all', label: 'All Guides' },
            { id: 'blackheads', label: 'Blackheads' },
            { id: 'pores', label: 'Pores' },
            { id: 'acne', label: 'Acne' },
            { id: 'cysts', label: 'Cysts' },
            { id: 'spa', label: 'Spa & Relax' },
          ].map((cat) => {
            const count = categoryCounts[cat.id] ?? 0;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap inline-flex items-center gap-1.5 transition-colors ${
                  activeCategory === cat.id
                    ? 'bg-[#E07E33] text-white shadow-xs'
                    : 'bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800'
                }`}
              >
                <span>{cat.label}</span>
                <span
                  className={`font-mono text-[11px] px-1.5 py-0.5 rounded-md ${
                    activeCategory === cat.id
                      ? 'bg-white/20 text-white'
                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Results count bar */}
      {!loading && filteredBlogs.length > 0 && (
        <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400">
          <span>
            Showing{' '}
            <strong className="font-mono text-zinc-800 dark:text-zinc-200">
              {visibleBlogs.length}
            </strong>{' '}
            of{' '}
            <strong className="font-mono text-zinc-800 dark:text-zinc-200">
              {filteredBlogs.length}
            </strong>{' '}
            skincare guides
          </span>
          {(searchTerm || activeCategory !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setActiveCategory('all');
              }}
              className="font-semibold text-[#C8641B] dark:text-[#EE8B42] hover:underline"
            >
              Reset filters
            </button>
          )}
        </div>
      )}

      {/* Blogs Grid */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div
              key={n}
              className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 overflow-hidden animate-pulse"
            >
              <div className="aspect-video w-full bg-zinc-200 dark:bg-zinc-800" />
              <div className="p-5 space-y-3">
                <div className="h-5 w-4/5 rounded bg-zinc-200 dark:bg-zinc-800" />
                <div className="h-3.5 w-full rounded bg-zinc-200 dark:bg-zinc-800" />
                <div className="h-3.5 w-2/3 rounded bg-zinc-200 dark:bg-zinc-800" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredBlogs.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 p-12 text-center space-y-3">
          <p className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
            {blogs.length === 0
              ? 'No skincare guides published yet'
              : 'No skincare guides matched your search'}
          </p>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {blogs.length === 0
              ? 'New skincare articles will appear here as they are published from + Studio → Blog Manager.'
              : 'Try a different keyword or category filter.'}
          </p>
          {(searchTerm || activeCategory !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setActiveCategory('all');
              }}
              className="min-h-[40px] px-5 rounded-xl bg-[#E07E33] text-white text-xs font-semibold"
            >
              Show All Guides
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {visibleBlogs.map((blog) => (
              <button
                key={blog.id}
                type="button"
                onClick={() => onSelectSlug(blog.slug)}
                className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 overflow-hidden text-left hover:border-[#E07E33]/60 transition-all hover:shadow-lg flex flex-col group"
              >
                <div className="aspect-video w-full relative overflow-hidden bg-zinc-900">
                  <img
                    src={blog.coverImageUrl}
                    alt={blog.title}
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    referrerPolicy="no-referrer"
                  />
                  <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-black/65 backdrop-blur-md text-white text-[11px] font-semibold">
                    {blog.categoryLabel}
                  </span>
                  {blog.pinned && (
                    <span className="absolute top-3 right-3 px-2 py-1 rounded-lg bg-[#E07E33] text-white text-[10px] font-bold inline-flex items-center gap-1">
                      <Pin className="w-3 h-3" aria-hidden="true" />
                      <span>Featured</span>
                    </span>
                  )}
                </div>

                <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{blog.readTimeMinutes} min read</span>
                      </span>
                      <span>·</span>
                      <span>{new Date(blog.publishedAt).toLocaleDateString('en-US')}</span>
                      <span>·</span>
                      <span className="truncate max-w-[140px]">{blog.authorName}</span>
                    </div>

                    <h3 className="text-base sm:text-lg font-bold text-zinc-900 dark:text-zinc-50 line-clamp-2 group-hover:text-[#E07E33] transition-colors">
                      {blog.title}
                    </h3>

                    <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-300 line-clamp-3 leading-relaxed">
                      {blog.summary}
                    </p>
                  </div>

                  <div className="pt-3 border-t border-zinc-200/80 dark:border-zinc-800/80 flex items-center justify-between text-xs font-semibold text-[#C8641B] dark:text-[#EE8B42]">
                    <span>Read Clinical Guide</span>
                    <span className="group-hover:translate-x-1 transition-transform">→</span>
                  </div>
                </div>
              </button>
            ))}
          </div>

          {visibleBlogs.length < filteredBlogs.length && (
            <div className="pt-4 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleCount((prev) => prev + GUIDES_PER_PAGE)}
                className="min-h-[44px] px-7 rounded-xl border border-[#E07E33]/50 bg-white dark:bg-[#151921] text-xs sm:text-sm font-bold text-[#C8641B] dark:text-[#EE8B42] hover:bg-[#E07E33] hover:text-white transition-colors shadow-xs"
              >
                Load More Guides ({filteredBlogs.length - visibleBlogs.length} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
