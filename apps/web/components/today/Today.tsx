'use client';

import './today.css';
import { useEffect, useState } from 'react';
import type { AvatarStyle } from '@orbit/shared';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useCountUp, useCycle } from '@/lib/motion';
import { useBridgeNav } from '@/lib/bridge-nav';
import type { BridgeData } from '@/lib/bridge-types';
import type { CrewMember } from '@/components/bridge/Hero';
import { CrewFeed } from '@/components/bridge/Feed';
import { NeedsYou } from '@/components/bridge/NeedsYou';
import { AgentGlyph, PlanBadge } from '@/components/experience/PlanBadge';
import { MilestoneRings, ProHero, WinsToday } from '@/components/experience/ProToday';
import { DowngradeSummary, WhatsNewCard } from '@/components/experience/UpgradeFlow';
import { MorningStoryCard, SuccessManagerCard } from '@/components/experience/DailyDelight';
import { AlertsPrompt } from '@/components/growth/Alerts';
import { Odometer } from '@/components/motion/Kit';
import { Agent, agentColor, Btn, Card, Chev, Glass, List, Page, Row, Sec, Stack } from '@/components/ui/Ui';
import { MoreLink, TopHead } from '@/components/ui/Head';

/**
 * Today: how the day is going, what needs the owner, this month's money, and what
 * the Crew did. Each number appears once and opens the page it comes from.
 */
export function Today({ data, intro, running, dayName, dateLine, greeting, openEntity, onOpen, onStory, onReport }: {
  data: BridgeData; intro: boolean; running: boolean; dayName: string; dateLine: string; greeting: string;
  openEntity: (it: { entityType: string | null; entityId: string | null }) => void; onOpen: (href: string) => void; onStory: () => void; onReport: () => void;
}) {
  const { t, ts, money } = useI18n();
  const { go, phone, reload } = useBridgeNav();
  const n = data.pulse.numbers;
  const exp = data.experience;
  const perks = exp?.plan.experience.perks ?? [];
  const owner = data.owner.firstName;
  const share = async () => {
    const url = `${window.location.origin}/${data.business.slug}`;
    try {
      if (navigator.share) await navigator.share({ title: data.business.name, url });
      else await navigator.clipboard.writeText(url);
    } catch { /* they closed the share sheet */ }
  };
  const openStats = { money: () => go({ view: 'money' }), bookings: () => go({ view: 'details', section: 'bookings' }) };

  const proHero = exp?.proToday && (
    <ProHero data={exp.proToday} greeting={owner ? `${greeting}, ${owner}` : greeting} owner={owner} planLabel={exp.plan.whiteLabel ? exp.plan.name : exp.plan.experience.label} compact={!phone} />
  );
  const hero = (
    <Stack tight>
      <Hero crew={data.crew} score={data.pulse.score} sentence={ts(data.pulse.sentence)} animate={intro} running={running} ticker={data.isNew ? [] : data.ticker}
        avatarStyle={exp?.appearance.effectiveAvatar ?? 'initials'} trails={perks.includes('heroTrails')} branches={perks.includes('constellation') ? exp?.locations ?? [] : []}
        onAgent={(agent) => go({ view: 'crew', agent })} onShare={share} />
      <div className={`u-card td-stats tiles ${phone ? 'phone' : ''}`} data-testid="tiles">
        <button type="button" onClick={openStats.money}><b><Odometer value={n.moneyToday} from0={intro} format={(v) => money(Math.round(v), data.business.currency)} /></b><span>{t('tiles.money_today')}</span></button>
        <button type="button" onClick={openStats.bookings}><b><Odometer value={n.bookingsToday} from0={intro} /></b><span>{t('tiles.bookings_today')}</span></button>
        <button type="button" className={data.needsYou.length ? 'attn' : ''} data-testid="tile-need-you" onClick={() => document.querySelector('[data-testid="needs-you"]')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}><b><Odometer value={data.needsYou.length} /></b><span>{t('tiles.need_you')}</span></button>
      </div>
    </Stack>
  );
  const planNews = (
    <>
      {exp?.planChange && !exp.planChange.seenAt && exp.planChange.direction === 'down' && <DowngradeSummary planChange={exp.planChange} onDone={reload} onViewPlans={() => go({ view: 'plan' })} />}
      {exp?.planChange && exp.planChange.direction === 'up' && exp.planChange.seenAt && (
        <WhatsNewCard planChange={exp.planChange} onReload={reload} onAction={(a) => (a === 'details' ? go({ view: 'look' }) : a === 'crew' ? go({ view: 'crew' }) : a === 'story' ? onStory() : a === 'report' ? onReport() : undefined)} />
      )}
    </>
  );
  const needs = <NeedsYou cards={data.needsYou} onDecided={reload} onOpen={onOpen} dayName={dayName} wide={!phone} />;
  const next = <UpNext items={data.upNext ?? []} timezone={data.business.timezone} onOpen={openStats.bookings} />;
  const fresh = data.earnings.total === 0 && (data.feed?.length ?? 0) < 6;
  const start = fresh && (
    <Sec title={t('getgoing.title')} data-testid="get-going">
      <List>
        <Row t={t('getgoing.share')} sub={t('getgoing.share_sub')} onClick={share} />
        <Row t={t('getgoing.whatsapp')} sub={t('getgoing.whatsapp_sub')} onClick={() => go({ view: 'powers' })} />
        <Row t={t('getgoing.team')} sub={t('getgoing.team_sub')} onClick={() => go({ view: 'team' })} />
      </List>
    </Sec>
  );
  const brief = data.dayPart !== 'afternoon' && data.briefing.length > 0 && data.mode === 'morning' && (
    <Sec title={t('brief.title_morning')} data-testid="briefing">
      <List>{data.briefing.map((s, i) => <Row key={i} plain t={ts(s)} />)}</List>
    </Sec>
  );
  const month = <Month data={data} intro={intro} onOpen={openStats.money} />;
  const did = <CrewFeed groups={data.feed} onOpen={openEntity} />;
  const extras = (
    <>
      {exp?.morningStory && <MorningStoryCard onOpen={onStory} />}
      {exp?.proToday ? (
        <>
          <WinsToday data={exp.proToday} timezone={data.business.timezone} />
          <MilestoneRings progress={exp.milestones.progress ?? []} currency={data.business.currency} />
        </>
      ) : null}
      {perks.includes('magazineReport') && (
        <div className="u-list" data-testid="business-report-card"><Row t={t('exp.report.cta')} sub={t('exp.report.sub')} onClick={onReport} data-testid="open-business-report" /></div>
      )}
      {exp?.successManager && <SuccessManagerCard manager={exp.successManager} />}
    </>
  );
  const festival = exp?.appearance.activeFestival && <div className="festival-pill" data-testid="festival-banner">{t('exp.festival.banner', { festival: t(`exp.festival.${exp.appearance.activeFestival}`) })}</div>;
  const alerts = <AlertsPrompt onOpen={() => go({ view: 'alerts' })} />;
  const top = (
    <TopHead owner={owner} title={greeting || ' '} testId="greeting"
      line={<><span>{dateLine}</span>{!phone && <PlanBadge experience={exp?.plan.experience} whiteLabel={!!exp?.plan.whiteLabel} />}</>} />
  );

  if (phone) {
    return (
      <Page>
        {proHero || top}
        {festival}{hero}{planNews}{needs}{next}{start}{brief}{alerts}{month}{did}{extras}
      </Page>
    );
  }
  return (
    <Page>
      {top}
      <div className="u-cols" style={{ ['--u-right' as string]: '360px' }}>
        <div className="u-col">{proHero}{planNews}{needs}{next}{start}{brief}{did}{extras}</div>
        <div className="u-col">{festival}{hero}{month}{alerts}</div>
      </div>
    </Page>
  );
}

/** The Pulse in a ring, the Crew around it (tap one to open it), one sentence about the day, and what is happening right now. */
function Hero({ crew, score, sentence, animate, running, ticker, avatarStyle, trails, branches, onAgent, onShare }: {
  crew: CrewMember[]; score: number; sentence: string; animate: boolean; running: boolean; ticker: BridgeData['ticker']; avatarStyle: AvatarStyle; trails: boolean; branches: { id: string; name: string }[];
  onAgent: (a: string) => void; onShare: () => void;
}) {
  const { t, ts } = useI18n();
  const shown = useCountUp(score, animate);
  const [drawn, setDrawn] = useState(!animate);
  useEffect(() => {
    const id = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const i = useCycle(ticker.length, 2600, running);
  const tick = ticker[i];
  const C = 2 * Math.PI * 50;
  const members = crew.filter((c) => c.agent !== 'orbit');
  // Each sentence of the summary sits on its own line.
  const lines = sentence.split(/(?<=[.!?।])\s+/);
  return (
    <Glass className="td-hero" data-testid="pulse">
      <div className="td-hero-top"><span>{t('hero.working')}</span><span className="td-live"><i />{t('hero.live')}</span></div>
      <div className={`td-orbit ${branches.length ? 'branches' : ''}`} role="group" aria-label={t('hero.orbit_label')} data-testid="orbit-system" data-trails={trails ? 'true' : 'false'}>
        <svg width="232" height="212" viewBox="0 0 232 212" aria-hidden>
          <circle className="path" cx="116" cy="106" r="92" />
          <circle className="core" cx="116" cy="106" r="50" />
          <circle className="track" cx="116" cy="106" r="50" />
          <circle className="arc" cx="116" cy="106" r="50" transform="rotate(-90 116 106)" strokeDasharray={C} strokeDashoffset={drawn ? C * (1 - Math.max(0, Math.min(100, score)) / 100) : C} />
        </svg>
        <div className="td-score" aria-label={t('pulse.score_label', { score })}><b data-testid="pulse-score">{Math.round(shown)}</b><span>{t('hero.pulse')}</span></div>
        {branches.length > 0 && (
          <div data-testid="constellation-ring">
            {branches.map((b, j) => {
              const a = (j / branches.length) * Math.PI * 2 + Math.PI / 4;
              return <span key={b.id} className="td-branch" data-testid="branch-dot" title={b.name} style={{ left: 116 + 112 * Math.sin(a), top: 106 - 104 * Math.cos(a) }}>{b.name}</span>;
            })}
          </div>
        )}
        {members.map((m, j) => {
          const a = (j / members.length) * Math.PI * 2;
          return (
            <button key={m.agent} type="button" className={`td-sat ${m.enabled ? '' : 'off'} ${m.working ? 'working' : ''}`} style={{ left: 116 + 92 * Math.sin(a) - 22, top: 106 - 92 * Math.cos(a) - 22 }} onClick={() => onAgent(m.agent)}
              aria-label={t('hero.agent_label', { agent: m.name, status: `@crew.status.${m.working ? 'working' : m.enabled === false ? 'off' : 'idle'}` })}>
              <span style={{ background: agentColor(m.agent) }}><AgentGlyph agent={m.agent} style={avatarStyle} /></span>
            </button>
          );
        })}
      </div>
      <p className="td-sentence" data-testid="pulse-sentence">{lines.map((l, j) => <span key={j}>{l}{j < lines.length - 1 && ' '}</span>)}</p>
      {tick ? (
        <button type="button" className="td-ticker" onClick={() => onAgent(tick.agent)} data-testid="ticker">
          <Agent agent={tick.agent} size={26} /><span aria-live="polite">{ts(tick.sentence)}</span><Chev />
        </button>
      ) : (
        <div className="td-ticker"><span className="wrap">{t('hero.ready')}</span><Btn small kind="soft" onClick={onShare}>{t('hero.share')}</Btn></div>
      )}
    </Glass>
  );
}

/** The next bookings today: time, who and what, and with whom. */
function UpNext({ items, timezone, onOpen }: { items: NonNullable<BridgeData['upNext']>; timezone: string; onOpen: () => void }) {
  const { t, lang } = useI18n();
  if (!items.length) return null;
  const f = new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: timezone });
  return (
    <Sec title={t('today.up_next')} end={<MoreLink onClick={onOpen}>{t('today.all_bookings')}</MoreLink>} data-testid="up-next">
      <List>{items.map((b) => <Row key={b.id} lead={<b className="td-time">{f.format(new Date(b.startAt))}</b>} t={b.customer ?? t('details.visitor')} sub={[b.service, b.staff].filter(Boolean).join(', ')} />)}</List>
    </Sec>
  );
}

/** This month in one card: money in, out and left, then what the Crew brought in. People without money access see only the last line. */
function Month({ data, intro, onOpen }: { data: BridgeData; intro: boolean; onOpen: () => void }) {
  const { t, money } = useI18n();
  const cur = data.business.currency;
  const [s, setS] = useState<{ currency: string; revenue: { total: number }; expenses: { total: number }; profit: number } | null>(null);
  useEffect(() => {
    api('/khata/summary').then(setS).catch(() => setS(null));
  }, [data]);
  const hours = Math.round((data.earnings.minutesSaved / 60) * 10) / 10;
  return (
    <Sec title={t('today.month')} end={<MoreLink onClick={onOpen}>{t('today.open_money')}</MoreLink>}>
      <Card data-testid="khata-card">
        {s && (
          <div className="td-month">
            <div><span>{t('khata.in')}</span><b>{money(s.revenue.total, s.currency)}</b></div>
            <div><span>{t('khata.out')}</span><b>{money(s.expenses.total, s.currency)}</b></div>
            <div><span>{t('khata.profit')}</span><b className={s.profit < 0 ? 'neg' : 'pos'}>{money(s.profit, s.currency)}</b></div>
          </div>
        )}
        <div className={`td-earned ${s ? 'line' : ''}`} data-testid="earnings" title={data.earnings.byAgent.map((r) => `${r.name} ${money(r.value, cur)}`).join(', ')}>
          <span>{t('today.crew_earned')}{hours > 0 && <small>{t('today.crew_saved', { count: hours })}</small>}</span>
          <b><Odometer value={data.earnings.total} from0={intro} format={(v) => money(Math.round(v), cur)} /></b>
        </div>
      </Card>
    </Sec>
  );
}

