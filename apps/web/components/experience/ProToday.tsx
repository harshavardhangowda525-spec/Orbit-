'use client';

import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import type { ExperienceData } from '@/lib/bridge-types';
import { AgentDot } from '@/components/bridge/Hero';
import { LookButton, MeButton } from '@/components/AppNav';

type ProData = NonNullable<ExperienceData['proToday']>;
type Progress = ExperienceData['milestones']['progress'][number];

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Counts from the last shown number to the new one; `bump` is true for a moment when it grows. */
function useRollingNumber(value: number) {
  const [shown, setShown] = useState(reduced() ? value : 0);
  const [bump, setBump] = useState(false);
  const from = useRef(shown);
  const first = useRef(true);
  useEffect(() => {
    if (reduced()) return setShown(value);
    const start = performance.now();
    const a = from.current;
    const ms = first.current ? 1400 : 700;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const v = a + (value - a) * (1 - (1 - t) ** 3);
      from.current = v;
      setShown(v);
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    if (!first.current && value > a) {
      setBump(true);
      setTimeout(() => setBump(false), 480);
    }
    first.current = false;
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return { shown, bump };
}

/** Pro Today hero: the week's money on an aurora sky, with the streak and time saved. */
export function ProHero({ data, greeting, owner, planLabel, compact = false }: { data: ProData; greeting: string; owner: string | null; planLabel: string; compact?: boolean }) {
  const { t, money } = useI18n();
  const { shown, bump } = useRollingNumber(data.weekMoney);
  return (
    <section className={`pro-hero ${compact ? 'compact' : ''}`} data-testid="pro-hero">
      <i className="pro-au a1" aria-hidden />
      <i className="pro-au a2" aria-hidden />
      <i className="pro-au a3" aria-hidden />
      <div className="pro-top">
        <span className="pro-shine">{planLabel}</span>
        {!compact && <span className="me-pair"><LookButton /><span className="pro-me"><MeButton name={owner} look={false} /></span></span>}
      </div>
      {!compact && <h1 className="pro-greet" data-testid="greeting">{greeting}</h1>}
      <p className="pro-label">{t('pro.week_label')}</p>
      <div className={`pro-money ${bump ? 'bump' : ''}`} data-testid="pro-week-money">{money(Math.round(shown), data.currency)}</div>
      <div className="pro-chips">
        {data.streak > 0 && (
          <span className="pro-chip" data-testid="pro-streak">
            <svg className="pro-flame" width="14" height="16" viewBox="0 0 14 16" aria-hidden><path d="M7 0c1 3 5 5 5 9.5A5 5 0 0 1 2 9.5C2 7 3.5 6 4 4c1 1.5 1.5 2.5 1.5 3.5C6.5 6 7.5 3.5 7 0Z" fill="#FFB27A" /></svg>
            {t('pro.streak', { count: data.streak })}
          </span>
        )}
        <span className="pro-chip">{t('pro.bookings', { count: data.weekBookings })}</span>
        {data.hoursSaved > 0 && <span className="pro-chip">{t('pro.hours_saved', { hours: data.hoursSaved })}</span>}
      </div>
    </section>
  );
}

const CONFETTI = ['#5B4CE0', '#A99BFF', '#1E9E5A', '#FFC857', '#E05BB8', '#0A64FF'];

/** Today's wins as they land: a new one slides in on top with a burst of confetti. */
export function WinsToday({ data, timezone }: { data: ProData; timezone: string }) {
  const { t, ts, money } = useI18n();
  const seen = useRef<Set<string> | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [burst, setBurst] = useState(0);
  useEffect(() => {
    const ids = data.today.map((w) => w.id);
    if (seen.current && ids[0] && !seen.current.has(ids[0])) {
      setFresh(ids[0]);
      setBurst((b) => b + 1);
    }
    seen.current = new Set(ids);
  }, [data.today]);
  const at = (iso: string) => new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: timezone }).format(new Date(iso));
  let seed = burst * 7 + 3;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280), seed / 233280);
  return (
    <section className="card pro-card" data-testid="wins-today">
      <div className="pro-card-head">
        <b>{t('pro.wins_today')}</b>
        <span>{t('pro.so_far', { count: data.todayCount })}</span>
      </div>
      <div className="pro-wins">
        {burst > 0 && !reduced() && (
          <span key={burst} className="pro-confetti" aria-hidden>
            {Array.from({ length: 18 }, (_, i) => (
              <i key={i} style={{ background: CONFETTI[i % CONFETTI.length], ['--x' as string]: `${Math.round((rnd() - 0.3) * 260)}px`, ['--y' as string]: `${Math.round(rnd() * 120 - 70)}px`, ['--r' as string]: `${Math.round(rnd() * 540)}deg` }} />
            ))}
          </span>
        )}
        {data.today.length === 0 && <p className="pro-empty">{t('pro.wins_empty')}</p>}
        {data.today.map((w) => (
          <div key={w.id} className={`pro-win ${w.id === fresh ? 'in' : ''}`}>
            <AgentDot agent={w.agent} size="sm" />
            <span className="pro-win-text"><b>{ts(w.sentence)}</b><span>{t(`agent.${w.agent}.name`)} · {at(w.at)}</span></span>
            {w.value > 0 && <b className="pro-amt">+{money(w.value, data.currency)}</b>}
          </div>
        ))}
      </div>
    </section>
  );
}

const RING = ['#0A64FF', '#1E9E5A', '#6B3FD9'];

/** The next milestones as rings; tap one to read how far along it is. */
export function MilestoneRings({ progress, currency }: { progress: Progress[]; currency: string }) {
  const { t, money } = useI18n();
  const [sel, setSel] = useState(0);
  if (!progress.length) return null;
  const cur = progress[Math.min(sel, progress.length - 1)];
  const left = Math.max(0, cur.target - cur.value);
  const fmt = (p: Progress, v: number) => (p.key.startsWith('earned') ? money(v, currency) : String(Math.round(v)));
  return (
    <section className="card pro-card" data-testid="milestone-rings">
      <div className="pro-card-head"><b>{t('pro.milestones')}</b><span>{t('pro.tap_one')}</span></div>
      <div className="pro-rings">
        {progress.map((p, i) => {
          const pct = Math.max(0, Math.min(100, (p.value / p.target) * 100));
          return (
            <button key={p.key} type="button" className="pro-ring" aria-pressed={i === sel} onClick={() => setSel(i)}>
              <span className="pro-ring-dial" style={{ background: `conic-gradient(${RING[i % RING.length]} ${pct}%, rgba(118,118,128,.16) 0)` }}>
                <span>{Math.floor(pct)}%</span>
              </span>
              <b>{t(`pro.mile.${p.key}`)}</b>
            </button>
          );
        })}
      </div>
      <p className="pro-mile-note">{t('pro.mile_note', { now: fmt(cur, cur.value), target: fmt(cur, cur.target), left: fmt(cur, left) })}</p>
    </section>
  );
}
