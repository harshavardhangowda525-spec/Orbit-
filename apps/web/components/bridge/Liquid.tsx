'use client';

import { CoverFlow, Odometer } from '@/components/motion/Kit';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import type { AvatarStyle, Sentence } from '@orbit/shared';
import { useI18n } from '@/lib/i18n';
import { useCountUp } from '@/lib/motion';
import { MeButton } from '@/components/AppNav';
import { AgentGlyph } from '@/components/experience/PlanBadge';
import type { CrewMember, TickerItem } from './Hero';
import { AGENT_INITIAL } from './Hero';

/** Each agent's own colour (Liquid). */
export const AGENT_COLOR: Record<string, string> = {
  orbit: '#0B0B0F', aria: '#0A64FF', nudge: '#F26B1D', ledger: '#1E9E5A', vox: '#6B3FD9', spark: '#E8467C', muse: '#0B7A75', khata: '#3C3C43',
};
/** A light tint of each agent's colour, for icon tiles and avatars. */
export const AGENT_TINT: Record<string, [string, string]> = {
  orbit: ['#E4E5EB', '#3C3C43'], aria: ['#E1ECFF', '#0A64FF'], nudge: ['#FFE8DA', '#D9480F'], ledger: ['#DDF5E8', '#1E9E5A'],
  vox: ['#EEE6FF', '#6B3FD9'], spark: ['#FFE3EC', '#C2185B'], muse: ['#D9F0EE', '#0B7A75'], khata: ['#E4E5EB', '#3C3C43'],
};

/** A big page title (34px) with the owner's avatar on the right, as on every tab. */
export function PageHead({ title, sub, children, owner }: { title: string; sub?: React.ReactNode; children?: React.ReactNode; owner?: string | null }) {
  return (
    <header className="lq-pagehead rv">
      <div className="lq-pagehead-row">
        <h1>{title}</h1>
        <span className="lq-pagehead-right">{children}<MeButton name={owner} size={36} /></span>
      </div>
      {sub && <p className="lq-sub">{sub}</p>}
    </header>
  );
}

/** Today's header: the day and business in small capitals, then the greeting; the owner's avatar on the right. */
export function TodayHead({ dateLine, greeting, owner, badge }: { dateLine: string; greeting: string; owner: string | null; badge?: React.ReactNode }) {
  return (
    <header className="lq-todayhead rv">
      <div>
        <div className="lq-date"><span className="lq-dt">{dateLine}</span>{badge}</div>
        <h1 data-testid="greeting">{greeting || ' '}</h1>
      </div>
      <MeButton name={owner} />
    </header>
  );
}

/**
 * The hero: the Pulse in a ring, the Crew travelling round it (tap one to open
 * it in Crew), and one sentence about the day.
 */
export function HeroOrbit({ crew, score, sentence, onAgent, animate, avatarStyle = 'initials', ticker, trails = false, branches = [] }: {
  crew: CrewMember[]; score: number; sentence: string; onAgent: (a: string) => void; animate: boolean; avatarStyle?: AvatarStyle; ticker?: React.ReactNode;
  /** Pro+: the Crew leave soft trails. Business+: each branch sits on an outer ring. */
  trails?: boolean; branches?: { id: string; name: string }[];
}) {
  const { t } = useI18n();
  const shown = useCountUp(score, animate);
  const [drawn, setDrawn] = useState(!animate);
  useEffect(() => {
    const id = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const C = 2 * Math.PI * 45;
  const members = crew.filter((c) => c.agent !== 'orbit');
  return (
    <section className="lq-hero rv" data-testid="pulse">
      <div className="lq-hero-top">
        <span>{t('hero.working')}</span>
        <span className="lq-live"><i className="live-dot" />{t('hero.live')}</span>
      </div>
      <div className={`lq-orbit ${trails ? 'trails' : ''} ${branches.length ? 'constellation' : ''}`} role="group" aria-label={t('hero.orbit_label')} data-testid="orbit-system" data-trails={trails ? 'true' : 'false'}>
        {branches.length > 0 && (
          <div className="lq-branches" data-testid="constellation-ring">
            {branches.map((b, i) => {
              const a = (i / branches.length) * Math.PI * 2 + Math.PI / 4;
              return <span key={b.id} className="lq-branch" data-testid="branch-dot" title={b.name} style={{ left: `${50 + 54 * Math.sin(a)}%`, top: `${50 - 54 * Math.cos(a)}%` }}>{b.name}</span>;
            })}
          </div>
        )}
        <svg width="200" height="200" viewBox="0 0 200 200" aria-hidden>
          <circle cx="100" cy="100" r="90" fill="none" stroke="rgba(11,11,15,.08)" strokeWidth="1" strokeDasharray="2 5" />
          <circle cx="100" cy="100" r="45" fill="none" stroke="rgba(11,11,15,.08)" strokeWidth="6" />
          <circle
            className="lq-arc" cx="100" cy="100" r="45" fill="none" strokeWidth="6" strokeLinecap="round" transform="rotate(-90 100 100)"
            strokeDasharray={C} strokeDashoffset={drawn ? C * (1 - Math.max(0, Math.min(100, score)) / 100) : C}
          />
        </svg>
        <div className="lq-orb">
          {members.map((m, i) => {
            const a = (i / members.length) * Math.PI * 2;
            return (
              <button
                key={m.agent}
                type="button"
                className={`lq-sat ${m.enabled ? '' : 'off'} ${m.working ? 'working' : ''}`}
                style={{ left: 100 + 89 * Math.sin(a) - 13, top: 100 - 89 * Math.cos(a) - 13, ['--c' as any]: AGENT_COLOR[m.agent] ?? '#0B0B0F' }}
                onClick={() => onAgent(m.agent)}
                aria-label={t('hero.agent_label', { agent: m.name, status: `@crew.status.${m.working ? 'working' : m.enabled === false ? 'off' : 'idle'}` })}
              >
                <AgentGlyph agent={m.agent} style={avatarStyle} />
              </button>
            );
          })}
        </div>
        <div className="lq-core" aria-label={t('pulse.score_label', { score })}>
          <div>
            <b data-testid="pulse-score">{Math.round(shown)}</b>
            <span>PULSE</span>
          </div>
        </div>
      </div>
      <p className="lq-sentence" data-testid="pulse-sentence">{sentence}</p>
      {ticker}
    </section>
  );
}

/** Money today, bookings today, need you: three small glass tiles. */
export function LiquidStats({ money, bookings, needYou, currency, animate }: { money: number; bookings: number; needYou: number; currency: string; animate: boolean }) {
  const { t, money: fmt } = useI18n();
  return (
    <div className="lq-stats tiles phone rv" data-testid="tiles">
      <div className="lq-stat"><b><Odometer value={money} from0={animate} format={(v) => fmt(Math.round(v), currency)} /></b><span>{t('tiles.money_today')}</span></div>
      <div className="lq-stat"><b><Odometer value={bookings} from0={animate} /></b><span>{t('tiles.bookings_today')}</span></div>
      <div className="lq-stat attn" data-testid="tile-need-you"><b><Odometer value={needYou} /></b><span>{t('tiles.need_you')}</span></div>
    </div>
  );
}

export interface UpNextItem { id: string; startAt: string; customer: string | null; service: string | null; staff: string | null }

/** The next bookings today: time, who and what, and with whom. */
export function UpNext({ items, timezone, onOpen }: { items: UpNextItem[]; timezone: string; onOpen?: () => void }) {
  const { t, lang } = useI18n();
  if (!items.length) return null;
  const time = (iso: string) =>
    new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: timezone })
      .formatToParts(new Date(iso)).filter((p) => p.type === 'hour' || p.type === 'minute' || p.type === 'literal').map((p) => p.value).join('').trim();
  return (
    <section className="lq-group rv" data-testid="up-next">
      <h2>{t('today.up_next')}</h2>
      <button type="button" className="lq-list lq-upnext" onClick={onOpen}>
        {items.map((b) => (
          <span key={b.id} className="lq-upnext-row">
            <b>{time(b.startAt)}</b>
            <span className="lq-grow">{[b.customer ?? t('details.visitor'), b.service].filter(Boolean).join(' · ')}</span>
            {b.staff && <span className="lq-muted">{b.staff}</span>}
          </span>
        ))}
      </button>
    </section>
  );
}

/** One live line under the hero: what the Crew is doing right now. */
export function LiquidTicker({ item, text }: { item?: TickerItem; text?: string }) {
  if (!item) return null;
  return (
    <div className="lq-ticker" aria-live="polite" data-testid="ticker">
      <span className="lq-mini" style={{ background: AGENT_COLOR[item.agent] }} aria-hidden>{AGENT_INITIAL[item.agent]}</span>
      <span className="lq-grow">{text}</span>
      {item.live && <span className="lq-typing" aria-hidden><i /><i /><i /></span>}
    </div>
  );
}

/**
 * The Crew as tiles: agents at work in their own colour with what they are doing,
 * resting ones in white, and ones not on the plan in grey with a way to unlock.
 */
export function CrewTiles({ crew, selected, onSelect, doing, locked, onUnlock, isLive }: {
  crew: CrewMember[]; selected: string; onSelect: (a: string) => void; doing: (agent: string) => string; locked: (agent: string) => string; onUnlock: (agent: string) => void; isLive?: (agent: string) => boolean;
}) {
  const { t } = useI18n();
  const toneOf = (a: CrewMember) => (!a.enabled ? 'off' : a.working || isLive?.(a.agent) ? 'work' : 'idle');
  const rank = { work: 0, idle: 1, off: 2 } as const;
  // Busy agents first, in their colour; resting ones in white; ones not on the plan last.
  const sorted = [...crew].sort((x, y) => rank[toneOf(x)] - rank[toneOf(y)]);
  // Swipe through the Crew in a cover flow; the card in the middle is the one whose settings show below.
  const pick = useRef(onSelect);
  pick.current = onSelect;
  const first = useRef(true);
  const onCenter = useCallback((i: number) => {
    if (first.current) { first.current = false; return; }
    const a = sorted[i];
    if (a) pick.current(a.agent);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted.map((a) => a.agent).join()]);
  return (
    <div className="lq-tiles-flow rv">
      <CoverFlow
        items={sorted}
        label={t('view.crew')}
        cardWidth={188}
        startIndex={Math.max(0, sorted.findIndex((a) => a.agent === selected))}
        onCenter={onCenter}
        render={(a) => {
        const tone = toneOf(a);
        return (
          <div
            key={a.agent}
            role="button"
            tabIndex={0}
            className={`lq-tile ${tone} ${selected === a.agent ? 'sel' : ''}`}
            style={tone === 'work' ? { background: AGENT_COLOR[a.agent] } : undefined}
            data-agent={a.agent}
            aria-pressed={selected === a.agent}
            onClick={() => onSelect(a.agent)}
            onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect(a.agent))}
          >
            <div className="lq-tile-top"><b>{a.name}</b>{tone === 'work' && <span className="live-dot light" aria-label={t('crew.status.working')} />}</div>
            {a.enabled ? (
              <div className="lq-tile-sub">{doing(a.agent)}</div>
            ) : (
              <div className="lq-tile-sub">
                <span className="sr-only">{t('crew.off')}</span>
                <button type="button" className="lq-unlock" onClick={(e) => { e.stopPropagation(); onUnlock(a.agent); }}>{locked(a.agent)}</button>
              </div>
            )}
          </div>
        );
        }}
      />
    </div>
  );
}

/** "Message Aria" from the Crew view: opens the chat with that agent. */
export function MessageAgent({ agent, name }: { agent: string; name: string }) {
  const { t } = useI18n();
  return (
    <Link className="lq-message" href={`/chat?agent=${agent}`} data-testid="message-agent">
      <span className="lq-mini" style={{ background: AGENT_COLOR[agent] }} aria-hidden>{AGENT_INITIAL[agent]}</span>
      {t('crew.message', { name })}
    </Link>
  );
}

export type { Sentence };
