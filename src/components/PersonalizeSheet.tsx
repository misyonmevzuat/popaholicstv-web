import React from 'react';
import { Check, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import { NICHE_CATEGORIES } from '../constants';
import type { NicheCategory } from '../hooks/usePersonalization';

interface PersonalizeSheetProps {
  open: boolean;
  onClose: () => void;
  preferredCategories: NicheCategory[];
  watchedCount: number;
  likedCount: number;
  savedCount: number;
  onToggleCategory: (cat: NicheCategory) => void;
  onReset: () => void;
}

export const PersonalizeSheet: React.FC<PersonalizeSheetProps> = ({
  open,
  onClose,
  preferredCategories,
  watchedCount,
  likedCount,
  savedCount,
  onToggleCategory,
  onReset,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="personalize-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full sm:max-w-md max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#151921] border border-zinc-200 dark:border-zinc-800 shadow-2xl overflow-hidden">
        <div className="sm:hidden pt-3 pb-1 flex justify-center">
          <span className="w-10 h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-700" />
        </div>

        <div className="px-5 py-4 border-b border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="w-5 h-5 text-[#C8641B] dark:text-[#EE8B42]" aria-hidden="true" />
            <h2 id="personalize-title" className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
              Personalize Your Feed
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed">
            Pick the video topics you enjoy. Your &ldquo;For You&rdquo; tab updates automatically
            based on your selections, watch history, and likes.
          </p>

          {/* Interest checkboxes */}
          <div className="space-y-2">
            {NICHE_CATEGORIES.map((cat) => {
              const selected = preferredCategories.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => onToggleCategory(cat.id)}
                  aria-pressed={selected}
                  className={`w-full min-h-[56px] px-4 py-3 rounded-2xl border text-left flex items-center justify-between gap-3 transition-colors ${
                    selected
                      ? 'bg-[#E07E33]/10 border-[#E07E33]/50 text-zinc-900 dark:text-zinc-50'
                      : 'bg-zinc-50 dark:bg-[#0C0E12] border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800/60'
                  }`}
                >
                  <div>
                    <p className="text-sm font-semibold">{cat.label}</p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">{cat.subtitle}</p>
                  </div>
                  <span
                    className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                      selected
                        ? 'bg-[#C8641B] dark:bg-[#E07E33] text-white'
                        : 'border border-zinc-300 dark:border-zinc-700'
                    }`}
                  >
                    {selected && <Check className="w-4 h-4" aria-hidden="true" />}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Activity summary with tabular-nums */}
          <div className="grid grid-cols-3 gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
            <div className="p-3 rounded-xl bg-zinc-50 dark:bg-[#0C0E12] text-center">
              <p className="text-lg font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                {watchedCount}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Watched</p>
            </div>
            <div className="p-3 rounded-xl bg-zinc-50 dark:bg-[#0C0E12] text-center">
              <p className="text-lg font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                {likedCount}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Likes</p>
            </div>
            <div className="p-3 rounded-xl bg-zinc-50 dark:bg-[#0C0E12] text-center">
              <p className="text-lg font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-50">
                {savedCount}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Saved</p>
            </div>
          </div>
        </div>

        <div className="px-5 py-4 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onReset}
            className="min-h-[44px] px-3 rounded-xl inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-6 rounded-xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-sm font-semibold hover:opacity-90 transition-opacity"
          >
            Apply Feed
          </button>
        </div>
      </div>
    </div>
  );
};
