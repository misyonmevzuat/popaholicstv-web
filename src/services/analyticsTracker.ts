const SESSION_ID_KEY = 'popaholics_analytics_session_id';
const SESSION_STARTED_FLAG_KEY = 'popaholics_analytics_session_started';
const SESSION_START_TIME_KEY = 'popaholics_analytics_started_at';

function generateSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sess_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function getOrCreateAnalyticsSessionId(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing = window.sessionStorage.getItem(SESSION_ID_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,80}$/.test(existing)) {
      return existing;
    }
    const created = generateSessionId();
    window.sessionStorage.setItem(SESSION_ID_KEY, created);
    return created;
  } catch {
    return generateSessionId();
  }
}

function getOrSetSessionStartMs(): number {
  if (typeof window === 'undefined') return Date.now();
  try {
    const raw = window.sessionStorage.getItem(SESSION_START_TIME_KEY);
    const parsed = raw ? Number(raw) : NaN;
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
    const now = Date.now();
    window.sessionStorage.setItem(SESSION_START_TIME_KEY, String(now));
    return now;
  } catch {
    return Date.now();
  }
}

function detectClientDeviceType(): 'Mobile' | 'Desktop' {
  if (typeof navigator === 'undefined') return 'Desktop';
  const ua = navigator.userAgent || '';
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet/i.test(ua)) {
    return 'Mobile';
  }
  return typeof window !== 'undefined' && window.innerWidth <= 768 ? 'Mobile' : 'Desktop';
}

function sendBeaconOrKeepalive(payload: Record<string, unknown>) {
  if (typeof window === 'undefined') return;
  const body = JSON.stringify(payload);
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const blob = new Blob([body], { type: 'application/json' });
      const queued = navigator.sendBeacon('/api/analytics/track', blob);
      if (queued) return;
    }
  } catch {
    // fall through to fetch keepalive
  }
  void fetch('/api/analytics/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
  }).catch(() => {});
}

let trackerInitialized = false;
let lastTrackedVideoKey = '';
let lastTrackedVideoAt = 0;

export function initVisitorAnalyticsSession(): () => void {
  if (typeof window === 'undefined') return () => {};

  const sessionId = getOrCreateAnalyticsSessionId();
  const startedAtMs = getOrSetSessionStartMs();

  let alreadySentStart = false;
  try {
    alreadySentStart = window.sessionStorage.getItem(SESSION_STARTED_FLAG_KEY) === '1';
  } catch {
    alreadySentStart = false;
  }

  if (!alreadySentStart && !trackerInitialized) {
    try {
      window.sessionStorage.setItem(SESSION_STARTED_FLAG_KEY, '1');
    } catch {
      // ignore storage errors
    }
    void fetch('/api/analytics/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'session_start',
        sessionId,
        referrer: document.referrer || '',
        deviceType: detectClientDeviceType(),
      }),
    }).catch(() => {});
  }

  trackerInitialized = true;

  let lastBeaconSentAt = 0;
  const flushSessionDuration = () => {
    const now = Date.now();
    if (now - lastBeaconSentAt < 750) return;
    lastBeaconSentAt = now;
    const durationSeconds = Math.max(1, Math.min(86400, Math.round((now - startedAtMs) / 1000)));
    sendBeaconOrKeepalive({
      event: 'session_end',
      sessionId,
      durationSeconds,
      deviceType: detectClientDeviceType(),
    });
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'hidden') {
      flushSessionDuration();
    }
  };

  window.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pagehide', flushSessionDuration);
  window.addEventListener('beforeunload', flushSessionDuration);

  return () => {
    window.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pagehide', flushSessionDuration);
    window.removeEventListener('beforeunload', flushSessionDuration);
  };
}

export function trackAnalyticsVideoWatch(params: {
  videoId: string;
  videoTitle?: string;
  videoSlug?: string;
  categoryLabel?: string;
}) {
  if (typeof window === 'undefined' || !params.videoId) return;
  const now = Date.now();
  if (params.videoId === lastTrackedVideoKey && now - lastTrackedVideoAt < 1500) {
    return;
  }
  lastTrackedVideoKey = params.videoId;
  lastTrackedVideoAt = now;

  const sessionId = getOrCreateAnalyticsSessionId();
  void fetch('/api/analytics/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({
      event: 'video_watch',
      sessionId,
      videoId: params.videoId,
      videoTitle: params.videoTitle || '',
      videoSlug: params.videoSlug || '',
      categoryLabel: params.categoryLabel || '',
      deviceType: detectClientDeviceType(),
    }),
  }).catch(() => {});
}
