'use client';

import { useState } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { ExperienceData, ExperiencePlanChange } from '@/lib/bridge-types';
import { AgentDot } from '@/components/bridge/Hero';

/** Skippable 2–3s upgrade celebration modal (shown once per upgrade). */
export function UpgradeCelebration({
  planChange,
  experience,
  ownerName,
  onDone,
}: {
  planChange: ExperiencePlanChange;
  experience: ExperienceData;
  ownerName: string | null;
  onDone: () => void;
}) {
  const { t, ts } = useI18n();
  const [busy, setBusy] = useState(false);
  const dismiss = async () => {
    if (busy) return;
    setBusy(true);
    await api(`/experience/plan-change/${planChange.id}/seen`, { body: {} }).catch(() => undefined);
    onDone();
  };
  const wl = experience.plan.whiteLabel;
  const titleKey = wl
    ? ownerName ? 'exp.upgrade.title_wl' : 'exp.upgrade.title_wl_noname'
    : ownerName ? 'exp.upgrade.title' : 'exp.upgrade.title_noname';
  const conf = Array.from({ length: 36 }, (_, i) => {
    const a = (i / 36) * Math.PI * 2;
    const r = 120 + ((i * 53) % 110);
    return { x: Math.round(Math.cos(a) * r), y: Math.round(Math.sin(a) * r - 60), rot: (i * 97) % 540, d: (i % 6) * 40, bg: ['#5B4CE0', '#A99BFF', '#1E9E5A', '#FFC857', '#E05BB8', '#0A64FF'][i % 6] };
  });
  return (
    <div className="up-sky" role="dialog" aria-modal="true" aria-label={t(titleKey, { plan: planChange.toPlanName, name: ownerName ?? '' })} data-testid="upgrade-celebration">
      <i className="up-au a1" aria-hidden />
      <i className="up-au a2" aria-hidden />
      <i className="up-au a3" aria-hidden />
      <span className="up-conf" aria-hidden>
        {conf.map((c, i) => <i key={i} style={{ background: c.bg, animationDelay: `${c.d}ms`, ['--x' as string]: `${c.x}px`, ['--y' as string]: `${c.y}px`, ['--r' as string]: `${c.rot}deg` }} />)}
      </span>
      <button type="button" className="up-skip" onClick={dismiss} data-testid="upgrade-skip">{t('exp.upgrade.skip')}</button>
      <div className="up-body">
        <div className="up-mark up-pop" aria-hidden>
          <svg width="74" height="74" viewBox="0 0 64 64"><defs><linearGradient id="upg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff" /><stop offset="1" stopColor="#A99BFF" /></linearGradient></defs><circle cx="32" cy="32" r="11" fill="url(#upg)" /><ellipse cx="32" cy="32" rx="27" ry="10" fill="none" stroke="url(#upg)" strokeWidth="3" transform="rotate(-24 32 32)" /><circle cx="55" cy="22" r="3.5" fill="#fff" /></svg>
        </div>
        <span className="up-in" style={{ animationDelay: '.3s' }}><span className="up-badge">{wl ? planChange.toPlanName : experience.plan.experience.label}</span></span>
        <h2 className="up-in" style={{ animationDelay: '.45s' }}>{t(titleKey, { plan: planChange.toPlanName, name: ownerName ?? '' })}</h2>
        <p className="up-sub up-in" style={{ animationDelay: '.6s' }}>{t('exp.upgrade.sub')}</p>
        {planChange.newAgents.length > 0 && (
          <>
            <div className="up-label up-in" style={{ animationDelay: '.7s' }}>{t('exp.upgrade.launching')}</div>
            <div className="up-crew" style={{ gridTemplateColumns: `repeat(${Math.min(4, planChange.newAgents.length)}, minmax(0, 1fr))` }}>
              {planChange.newAgents.map((a, i) => (
                <div key={a} className="up-mate" style={{ animationDelay: `${0.9 + i * 0.35}s` }}>
                  <span className="up-mate-dot"><AgentDot agent={a} /></span>
                  <b>{t(`agent.${a}.name`)}</b>
                  <span>{t(`agent.${a}.role`)}</span>
                </div>
              ))}
            </div>
          </>
        )}
        <ul className="up-list up-in" style={{ animationDelay: `${1.1 + planChange.newAgents.length * 0.35}s` }}>
          {planChange.highlights.map((h, i) => <li key={i}>{ts(h)}</li>)}
        </ul>
        <button type="button" className="up-go" disabled={busy} onClick={dismiss} data-testid="upgrade-continue">
          {t('exp.upgrade.continue')}
        </button>
      </div>
    </div>
  );
}

/** Calm, zero-guilt downgrade summary (shown once). Data is never deleted. */
export function DowngradeSummary({
  planChange,
  onDone,
  onViewPlans,
}: {
  planChange: ExperiencePlanChange;
  onDone: () => void;
  onViewPlans: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const dismiss = async () => {
    if (busy) return;
    setBusy(true);
    await api(`/experience/plan-change/${planChange.id}/seen`, { body: {} }).catch(() => undefined);
    onDone();
  };
  return (
    <section className="card exp-card" role="region" aria-label={t('exp.downgrade.title', { plan: planChange.toPlanName })} data-testid="downgrade-summary">
      <b>{t('exp.downgrade.title', { plan: planChange.toPlanName })}</b>
      <p className="small muted">{t('exp.downgrade.safe')}</p>
      {planChange.pausedAgents.length > 0 && (
        <p className="small">{t('exp.downgrade.paused_agents', { plan: planChange.toPlanName, agents: planChange.pausedAgents.map((a) => t(`agent.${a}.name`)).join(', ') })}</p>
      )}
      {planChange.themeReset && (
        <p className="small muted">{t('exp.downgrade.theme_reset', { plan: planChange.toPlanName })}</p>
      )}
      <div className="row">
        <button type="button" className="btn primary small" disabled={busy} onClick={dismiss} data-testid="downgrade-dismiss">{t('exp.downgrade.got_it')}</button>
        <button type="button" className="btn small" onClick={async () => { await dismiss(); onViewPlans(); }}>{t('exp.downgrade.reupgrade')}</button>
      </div>
    </section>
  );
}

/** "What's new for you" 7-day checklist card on The Bridge after an upgrade. */
export function WhatsNewCard({
  planChange,
  onAction,
  onReload,
}: {
  planChange: ExperiencePlanChange;
  onAction: (action: 'details' | 'crew' | 'story' | 'report' | 'wins') => void;
  onReload: () => void;
}) {
  const { t, ts } = useI18n();
  const [justTicked, setJustTicked] = useState<string | null>(null);
  if (planChange.direction !== 'up' || !planChange.checklist.length) return null;
  const doneCount = planChange.checklist.filter((c) => c.done).length;
  const clickItem = async (item: ExperiencePlanChange['checklist'][number]) => {
    if (!item.done) {
      setJustTicked(item.key);
      await api(`/experience/plan-change/${planChange.id}/tick`, { body: { item: item.key } }).catch(() => undefined);
      onReload();
    }
    onAction(item.action);
  };
  return (
    <section className="card exp-card" data-testid="whats-new-card">
      <div className="row between">
        <b>{t('exp.whatsnew.title', { plan: planChange.toPlanName })}</b>
        <span className="small muted">
          {doneCount === planChange.checklist.length
            ? t('exp.whatsnew.all_done')
            : t('exp.whatsnew.progress', { done: doneCount, total: planChange.checklist.length })}
        </span>
      </div>
      <ul className="exp-check-list">
        {planChange.checklist.map((item) => (
          <li key={item.key}>
            <button
              type="button"
              className={`exp-check-btn ${item.done || justTicked === item.key ? 'done' : ''}`}
              onClick={() => clickItem(item)}
              data-testid={`whats-new-${item.key}`}
            >
              <span className="exp-check-box" aria-hidden>{item.done || justTicked === item.key ? '✓' : ''}</span>
              <span className="grow">{ts(item.label)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
