import type { VideoCategory } from './types';
import type { NicheCategory } from './hooks/usePersonalization';

export const VIDEO_CATEGORIES: VideoCategory[] = [
  {
    id: 'all',
    label: 'All',
    description: 'Latest curated skincare and extraction videos',
  },
  {
    id: 'for-you',
    label: 'For You',
    description: 'Personalized feed based on your watch history and interests',
  },
  {
    id: 'blackheads',
    label: 'Blackheads',
    description: 'Deep blackhead and comedone extraction sessions',
  },
  {
    id: 'cysts',
    label: 'Cysts & Lipomas',
    description: 'Dermatology cyst and steatocystoma removals',
  },
  {
    id: 'acne',
    label: 'Acne Treatments',
    description: 'Professional acne treatment and skincare sessions',
  },
  {
    id: 'spa',
    label: 'Relaxing Spa',
    description: 'Relaxing facial spa and extraction sessions',
  },
  {
    id: 'pores',
    label: 'Pores & Sebum',
    description: 'Close-up pore clearing and sebum extractions',
  },
];

export const NICHE_CATEGORIES: { id: NicheCategory; label: string; subtitle: string }[] = [
  { id: 'blackheads', label: 'Blackheads', subtitle: 'Comedone and deep blackhead extractions' },
  { id: 'cysts', label: 'Cysts & Lipomas', subtitle: 'Clinic cyst and dilated pore procedures' },
  { id: 'acne', label: 'Acne Treatments', subtitle: 'Acne care and clearing treatments' },
  { id: 'spa', label: 'Relaxing Spa', subtitle: 'Soothing facial spa skincare sessions' },
  { id: 'pores', label: 'Pores & Sebum', subtitle: 'Macro pore and sebum clearing videos' },
];

export function formatUSDate(isoDate: string): string {
  try {
    const date = new Date(isoDate);
    if (Number.isNaN(date.getTime())) return 'Recent';
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
  } catch {
    return 'Recent';
  }
}
