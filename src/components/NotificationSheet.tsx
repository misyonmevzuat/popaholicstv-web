import React from 'react';
import { Bell, BellRing, CheckCheck, Play, Send, X } from 'lucide-react';
import { formatUSDate, NICHE_CATEGORIES } from '../constants';
import type { AppNotification, NotificationSettings, VideoItem } from '../types';
import type { NicheCategory } from '../hooks/usePersonalization';

interface NotificationSheetProps {
  open: boolean;
  onClose: () => void;
  settings: NotificationSettings;
  permission: NotificationPermission | 'unsupported';
  inbox: AppNotification[];
  latestVideo?: VideoItem;
  onToggleBrowser: () => void;
  onToggleCategoryAlert: (cat: NicheCategory) => void;
  onToggleShortsAlerts: () => void;
  onMarkAllRead: () => void;
  onSelectNotification: (notif: AppNotification) => void;
  onSendTestNotification: () => void;
}

export const NotificationSheet: React.FC<NotificationSheetProps> = ({
  open,
  onClose,
  settings,
  permission,
  inbox,
  onToggleBrowser,
  onToggleCategoryAlert,
  onToggleShortsAlerts,
  onMarkAllRead,
  onSelectNotification,
  onSendTestNotification,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="notif-sheet-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-lg max-h-[88vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
        {/* Mobile grab handle */}
        <div className="sm:hidden pt-3 pb-1 flex justify-center">
          <span className="w-10 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
        </div>

        {/* Header */}
        <div className="px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Bell className="w-5 h-5 text-[#C8641B] dark:text-[#EE8B42]" aria-hidden="true" />
            <h2 id="notif-sheet-title" className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
              Instant Alerts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            aria-label="Close notifications panel"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6">
          {/* Push Alert Master Switch */}
          <section className="rounded-2xl bg-zinc-50 dark:bg-[#0C0E12] border border-zinc-200/80 dark:border-zinc-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                  Device &amp; Browser Alerts
                </p>
                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                  {permission === 'denied'
                    ? 'Browser notifications are blocked; in-app alerts remain active.'
                    : settings.browserEnabled
                    ? 'You will get instant alerts whenever new videos drop.'
                    : 'Get notified immediately when new videos and Shorts go live.'}
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.browserEnabled}
                onClick={onToggleBrowser}
                className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                  settings.browserEnabled
                    ? 'bg-[#C8641B] dark:bg-[#E07E33]'
                    : 'bg-zinc-300 dark:bg-zinc-700'
                }`}
                aria-label="Toggle instant alerts"
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform ${
                    settings.browserEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            <div className="pt-2 border-t border-zinc-200/70 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                Permission:{' '}
                <strong className="text-zinc-800 dark:text-zinc-200 font-medium">
                  {permission === 'granted'
                    ? 'Enabled'
                    : permission === 'denied'
                    ? 'Blocked'
                    : permission === 'unsupported'
                    ? 'In-App'
                    : 'Pending'}
                </strong>
              </span>
              <button
                type="button"
                onClick={onSendTestNotification}
                className="min-h-[40px] px-3.5 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Send Test Alert</span>
              </button>
            </div>
          </section>

          {/* Category Notification Subscriptions */}
          <section className="space-y-2.5">
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
              Topic Alert Preferences
            </h3>
            <div className="divide-y divide-zinc-100 dark:divide-zinc-800/80 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 overflow-hidden">
              {NICHE_CATEGORIES.map((cat) => {
                const active = settings.categories[cat.id];
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => onToggleCategoryAlert(cat.id)}
                    className="w-full min-h-[52px] px-4 py-2.5 flex items-center justify-between gap-3 text-left bg-white dark:bg-[#151921] hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors"
                  >
                    <div>
                      <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                        {cat.label}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">{cat.subtitle}</p>
                    </div>
                    <span
                      className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                        active
                          ? 'text-[#C8641B] dark:text-[#EE8B42]'
                          : 'text-zinc-400 dark:text-zinc-500'
                      }`}
                    >
                      {active ? 'On' : 'Off'}
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                onClick={onToggleShortsAlerts}
                className="w-full min-h-[52px] px-4 py-2.5 flex items-center justify-between gap-3 text-left bg-white dark:bg-[#151921] hover:bg-zinc-50 dark:hover:bg-zinc-800/40 transition-colors"
              >
                <div>
                  <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                    Daily Shorts Digest
                  </p>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Notify me when new vertical Shorts are posted
                  </p>
                </div>
                <span
                  className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                    settings.shortsAlerts
                      ? 'text-[#C8641B] dark:text-[#EE8B42]'
                      : 'text-zinc-400 dark:text-zinc-500'
                  }`}
                >
                  {settings.shortsAlerts ? 'On' : 'Off'}
                </span>
              </button>
            </div>
          </section>

          {/* Notification Inbox */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                Recent Alerts
              </h3>
              {inbox.some((n) => !n.read) && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="min-h-[36px] px-2.5 rounded-lg inline-flex items-center gap-1 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                >
                  <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Mark all read</span>
                </button>
              )}
            </div>

            {inbox.length === 0 ? (
              <p className="text-sm text-zinc-500 dark:text-zinc-400 py-6 text-center">
                No alerts yet.
              </p>
            ) : (
              <div className="space-y-2">
                {inbox.map((notif) => (
                  <button
                    key={notif.id}
                    type="button"
                    onClick={() => onSelectNotification(notif)}
                    className={`w-full text-left p-3.5 rounded-2xl border transition-colors flex items-start gap-3 ${
                      notif.read
                        ? 'bg-white dark:bg-[#151921] border-zinc-200/70 dark:border-zinc-800'
                        : 'bg-[#E07E33]/5 dark:bg-[#E07E33]/10 border-[#E07E33]/30 dark:border-[#E07E33]/35'
                    }`}
                  >
                    <span className="w-9 h-9 rounded-xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center shrink-0 text-[#C8641B] dark:text-[#EE8B42]">
                      {notif.read ? (
                        <Play className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <BellRing className="w-4 h-4" aria-hidden="true" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-xs font-semibold text-[#C8641B] dark:text-[#EE8B42] truncate">
                          {notif.title}
                        </p>
                        <span className="text-[11px] text-zinc-400 dark:text-zinc-500 shrink-0">
                          {formatUSDate(notif.createdAt)}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100 line-clamp-2 mt-0.5">
                        {notif.body}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
