'use client';

import { useState } from 'react';
import { WEEKDAYS, type Weekday, type WeeklyHours } from '@orbit/shared';
import { useI18n } from '@/lib/i18n';
import { Btn, Field, List, Note, Row, Sheet, Toggle, Val } from '@/components/ui/Ui';

const DEFAULT = [{ from: '10:00', to: '19:00' }];

/** "10 am – 9 pm" in the owner's language. */
export function useClock() {
  const { lang } = useI18n();
  return (hm: string) => {
    const [h, m] = hm.split(':').map(Number);
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { hour: 'numeric', ...(m ? { minute: '2-digit' } : {}), timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 1, h, m)));
  };
}

/** The week: a switch for each day; tap a day's times to change them. */
export function HoursList({ hours, onChange }: { hours: WeeklyHours; onChange: (h: WeeklyHours) => void }) {
  const { t } = useI18n();
  const clock = useClock();
  const [day, setDay] = useState<Weekday | null>(null);
  return (
    <>
      <List data-testid="hours">
        {WEEKDAYS.map((d) => {
          const x = hours[d];
          const name = t(`weekday.${d}`);
          const text = x.open ? x.ranges.map((r) => `${clock(r.from)} – ${clock(r.to)}`).join(', ') : null;
          return (
            <Row key={d} plain t={name} data-day={d} end={
              <>
                {text ? <button type="button" className="hr-time" onClick={() => setDay(d)} aria-label={`${name}, ${text}`}>{text}</button> : <Note>{t('common.closed')}</Note>}
                <Toggle on={x.open} label={t('biz.day_open', { day: name })} onChange={(open) => onChange({ ...hours, [d]: { open, ranges: x.ranges.length ? x.ranges : DEFAULT } })} />
              </>
            } />
          );
        })}
      </List>
      {day && <DaySheet day={day} hours={hours} onClose={() => setDay(null)} onSave={(h) => { setDay(null); onChange(h); }} />}
    </>
  );
}

function DaySheet({ day, hours, onClose, onSave }: { day: Weekday; hours: WeeklyHours; onClose: () => void; onSave: (h: WeeklyHours) => void }) {
  const { t } = useI18n();
  const [ranges, setRanges] = useState(hours[day].ranges.length ? hours[day].ranges : DEFAULT);
  const [every, setEvery] = useState(false);
  const ok = ranges.every((r, i) => r.from && r.to && r.from < r.to && (!i || ranges[i - 1]!.to <= r.from));
  const put = (i: number, k: 'from' | 'to', v: string) => setRanges(ranges.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const save = () => onSave(Object.fromEntries(WEEKDAYS.map((d) => [d, d === day || (every && hours[d].open) ? { open: true, ranges } : hours[d]])) as WeeklyHours);
  return (
    <Sheet title={t(`weekday.${day}`)} onClose={onClose} testId="day-sheet">
      <div className="u-stack">
        {ranges.map((r, i) => (
          <div key={i} className="u-two">
            <Field label={t('biz.opens')}><input className="u-input" type="time" value={r.from} onChange={(e) => put(i, 'from', e.target.value)} /></Field>
            <Field label={t('biz.closes')}><input className="u-input" type="time" value={r.to} onChange={(e) => put(i, 'to', e.target.value)} /></Field>
          </div>
        ))}
        {ranges.length < 2
          ? <Btn kind="text" onClick={() => setRanges([{ from: ranges[0]!.from, to: '13:00' }, { from: '16:00', to: ranges[0]!.to > '16:00' ? ranges[0]!.to : '21:00' }])}>{t('biz.add_break')}</Btn>
          : <Btn kind="text" onClick={() => setRanges([{ from: ranges[0]!.from, to: ranges[1]!.to }])}>{t('biz.no_break')}</Btn>}
        <List className="in"><Row plain t={t('biz.every_day')} end={<Toggle on={every} label={t('biz.every_day')} onChange={setEvery} />} /></List>
        {!ok && <p className="u-err">{t('biz.times_wrong')}</p>}
        <Btn disabled={!ok} onClick={save}>{t('common.save')}</Btn>
      </div>
    </Sheet>
  );
}
