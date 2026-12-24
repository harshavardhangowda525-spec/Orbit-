type T = (k: string, p?: Record<string, string | number>) => string;

/** "5 min ago", "3 hr ago", "yesterday", in the owner's language. */
export function timeAgo(iso: string, t: T) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return t('time.just_now');
  if (mins < 60) return t('time.min_ago', { count: mins });
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return t('time.hr_ago', { count: hrs });
  return t('time.day_ago', { count: Math.round(hrs / 24) });
}
