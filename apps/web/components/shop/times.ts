import { WEEKDAYS, translate, type WeeklyHours, type Weekday } from '@orbit/shared';

export const localeOf = (lang: string) => (lang === 'en' ? 'en-IN' : `${lang}-IN`);

/** "10 am" from "10:00". */
export function clock(lang: string, hm: string) {
  const [h, m] = hm.split(':').map(Number);
  return new Intl.DateTimeFormat(localeOf(lang), { hour: 'numeric', ...(m ? { minute: '2-digit' } : {}), timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 1, h, m)));
}
/** "Saturday 26 December, 4:00 pm" */
export function when(lang: string, iso: string, tz?: string) {
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(localeOf(lang), { ...o, timeZone: tz }).format(new Date(iso));
  return `${f({ weekday: 'long' })} ${f({ day: 'numeric', month: 'long' })}, ${f({ hour: 'numeric', minute: '2-digit' })}`;
}

/** "Open until 9 pm", "Opens 10 am tomorrow", "Opens 10 am Monday". Null when the shop has no hours. */
export function openLine(lang: string, hours: WeeklyHours, tz: string, openNow: boolean, at = new Date()): string | null {
  const t = (k: string, p: Record<string, string | number> = {}) => translate(lang, k, p);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at).map((x) => [x.type, x.value]));
  const today = WEEKDAYS.indexOf(parts.weekday!.toLowerCase().slice(0, 3) as Weekday);
  const now = `${parts.hour}:${parts.minute}`;
  const ranges = (i: number) => { const d = hours[WEEKDAYS[i % 7]!]; return d?.open ? d.ranges : []; };
  if (openNow) {
    const r = ranges(today).find((x) => x.from <= now && now < x.to);
    return r ? t('public.open_until', { time: clock(lang, r.to) }) : t('public.open');
  }
  for (let d = 0; d < 8; d++) {
    const r = ranges(today + d).find((x) => d > 0 || x.from > now);
    if (!r) continue;
    const time = clock(lang, r.from);
    return d === 0 ? t('public.opens_at', { time }) : d === 1 ? t('public.opens_tomorrow', { time }) : t('public.opens_day', { time, day: t(`weekday.${WEEKDAYS[(today + d) % 7]}`) });
  }
  return null;
}

/** The week in as few lines as it takes: days next to each other with the same hours share one. */
export function weekLines(lang: string, hours: WeeklyHours): { days: string; text: string | null }[] {
  const t = (k: string, p: Record<string, string | number> = {}) => translate(lang, k, p);
  const text = (d: Weekday) => (hours[d]?.open ? hours[d].ranges.map((r) => `${clock(lang, r.from)} – ${clock(lang, r.to)}`).join(', ') : null);
  const runs: { from: Weekday; to: Weekday; text: string | null }[] = [];
  for (const d of WEEKDAYS) {
    const last = runs[runs.length - 1];
    if (last && last.text === text(d)) last.to = d;
    else runs.push({ from: d, to: d, text: text(d) });
  }
  return runs.map((r) => ({
    text: r.text,
    days: runs.length === 1 ? t('public.every_day') : r.from === r.to ? t(`weekday.${r.from}`) : t('public.days', { from: t(`weekday.${r.from}`), to: t(`weekday.${r.to}`) }),
  }));
}
