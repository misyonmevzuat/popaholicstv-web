import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FastForward,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Volume1,
  Volume2,
  VolumeX,
} from 'lucide-react';

const PLAYER_VOLUME_KEY = 'popaholics_player_volume';

function getSavedPlayerVolume(): number {
  try {
    const raw = window.localStorage.getItem(PLAYER_VOLUME_KEY);
    if (raw === null) return 100;
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return Math.max(0, Math.min(100, Math.round(parsed)));
    }
  } catch {
    // ignore storage errors
  }
  return 100;
}

function savePlayerVolume(val: number) {
  try {
    window.localStorage.setItem(PLAYER_VOLUME_KEY, String(Math.max(0, Math.min(100, Math.round(val)))));
  } catch {
    // ignore storage errors
  }
}

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  mute: () => void;
  unMute: () => void;
  isMuted: () => boolean;
  setVolume?: (volume: number) => void;
  getVolume?: () => number;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setPlaybackRate: (suggestedRate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

interface YTGlobal {
  Player: new (
    element: HTMLElement | string,
    options: {
      videoId: string;
      width?: string | number;
      height?: string | number;
      playerVars?: Record<string, string | number>;
      events?: {
        onReady?: (event: { target: YTPlayerInstance }) => void;
        onStateChange?: (event: { target: YTPlayerInstance; data: number }) => void;
        onError?: (event: { target: YTPlayerInstance; data: number }) => void;
      };
    }
  ) => YTPlayerInstance;
}

declare global {
  interface Window {
    YT?: YTGlobal;
    onYouTubeIframeAPIReady?: () => void;
  }
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function loadYouTubeAPI(): Promise<YTGlobal> {
  return new Promise((resolve) => {
    if (window.YT?.Player) {
      resolve(window.YT);
      return;
    }

    const existingScript = document.querySelector('script[src*="youtube.com/iframe_api"]');
    if (!existingScript) {
      const tag = document.createElement('script');
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      document.head.appendChild(tag);
    }

    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevReady?.();
      if (window.YT?.Player) {
        resolve(window.YT);
      }
    };

    const poll = setInterval(() => {
      if (window.YT?.Player) {
        clearInterval(poll);
        resolve(window.YT);
      }
    }, 50);
  });
}

export function preloadYouTubeIframeApi(): void {
  if (typeof document === 'undefined') return;
  void loadYouTubeAPI();
}

interface InlineYouTubePlayerProps {
  youtubeId: string;
  title?: string;
  thumbnailUrl?: string;
  active?: boolean;
  loop?: boolean;
  onMutedChange?: (muted: boolean) => void;
  onEnded?: () => void;
  onError?: () => void;
  exposeUnmuteRef?: React.MutableRefObject<(() => void) | null>;
}

export const InlineYouTubePlayer: React.FC<InlineYouTubePlayerProps> = ({
  youtubeId,
  active = true,
  loop = false,
  onMutedChange,
  onEnded,
  onError,
  exposeUnmuteRef,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const mountRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const hideBarTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdActiveRef = useRef(false);
  const suppressClickRef = useRef(false);
  const wasPlayingBeforeHoldRef = useRef(false);
  const isSeekingRef = useRef(false);
  const isAdjustingVolumeRef = useRef(false);
  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const activatedAtRef = useRef<number>(Date.now());
  const preloadGuardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const preloadBufferTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeRef = useRef(active);
  const isReadyRef = useRef(false);
  const autoMutedFallbackRef = useRef(false);
  const onMutedChangeRef = useRef(onMutedChange);
  const onEndedRef = useRef(onEnded);
  const onErrorRef = useRef(onError);
  const loopRef = useRef(loop);

  activeRef.current = active;
  onMutedChangeRef.current = onMutedChange;
  onEndedRef.current = onEnded;
  onErrorRef.current = onError;
  loopRef.current = loop;

  const [isPlaying, setIsPlaying] = useState(false);
  const [volume, setVolume] = useState<number>(() => getSavedPlayerVolume());
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const lastNonZeroVolumeRef = useRef<number>(volume > 0 ? volume : 100);
  const [isMuted, setIsMuted] = useState(() => volume === 0);
  const [barVisible, setBarVisible] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isFastForward2x, setIsFastForward2x] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);

  const scheduleHideBar = useCallback((ms = 2200) => {
    if (isAdjustingVolumeRef.current || isSeekingRef.current) return;
    if (hideBarTimerRef.current) clearTimeout(hideBarTimerRef.current);
    hideBarTimerRef.current = setTimeout(() => {
      if (!isAdjustingVolumeRef.current && !isSeekingRef.current) {
        setBarVisible(false);
      }
    }, ms);
  }, []);

  const stopHold2x = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdActiveRef.current) {
      holdActiveRef.current = false;
      setIsFastForward2x(false);
      const p = playerRef.current;
      if (p) {
        try {
          p.setPlaybackRate(1);
          if (!wasPlayingBeforeHoldRef.current) {
            p.pauseVideo();
          }
        } catch {
          // ignore
        }
      }
    }
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (!exposeUnmuteRef) return;
    exposeUnmuteRef.current = () => {
      const p = playerRef.current;
      if (!p) return;
      try {
        const targetVol = volumeRef.current > 0 ? volumeRef.current : lastNonZeroVolumeRef.current || 100;
        p.unMute();
        p.setVolume?.(targetVol);
        if (volumeRef.current === 0) {
          setVolume(targetVol);
          savePlayerVolume(targetVol);
        }
        if (p.getPlayerState?.() !== 1) {
          p.playVideo();
        }
        autoMutedFallbackRef.current = false;
        setIsMuted(false);
        onMutedChangeRef.current?.(false);
      } catch {
        // ignore
      }
    };
    return () => {
      exposeUnmuteRef.current = null;
    };
  }, [exposeUnmuteRef]);

  // If browser policy forced a muted autoplay fallback, unmute immediately on user interaction
  useEffect(() => {
    const handleFirstInteraction = () => {
      if (!activeRef.current || !autoMutedFallbackRef.current) return;
      const p = playerRef.current;
      if (!p) return;
      try {
        const targetVol = volumeRef.current > 0 ? volumeRef.current : lastNonZeroVolumeRef.current || 100;
        p.unMute();
        p.setVolume?.(targetVol);
        autoMutedFallbackRef.current = false;
        setIsMuted(false);
        onMutedChangeRef.current?.(false);
      } catch {
        // ignore
      }
    };
    window.addEventListener('pointerdown', handleFirstInteraction, { passive: true });
    window.addEventListener('keydown', handleFirstInteraction, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', handleFirstInteraction);
      window.removeEventListener('keydown', handleFirstInteraction);
    };
  }, []);

  useEffect(() => {
    const handleGlobalRelease = () => {
      stopHold2x();
    };
    window.addEventListener('pointerup', handleGlobalRelease);
    window.addEventListener('pointercancel', handleGlobalRelease);
    window.addEventListener('blur', handleGlobalRelease);
    return () => {
      window.removeEventListener('pointerup', handleGlobalRelease);
      window.removeEventListener('pointercancel', handleGlobalRelease);
      window.removeEventListener('blur', handleGlobalRelease);
    };
  }, [stopHold2x]);

  useEffect(() => {
    const mountNode = mountRef.current;
    if (!mountNode) return;

    let cancelled = false;
    let autoplayTimer: ReturnType<typeof setTimeout> | null = null;
    let progressInterval: ReturnType<typeof setInterval> | null = null;

    if (preloadGuardTimerRef.current) {
      clearTimeout(preloadGuardTimerRef.current);
      preloadGuardTimerRef.current = null;
    }
    if (preloadBufferTimerRef.current) {
      clearTimeout(preloadBufferTimerRef.current);
      preloadBufferTimerRef.current = null;
    }

    isReadyRef.current = false;
    autoMutedFallbackRef.current = false;
    activatedAtRef.current = Date.now();
    setIsPlaying(false);
    setIsMuted(!activeRef.current);
    setBarVisible(false);
    setIsFastForward2x(false);
    setCurrentTime(0);
    setDuration(0);
    if (activeRef.current) {
      onMutedChangeRef.current?.(false);
    }

    mountNode.innerHTML = '';
    const target = document.createElement('div');
    target.className = 'w-full h-full';
    mountNode.appendChild(target);

    loadYouTubeAPI().then((YT) => {
      if (cancelled) return;

      const startMuted = !activeRef.current;
      const player = new YT.Player(target, {
        videoId: youtubeId,
        width: '100%',
        height: '100%',
        playerVars: {
          autoplay: 1,
          mute: startMuted ? 1 : 0,
          controls: 0,
          modestbranding: 1,
          rel: 0,
          iv_load_policy: 3,
          playsinline: 1,
          fs: 0,
          disablekb: 1,
          enablejsapi: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (e) => {
            if (cancelled) return;
            isReadyRef.current = true;
            const dur = e.target.getDuration?.() || 0;
            if (dur > 0) setDuration(dur);

            if (!activeRef.current) {
              e.target.mute();
              e.target.setVolume?.(0);
              e.target.playVideo();
              preloadGuardTimerRef.current = setTimeout(() => {
                preloadGuardTimerRef.current = null;
                if (cancelled || activeRef.current) return;
                try {
                  e.target.pauseVideo();
                  if ((e.target.getCurrentTime?.() || 0) > 0.25) {
                    e.target.seekTo(0, true);
                  }
                } catch {
                  // ignore
                }
              }, 2600);
              return;
            }

            if (volumeRef.current === 0) {
              e.target.mute();
              e.target.setVolume?.(0);
              setIsMuted(true);
              onMutedChangeRef.current?.(true);
            } else {
              e.target.unMute();
              e.target.setVolume?.(volumeRef.current);
              setIsMuted(false);
              onMutedChangeRef.current?.(false);
            }
            e.target.playVideo();

            autoplayTimer = setTimeout(() => {
              if (cancelled || !activeRef.current) return;
              const state = e.target.getPlayerState?.();
              if (state !== 1 && state !== 3) {
                e.target.mute();
                autoMutedFallbackRef.current = true;
                setIsMuted(true);
                onMutedChangeRef.current?.(true);
                e.target.playVideo();
              }
            }, 450);
          },
          onStateChange: (e) => {
            if (cancelled) return;
            if (e.data === 1) {
              if (!activeRef.current) {
                if (!preloadBufferTimerRef.current) {
                  preloadBufferTimerRef.current = setTimeout(() => {
                    preloadBufferTimerRef.current = null;
                    if (preloadGuardTimerRef.current) {
                      clearTimeout(preloadGuardTimerRef.current);
                      preloadGuardTimerRef.current = null;
                    }
                    if (cancelled || activeRef.current) return;
                    try {
                      e.target.mute();
                      e.target.pauseVideo();
                      if ((e.target.getCurrentTime?.() || 0) > 0.25) {
                        e.target.seekTo(0, true);
                      }
                    } catch {
                      // ignore
                    }
                  }, 1100);
                }
                return;
              }
              if (autoplayTimer) clearTimeout(autoplayTimer);
              setIsPlaying(true);
              const mutedNow = e.target.isMuted?.() ?? false;
              setIsMuted(mutedNow);
              onMutedChangeRef.current?.(mutedNow);
              if (!mutedNow && volumeRef.current > 0) {
                e.target.setVolume?.(volumeRef.current);
              }
              const dur = e.target.getDuration?.() || 0;
              if (dur > 0) setDuration(dur);
              scheduleHideBar(2200);
            } else if (e.data === 2) {
              if (!activeRef.current) return;
              setIsPlaying(false);
              if (hideBarTimerRef.current) clearTimeout(hideBarTimerRef.current);
              setBarVisible(true);
            } else if (e.data === 0) {
              if (!activeRef.current) return;
              if (loopRef.current) {
                try {
                  e.target.seekTo(0, true);
                  e.target.playVideo();
                  setCurrentTime(0);
                  return;
                } catch {
                  // fall through
                }
              }
              setIsPlaying(false);
              setBarVisible(true);
              if (onEndedRef.current) {
                if (document.fullscreenElement) {
                  document.exitFullscreen().catch(() => {});
                }
                onEndedRef.current();
              }
            }
          },
          onError: () => {
            if (cancelled) return;
            if (activeRef.current) {
              onErrorRef.current?.();
            }
          },
        },
      });

      playerRef.current = player;

      progressInterval = setInterval(() => {
        if (cancelled || !activeRef.current || !playerRef.current || isSeekingRef.current) return;
        try {
          const cur = playerRef.current.getCurrentTime?.() || 0;
          const dur = playerRef.current.getDuration?.() || 0;
          setCurrentTime(cur);
          if (dur > 0) setDuration(dur);
        } catch {
          // ignore
        }
      }, 250);
    });

    return () => {
      cancelled = true;
      isReadyRef.current = false;
      autoMutedFallbackRef.current = false;
      if (autoplayTimer) clearTimeout(autoplayTimer);
      if (preloadGuardTimerRef.current) {
        clearTimeout(preloadGuardTimerRef.current);
        preloadGuardTimerRef.current = null;
      }
      if (preloadBufferTimerRef.current) {
        clearTimeout(preloadBufferTimerRef.current);
        preloadBufferTimerRef.current = null;
      }
      if (progressInterval) clearInterval(progressInterval);
      if (hideBarTimerRef.current) clearTimeout(hideBarTimerRef.current);
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
      holdActiveRef.current = false;
      try {
        playerRef.current?.destroy();
      } catch {
        // ignore
      }
      playerRef.current = null;
    };
  }, [scheduleHideBar, youtubeId]);

  // Promote background-preloaded player to active unmuted playback
  useEffect(() => {
    const p = playerRef.current;
    if (!p || !isReadyRef.current) return;

    if (!active) {
      try {
        p.mute();
        p.pauseVideo();
      } catch {
        // ignore
      }
      return;
    }

    if (preloadGuardTimerRef.current) {
      clearTimeout(preloadGuardTimerRef.current);
      preloadGuardTimerRef.current = null;
    }
    if (preloadBufferTimerRef.current) {
      clearTimeout(preloadBufferTimerRef.current);
      preloadBufferTimerRef.current = null;
    }

    let cancelled = false;
    activatedAtRef.current = Date.now();
    setCurrentTime(0);
    try {
      if ((p.getCurrentTime?.() || 0) > 0.25) {
        p.seekTo(0, true);
      }
      if (volumeRef.current === 0) {
        p.mute();
        p.setVolume?.(0);
        autoMutedFallbackRef.current = false;
        setIsMuted(true);
        onMutedChangeRef.current?.(true);
      } else {
        p.unMute();
        p.setVolume?.(volumeRef.current);
        autoMutedFallbackRef.current = false;
        setIsMuted(false);
        onMutedChangeRef.current?.(false);
      }
      p.playVideo();
    } catch {
      // ignore
    }

    const fallbackTimer = setTimeout(() => {
      if (cancelled || !activeRef.current) return;
      try {
        const state = p.getPlayerState?.();
        if (state !== 1 && state !== 3) {
          p.mute();
          autoMutedFallbackRef.current = true;
          setIsMuted(true);
          onMutedChangeRef.current?.(true);
          p.playVideo();
        }
      } catch {
        // ignore
      }
    }, 450);

    return () => {
      cancelled = true;
      clearTimeout(fallbackTimer);
    };
  }, [active]);

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!active) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    pointerStartRef.current = { x: e.clientX, y: e.clientY };

    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const relX = (e.clientX - rect.left) / rect.width;
    const relY = (e.clientY - rect.top) / rect.height;

    // Right-middle area: x in [55%..100%], y in [15%..85%]
    if (relX < 0.55 || relY < 0.15 || relY > 0.85) return;

    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = setTimeout(() => {
      const p = playerRef.current;
      if (!p) return;
      const currentlyPlaying = p.getPlayerState?.() === 1;
      wasPlayingBeforeHoldRef.current = currentlyPlaying;
      holdActiveRef.current = true;
      suppressClickRef.current = true;
      setIsFastForward2x(true);
      try {
        p.setPlaybackRate(2);
        if (!currentlyPlaying) {
          p.playVideo();
        }
      } catch {
        // ignore
      }
    }, 220);
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerStartRef.current || holdActiveRef.current) return;
    const dx = e.clientX - pointerStartRef.current.x;
    const dy = e.clientY - pointerStartRef.current.y;
    if (Math.hypot(dx, dy) > 10) {
      suppressClickRef.current = true;
      if (holdTimerRef.current) {
        clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
    }
  };

  const handleStageClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!active) return;
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    if (Date.now() - activatedAtRef.current < 350) return;

    const p = playerRef.current;
    if (!p) return;
    try {
      if (autoMutedFallbackRef.current) {
        p.unMute();
        autoMutedFallbackRef.current = false;
        setIsMuted(false);
        onMutedChangeRef.current?.(false);
      }
      if (p.getPlayerState?.() === 1) {
        p.pauseVideo();
        setIsPlaying(false);
        if (hideBarTimerRef.current) clearTimeout(hideBarTimerRef.current);
        setBarVisible(true);
      } else {
        p.playVideo();
        setIsPlaying(true);
        setBarVisible(true);
        scheduleHideBar(2200);
      }
    } catch {
      // ignore
    }
  };

  const handleStageDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
  };

  const handleTogglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const p = playerRef.current;
    if (!p) return;
    if (isPlaying) {
      p.pauseVideo();
      setIsPlaying(false);
      if (hideBarTimerRef.current) clearTimeout(hideBarTimerRef.current);
      setBarVisible(true);
    } else {
      p.playVideo();
      setIsPlaying(true);
      scheduleHideBar(2200);
    }
  };

  const applyVolume = useCallback(
    (nextRaw: number) => {
      const next = Math.max(0, Math.min(100, Math.round(nextRaw)));
      setVolume(next);
      savePlayerVolume(next);
      const p = playerRef.current;
      if (next === 0) {
        p?.setVolume?.(0);
        p?.mute();
        autoMutedFallbackRef.current = false;
        setIsMuted(true);
        onMutedChangeRef.current?.(true);
      } else {
        lastNonZeroVolumeRef.current = next;
        p?.unMute();
        p?.setVolume?.(next);
        autoMutedFallbackRef.current = false;
        setIsMuted(false);
        onMutedChangeRef.current?.(false);
      }
    },
    []
  );

  const handleToggleMute = (e: React.MouseEvent) => {
    e.stopPropagation();
    const p = playerRef.current;
    if (!p) return;
    if (isMuted || volume === 0) {
      const restoreVol = volume > 0 ? volume : lastNonZeroVolumeRef.current || 100;
      setVolume(restoreVol);
      savePlayerVolume(restoreVol);
      p.unMute();
      p.setVolume?.(restoreVol);
      autoMutedFallbackRef.current = false;
      setIsMuted(false);
      onMutedChangeRef.current?.(false);
    } else {
      lastNonZeroVolumeRef.current = volume;
      p.mute();
      setIsMuted(true);
      onMutedChangeRef.current?.(true);
    }
    if (isPlaying) scheduleHideBar(2200);
  };

  const handleVolumeSliderChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    applyVolume(Number(e.target.value));
    if (isPlaying) scheduleHideBar(2200);
  };

  const handleVolumeWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const step = e.deltaY < 0 ? 8 : -8;
    const base = isMuted ? 0 : volume;
    applyVolume(base + step);
    if (isPlaying) scheduleHideBar(2200);
  };

  const handleScrubChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.stopPropagation();
    const next = Number(e.target.value);
    setCurrentTime(next);
    playerRef.current?.seekTo(next, true);
  };

  const handleFullscreen = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  };

  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const effectiveVolume = isMuted ? 0 : volume;

  return (
    <div
      ref={containerRef}
      onMouseMove={() => {
        if (!active) return;
        setBarVisible(true);
        if (isPlaying) scheduleHideBar(2200);
      }}
      onMouseLeave={() => {
        if (isPlaying) setBarVisible(false);
      }}
      className="relative w-full h-full bg-black overflow-hidden group"
    >
      <div
        ref={mountRef}
        className="w-full h-full pointer-events-none bg-black [&_iframe]:w-full [&_iframe]:h-full"
      />

      {/* Completely transparent full-frame layer: blocks all clicks/double-clicks on YouTube's
          channel/owner header, title links, and YouTube badges (even in Fullscreen) */}
      {active && (
        <div
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={() => {
            pointerStartRef.current = null;
            stopHold2x();
          }}
          onPointerCancel={() => {
            pointerStartRef.current = null;
            stopHold2x();
          }}
          onPointerLeave={() => {
            if (!holdActiveRef.current) {
              pointerStartRef.current = null;
              stopHold2x();
            }
          }}
          onClick={handleStageClick}
          onDoubleClick={handleStageDoubleClick}
          onContextMenu={(e) => e.preventDefault()}
          className="absolute inset-0 z-10 cursor-pointer select-none touch-pan-y"
          aria-hidden="true"
        >
          {isFastForward2x && (
            <div className="pointer-events-none absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-black/75 text-white text-xs font-mono font-semibold flex items-center gap-1.5 shadow-lg">
              <span>2x</span>
              <FastForward className="w-3.5 h-3.5 text-[#EE8B42] fill-[#EE8B42]" aria-hidden="true" />
            </div>
          )}
        </div>
      )}

      {/* Slim Bottom Control Bar (auto-hides during playback; zero center/top obstruction) */}
      {active && (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`absolute inset-x-0 bottom-0 z-20 px-3 pt-4 pb-1.5 bg-gradient-to-t from-black/80 via-black/35 to-transparent transition-opacity duration-150 ${
            barVisible || !isPlaying ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="relative h-4 flex items-center">
            <div className="w-full h-1 rounded-full bg-white/30 overflow-hidden">
              <div
                className="h-full bg-[#E07E33] rounded-full transition-[width] duration-150"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <input
              type="range"
              min={0}
              max={Math.max(1, duration)}
              step={0.5}
              value={Math.min(currentTime, duration || 1)}
              onPointerDown={() => {
                isSeekingRef.current = true;
                if (hideBarTimerRef.current) clearTimeout(hideBarTimerRef.current);
              }}
              onPointerUp={() => {
                isSeekingRef.current = false;
                if (isPlaying) scheduleHideBar(2200);
              }}
              onBlur={() => {
                isSeekingRef.current = false;
              }}
              onChange={handleScrubChange}
              aria-label="Video progress bar"
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
            />
          </div>

          <div className="flex items-center justify-between gap-2 text-white">
            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center hover:bg-white/15 shrink-0"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-white" />
                ) : (
                  <Play className="w-4 h-4 fill-white" />
                )}
              </button>

              <div
                onWheel={handleVolumeWheel}
                className="flex items-center gap-1.5 pr-1 shrink-0"
              >
                <button
                  type="button"
                  onClick={handleToggleMute}
                  className="min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center hover:bg-white/15"
                  aria-label={effectiveVolume === 0 ? 'Unmute' : 'Mute'}
                >
                  {effectiveVolume === 0 ? (
                    <VolumeX className="w-4 h-4" />
                  ) : effectiveVolume < 50 ? (
                    <Volume1 className="w-4 h-4" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>

                <div className="relative w-14 sm:w-20 h-6 flex items-center">
                  <div className="w-full h-1 rounded-full bg-white/30 overflow-hidden">
                    <div
                      className="h-full bg-[#E07E33] rounded-full transition-[width] duration-75"
                      style={{ width: `${effectiveVolume}%` }}
                    />
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={effectiveVolume}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      isAdjustingVolumeRef.current = true;
                      if (hideBarTimerRef.current) clearTimeout(hideBarTimerRef.current);
                    }}
                    onPointerUp={() => {
                      isAdjustingVolumeRef.current = false;
                      if (isPlaying) scheduleHideBar(2200);
                    }}
                    onBlur={() => {
                      isAdjustingVolumeRef.current = false;
                    }}
                    onChange={handleVolumeSliderChange}
                    aria-label="Volume level"
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                </div>
              </div>

              <span className="ml-0.5 text-[11px] font-mono tabular-nums text-white/90 whitespace-nowrap">
                {formatTime(currentTime)} / {formatTime(duration)}
              </span>
            </div>

            <button
              type="button"
              onClick={handleFullscreen}
              className="min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center hover:bg-white/15 shrink-0"
              aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            >
              {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
