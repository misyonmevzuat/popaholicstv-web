import React, { useEffect, useId, useRef } from 'react';
import { ExternalLink } from 'lucide-react';
import type { InFeedAdItem } from '../types';
import { buildSandboxedAdDoc, isSafeHttpUrl } from './SidebarAdBox';

interface NativeAdsBridge {
  mountAdSlot: (containerId: string, slotKey: string, placementIndex: number) => void;
  unmountAdSlot?: (containerId: string) => void;
}

declare global {
  interface Window {
    adsbygoogle?: unknown[];
    PopaholicsNativeAds?: NativeAdsBridge;
  }
}

interface InFeedAdSlotProps {
  slotKey: string;
  placementIndex: number;
  activeAds?: InFeedAdItem[];
  onTrackView?: (adId: string) => void;
  onTrackClick?: (adId: string) => void;
}

const ADSENSE_CLIENT = (import.meta.env.VITE_ADSENSE_CLIENT || '').trim();
const ADSENSE_SLOT = (import.meta.env.VITE_ADSENSE_SLOT || '').trim();

let adsenseScriptInjected = false;

function ensureAdSenseScript(clientId: string) {
  if (adsenseScriptInjected || typeof document === 'undefined') return;
  if (document.querySelector('script[src*="adsbygoogle.js"]')) {
    adsenseScriptInjected = true;
    return;
  }
  adsenseScriptInjected = true;
  const script = document.createElement('script');
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(clientId)}`;
  document.head.appendChild(script);
}

export const InFeedAdSlot: React.FC<InFeedAdSlotProps> = ({
  slotKey,
  placementIndex,
  activeAds = [],
  onTrackView,
  onTrackClick,
}) => {
  const reactId = useId();
  const containerId = `ad-slot-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const cardRef = useRef<HTMLElement>(null);
  const pushedRef = useRef(false);
  const trackedAdIdRef = useRef<string | null>(null);

  const selectedAd =
    activeAds.length > 0
      ? activeAds[(Math.max(1, placementIndex) - 1) % activeAds.length]
      : null;

  const hasNativeBridge = typeof window !== 'undefined' && Boolean(window.PopaholicsNativeAds);
  const hasAdSense = Boolean(ADSENSE_CLIENT && ADSENSE_SLOT);

  useEffect(() => {
    if (!selectedAd) return;
    if (trackedAdIdRef.current === selectedAd.id) return;
    const node = cardRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && trackedAdIdRef.current !== selectedAd.id) {
          trackedAdIdRef.current = selectedAd.id;
          onTrackView?.(selectedAd.id);
          observer.disconnect();
        }
      },
      { threshold: 0.4 }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [onTrackView, selectedAd]);

  useEffect(() => {
    if (selectedAd) return;
    if (hasNativeBridge && window.PopaholicsNativeAds) {
      window.PopaholicsNativeAds.mountAdSlot(containerId, slotKey, placementIndex);
      return () => {
        window.PopaholicsNativeAds?.unmountAdSlot?.(containerId);
      };
    }

    if (hasAdSense && !pushedRef.current) {
      pushedRef.current = true;
      ensureAdSenseScript(ADSENSE_CLIENT);
      try {
        window.adsbygoogle = window.adsbygoogle || [];
        window.adsbygoogle.push({});
      } catch {
        // Ignore AdSense initialization errors when blocked by browser extensions
      }
    }
  }, [containerId, hasAdSense, hasNativeBridge, placementIndex, selectedAd, slotKey]);

  if (selectedAd) {
    const safeTarget = isSafeHttpUrl(selectedAd.targetUrl) ? selectedAd.targetUrl.trim() : '';
    const hasMedia = isSafeHttpUrl(selectedAd.mediaUrl);
    const hasHtml = selectedAd.mode === 'html' && selectedAd.htmlCode.trim().length > 0;

    return (
      <aside
        ref={cardRef}
        aria-label="Sponsored"
        className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200/80 dark:border-zinc-800/90 overflow-hidden shadow-xs transition-colors"
      >
        {(hasHtml || hasMedia) && (
          <div className="relative aspect-video w-full bg-zinc-950 overflow-hidden">
            {hasHtml ? (
              <div
                className="w-full h-full"
                onClick={() => onTrackClick?.(selectedAd.id)}
              >
                <iframe
                  title={selectedAd.headline}
                  srcDoc={buildSandboxedAdDoc(selectedAd.htmlCode)}
                  sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
                  scrolling="no"
                  className="w-full h-full border-0 block"
                />
              </div>
            ) : selectedAd.mediaType === 'video' ? (
              <video
                src={selectedAd.mediaUrl}
                muted
                autoPlay
                loop
                playsInline
                preload="metadata"
                className="w-full h-full object-cover"
              />
            ) : (
              <img
                src={selectedAd.mediaUrl}
                alt={selectedAd.headline}
                loading="lazy"
                className="w-full h-full object-cover"
              />
            )}
          </div>
        )}

        <div className="p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <span className="text-[11px] font-medium uppercase tracking-wider text-zinc-400 dark:text-zinc-500">
              Sponsored
            </span>
            <h3 className="mt-0.5 text-base font-semibold text-zinc-900 dark:text-zinc-50 line-clamp-2">
              {selectedAd.headline}
            </h3>
          </div>

          {safeTarget && (
            <a
              href={safeTarget}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => onTrackClick?.(selectedAd.id)}
              className="min-h-[40px] px-4 rounded-xl bg-[#E07E33] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
            >
              <span>{selectedAd.ctaLabel || 'Learn More'}</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          )}
        </div>
      </aside>
    );
  }

  if (!hasNativeBridge && !hasAdSense) {
    return null;
  }

  return (
    <aside
      aria-label="Sponsored"
      className="rounded-2xl bg-white dark:bg-[#151921] border border-zinc-200/80 dark:border-zinc-800/90 p-3.5 sm:p-4 overflow-hidden"
    >
      <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400 dark:text-zinc-500 mb-2">
        Sponsored
      </p>

      {hasNativeBridge ? (
        <div id={containerId} className="min-h-[100px] w-full" />
      ) : (
        <ins
          className="adsbygoogle block w-full"
          style={{ display: 'block' }}
          data-ad-client={ADSENSE_CLIENT}
          data-ad-slot={ADSENSE_SLOT}
          data-ad-format="fluid"
          data-ad-layout-key="-fb+5w+4e-db+86"
          data-full-width-responsive="true"
        />
      )}
    </aside>
  );
};
