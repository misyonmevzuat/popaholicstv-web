import { useCallback, useEffect, useState } from 'react';
import type { AppNotification, NotificationSettings, VideoItem } from '../types';
import type { NicheCategory } from './usePersonalization';

const SETTINGS_KEY = 'popaholics_notif_settings_v1';
const INBOX_KEY = 'popaholics_notif_inbox_v1';

const DEFAULT_SETTINGS: NotificationSettings = {
  browserEnabled: false,
  categories: {
    blackheads: true,
    cysts: true,
    acne: true,
    spa: true,
    pores: false,
  },
  shortsAlerts: true,
};

function loadSettings(): NotificationSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<NotificationSettings>;
    return {
      browserEnabled: Boolean(parsed.browserEnabled),
      categories: { ...DEFAULT_SETTINGS.categories, ...(parsed.categories || {}) },
      shortsAlerts: parsed.shortsAlerts ?? true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function loadInbox(): AppNotification[] {
  try {
    const raw = localStorage.getItem(INBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function useNotifications() {
  const [settings, setSettings] = useState<NotificationSettings>(loadSettings);
  const [inbox, setInbox] = useState<AppNotification[]>(loadInbox);
  const [toast, setToast] = useState<AppNotification | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
    return Notification.permission;
  });

  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // ignore
    }
  }, [settings]);

  useEffect(() => {
    try {
      localStorage.setItem(INBOX_KEY, JSON.stringify(inbox.slice(0, 30)));
    } catch {
      // ignore
    }
  }, [inbox]);

  const showToast = useCallback((notif: AppNotification) => {
    setToast(notif);
    setTimeout(() => {
      setToast((current) => (current?.id === notif.id ? null : current));
    }, 4500);
  }, []);

  const triggerInstantNotification = useCallback(
    (payload: {
      title: string;
      body: string;
      category: NicheCategory;
      youtubeId: string;
      videoId?: string;
      fireToast?: boolean;
    }) => {
      const notif: AppNotification = {
        id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title: payload.title,
        body: payload.body,
        category: payload.category,
        youtubeId: payload.youtubeId,
        videoId: payload.videoId,
        createdAt: new Date().toISOString(),
        read: false,
      };

      setInbox((prev) => [notif, ...prev].slice(0, 30));

      if (payload.fireToast !== false) {
        showToast(notif);
      }

      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        settings.browserEnabled
      ) {
        try {
          new Notification(notif.title, {
            body: notif.body,
            icon: '/pwa-192x192.png',
            tag: notif.youtubeId,
          });
        } catch {
          // Fallback safely if OS/iframe blocks native Notification constructor
        }
      }

      return notif;
    },
    [settings.browserEnabled, showToast]
  );

  // Sync latest uploads silently on initial load if inbox is empty, and check periodically for updates
  useEffect(() => {
    let cancelled = false;

    const checkLatest = async (isInitial: boolean) => {
      try {
        const res = await fetch('/api/notifications/latest');
        if (!res.ok) return;
        const data = (await res.json()) as { latest?: VideoItem; recent?: VideoItem[] };
        if (cancelled || !data.recent?.length) return;

        setInbox((prev) => {
          if (isInitial && prev.length === 0) {
            return data.recent!.slice(0, 3).map((v, idx) => ({
              id: `seed-${v.youtubeId}`,
              title: `${v.categoryLabel} · New Video`,
              body: v.title,
              category: v.category,
              youtubeId: v.youtubeId,
              videoId: v.id,
              createdAt: v.publishedAt,
              read: idx > 0,
            }));
          }

          if (!isInitial && data.latest) {
            const alreadyKnown = prev.some((n) => n.youtubeId === data.latest!.youtubeId);
            if (!alreadyKnown && settings.categories[data.latest.category]) {
              const nextNotif: AppNotification = {
                id: `live-${data.latest.youtubeId}-${Date.now()}`,
                title: `New ${data.latest.categoryLabel} Video`,
                body: data.latest.title,
                category: data.latest.category,
                youtubeId: data.latest.youtubeId,
                videoId: data.latest.id,
                createdAt: new Date().toISOString(),
                read: false,
              };
              showToast(nextNotif);
              return [nextNotif, ...prev].slice(0, 30);
            }
          }
          return prev;
        });
      } catch {
        // ignore network hiccup
      }
    };

    checkLatest(true);
    const interval = setInterval(() => checkLatest(false), 120000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [settings.categories, showToast]);

  const requestBrowserPermission = useCallback(async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPermission('unsupported');
      setSettings((s) => ({ ...s, browserEnabled: true }));
      return 'unsupported';
    }
    try {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result === 'granted') {
        setSettings((s) => ({ ...s, browserEnabled: true }));
      }
      return result;
    } catch {
      return 'denied';
    }
  }, []);

  const toggleCategoryAlert = useCallback((cat: NicheCategory) => {
    setSettings((prev) => ({
      ...prev,
      categories: {
        ...prev.categories,
        [cat]: !prev.categories[cat],
      },
    }));
  }, []);

  const toggleBrowserEnabled = useCallback(async () => {
    if (!settings.browserEnabled && permission === 'default') {
      await requestBrowserPermission();
      return;
    }
    setSettings((prev) => ({ ...prev, browserEnabled: !prev.browserEnabled }));
  }, [permission, requestBrowserPermission, settings.browserEnabled]);

  const toggleShortsAlerts = useCallback(() => {
    setSettings((prev) => ({ ...prev, shortsAlerts: !prev.shortsAlerts }));
  }, []);

  const markAllRead = useCallback(() => {
    setInbox((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  const markRead = useCallback((id: string) => {
    setInbox((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  const dismissToast = useCallback(() => setToast(null), []);

  const unreadCount = inbox.filter((n) => !n.read).length;

  return {
    settings,
    inbox,
    unreadCount,
    permission,
    toast,
    dismissToast,
    requestBrowserPermission,
    toggleCategoryAlert,
    toggleBrowserEnabled,
    toggleShortsAlerts,
    triggerInstantNotification,
    markAllRead,
    markRead,
  };
}
