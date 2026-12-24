'use client';

import { useMemo, useState } from 'react';
import { translate } from '@orbit/shared';
import { Btn, Sec } from '@/components/ui/Ui';
import { localeOf } from './times';

export interface Slot { start: string; staffId?: string | null }

/** Pick a day, then a free time, grouped into morning, afternoon and evening. */
export function SlotPicker({ slots, tz, lang, value, onPick }: { slots: Slot[]; tz: string; lang: string; value: string | null; onPick: (s: Slot) => void }) {
  const t = (k: string) => translate(lang, k);
  const f = (iso: string, o: Intl.DateTimeFormatOptions, l = localeOf(lang)) => new Intl.DateTimeFormat(l, { ...o, timeZone: tz }).format(new Date(iso));
  const key = (iso: string) => f(iso, {}, 'en-CA');
  const days = useMemo(() => {
    const m = new Map<string, Slot[]>();
    for (const s of slots) m.set(key(s.start), [...(m.get(key(s.start)) ?? []), s]);
    return [...m.entries()].slice(0, 7);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots, tz]);
  const [day, setDay] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const cur = days.find(([d]) => d === (day ?? (value ? key(value) : ''))) ?? days[0];
  if (!cur) return null;
  const hour = (s: Slot) => Number(f(s.start, { hour: '2-digit', hourCycle: 'h23' }, 'en-GB'));
  // A free time every 15 minutes is a wall of buttons: start with the hours and half hours, the rest one tap away.
  const tidy = cur[1].length > 18 ? cur[1].filter((s) => new Date(s.start).getMinutes() % 30 === 0 || s.start === value) : cur[1];
  const list = all || tidy.length < 6 ? cur[1] : tidy;
  const parts: [string, Slot[]][] = [
    ['book.morning', list.filter((s) => hour(s) < 12)],
    ['book.afternoon', list.filter((s) => hour(s) >= 12 && hour(s) < 17)],
    ['book.evening', list.filter((s) => hour(s) >= 17)],
  ];
  return (
    <>
      <div className="sh-days" role="group" aria-label={t('book.pick_day')}>
        {days.map(([d, [first]]) => (
          <button key={d} type="button" aria-pressed={d === cur[0]} aria-label={f(first!.start, { weekday: 'long', day: 'numeric', month: 'long' })} onClick={() => setDay(d)} data-testid="day">
            <span>{f(first!.start, { weekday: 'short' })}</span><b>{f(first!.start, { day: 'numeric' })}</b>
          </button>
        ))}
      </div>
      {parts.filter(([, l]) => l.length).map(([k, l]) => (
        <Sec key={k} title={t(k)}>
          <div className="sh-slots">
            {l.map((s) => <button key={s.start} type="button" aria-pressed={s.start === value} onClick={() => onPick(s)} data-testid="slot">{f(s.start, { hour: 'numeric', minute: '2-digit' })}</button>)}
          </div>
        </Sec>
      ))}
      {list.length < cur[1].length && <Btn kind="text" onClick={() => setAll(true)}>{t('book.more_times')}</Btn>}
    </>
  );
}
