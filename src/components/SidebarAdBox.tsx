import React, { useEffect, useRef } from 'react';
import { ExternalLink } from 'lucide-react';
import type { SidebarAdConfig } from '../types';
import { ADSTERRA_SLOT_CODES, AdsterraBanner } from './AdsterraBanner';

interface SidebarAdBoxProps {
  ad: SidebarAdConfig;
  onTrackView?: (adId: string) => void;
  onTrackClick?: (adId: string) => void;
}

export function isSafeHttpUrl(raw: string): boolean {
  if (!raw) return false;
  const trimmed = raw.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return true;
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

export function buildSandboxedAdDoc(rawHtml: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><base target="_blank"><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:transparent;display:flex;align-items:center;justify-content:center;font-family:system-ui,sans-serif;}img,video,iframe{max-width:100%;max-height:100%;}</style></head><body>${rawHtml}</body></html>`;
}

export const SidebarAdBox: React.FC<SidebarAdBoxProps> = ({
  ad,
  onTrackView,
  onTrackClick,
}) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const trackedRef = useRef(false);

  const staticSlotCode = (ADSTERRA_SLOT_CODES[ad.id] || '').trim();
  const activeHtmlCode =
    ad.mode === 'html' && ad.htmlCode.trim().length > 0
      ? ad.htmlCode.trim()
      : ad.mode !== 'media' || !isSafeHttpUrl(ad.mediaUrl)
      ? staticSlotCode
      : '';

  const hasCreative =
    activeHtmlCode.length > 0 ||
    (ad.mode === 'media' && isSafeHttpUrl(ad.mediaUrl));

  useEffect(() => {
    trackedRef.current = false;
  }, [ad.id, ad.mode, ad.mediaUrl, activeHtmlCode, ad.active]);

  useEffect(() => {
    if (!ad.active || !hasCreative || trackedRef.current) return;
    const node = boxRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !trackedRef.current) {
          trackedRef.current = true;
          onTrackView?.(ad.id);
          observer.disconnect();
        }
      },
      { threshold: 0.5 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [ad.active, ad.id, hasCreative, onTrackView]);

  if (!ad.active) return null;

  const safeTarget = isSafeHttpUrl(ad.targetUrl) ? ad.targetUrl.trim() : '';

  return (
    <aside
      ref={boxRef}
      aria-label={ad.label}
      className="w-[300px] h-[250px] overflow-hidden rounded-xl bg-white dark:bg-[#151921] border border-zinc-200/90 dark:border-zinc-800 shadow-xs relative shrink-0"
    >
      {activeHtmlCode.length > 0 ? (
        <div
          className="relative w-[300px] h-[250px] overflow-hidden"
          onClick={() => onTrackClick?.(ad.id)}
        >
          <div className="absolute inset-0 flex flex-col items-center justify-center p-4 text-center select-none pointer-events-none bg-zinc-50/70 dark:bg-[#11151C]">
            <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
              Sponsored
            </span>
            <p className="mt-1 text-xs font-semibold text-zinc-500 dark:text-zinc-400">
              {ad.label}
            </p>
            <span className="mt-0.5 font-mono text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums">
              300 × 250
            </span>
          </div>
          <div className="relative z-10 w-[300px] h-[250px]">
            <AdsterraBanner title={ad.label} adCode={activeHtmlCode} />
          </div>
        </div>
      ) : ad.mode === 'media' && isSafeHttpUrl(ad.mediaUrl) ? (
        safeTarget ? (
          <a
            href={safeTarget}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onTrackClick?.(ad.id)}
            className="group relative block w-[300px] h-[250px] overflow-hidden"
          >
            {ad.mediaType === 'video' ? (
              <video
                src={ad.mediaUrl}
                muted
                autoPlay
                loop
                playsInline
                preload="metadata"
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                src={ad.mediaUrl}
                alt={ad.label}
                loading="lazy"
                className="w-full h-full object-cover"
              />
            )}
            <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/55 text-[10px] font-medium text-white/90">
              Sponsored
            </span>
            <span className="sr-only">Open sponsor link</span>
          </a>
        ) : (
          <div className="relative w-[300px] h-[250px] overflow-hidden">
            {ad.mediaType === 'video' ? (
              <video
                src={ad.mediaUrl}
                muted
                autoPlay
                loop
                playsInline
                preload="metadata"
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                src={ad.mediaUrl}
                alt={ad.label}
                loading="lazy"
                className="w-full h-full object-cover"
              />
            )}
            <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded bg-black/55 text-[10px] font-medium text-white/90">
              Sponsored
            </span>
          </div>
        )
      ) : (
        <div className="w-[300px] h-[250px] flex flex-col items-center justify-center p-5 text-center select-none bg-zinc-50/70 dark:bg-[#11151C]">
          <span className="text-[10px] font-medium uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
            Sponsored
          </span>
          <p className="mt-1.5 text-xs font-semibold text-zinc-600 dark:text-zinc-300">
            {ad.label}
          </p>
          <span className="mt-1 font-mono text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums">
            300 × 250
          </span>
          {safeTarget && (
            <a
              href={safeTarget}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onTrackClick?.(ad.id)}
              className="mt-3 inline-flex items-center gap-1 text-[11px] font-medium text-[#C8641B] dark:text-[#EE8B42] hover:underline"
            >
              <span>Visit Sponsor</span>
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </aside>
  );
};
