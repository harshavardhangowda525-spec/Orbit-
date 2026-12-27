'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useBridgeNav } from '@/lib/bridge-nav';
import { useI18n } from '@/lib/i18n';
import { timeAgo } from '@/lib/time';
import { FeatureLockSheet } from '@/components/experience/FeatureLockSheet';
import { SafetyPanel } from '@/components/trust/SafetyPanel';
import { BarHead, TopHead } from '@/components/ui/Head';
import { Agent, Btn, Card, Chip, Field, List, Note, Page, Row, Sec, Tile, Toggle, Two } from '@/components/ui/Ui';

const PREVIEWS = ['vox', 'spark', 'nudge', 'ledger', 'muse'];
const planOf = (agent: string) => (['vox', 'spark'].includes(agent) ? 'Pro' : 'Plus');
/** "Front desk — answers and books" is stored as one line; pages show its two halves. */
const roleParts = (s: string) => s.split(/\s+—\s+|,\s+/) as [string, string?];

/** Crew: who is on shift and what each is doing, who comes with a bigger plan, and Safety. */
export function CrewView({ owner }: { owner?: string | null }) {
  const { t, ts } = useI18n();
  const { data, go, phone } = useBridgeNav();
  const [preview, setPreview] = useState<string | null>(null);
  const [plan, setPlan] = useState<string[] | null>(null);
  useEffect(() => {
    api<any>('/billing').then((b) => setPlan(b.plan.features.agents)).catch(() => undefined);
  }, []);
  if (!data) return null;
  const crew = data.crew.filter((c) => c.agent !== 'orbit');
  const on = crew.filter((c) => c.enabled);
  const resting = crew.filter((c) => !c.enabled && plan?.includes(c.agent));
  const off = crew.filter((c) => !c.enabled && !plan?.includes(c.agent));
  const hours = Math.round((data.earnings.minutesSaved / 60) * 10) / 10;
  const today = new Date().toISOString().slice(0, 10);
  const doing = (agent: string) => {
    const live = data.ticker.find((x) => x.agent === agent && x.live) ?? data.ticker.find((x) => x.agent === agent);
    if (live) return ts(live.sentence);
    const last = data.feed.find((g) => g.agent === agent);
    if (last && last.at.slice(0, 10) === today) return ts(last.sentence);
    return t(`agent.${agent}.role`).replace(/\s+—\s+/, ', ');
  };
  const lists = (
    <>
      <Sec title={t('crew.on_shift')}>
        <List>{on.map((c) => <Row key={c.agent} lead={<Agent agent={c.agent} size={44} />} t={c.name} sub={doing(c.agent)} onClick={() => go({ view: 'crew', agent: c.agent })} data-agent={c.agent} />)}</List>
      </Sec>
      <Sec title={t('dex.crew.title')}>
        <List><Row lead={<Agent agent="dex" size={44} />} t="Dex" sub={t('agent.dex.job')} href="/dex" data-testid="crew-dex" /></List>
      </Sec>
      {resting.length > 0 && (
        <Sec title={t('crew.resting')}>
          <List>{resting.map((c) => <Row key={c.agent} dim lead={<Agent agent={c.agent} size={44} />} t={c.name} sub={t(`agent.${c.agent}.job`)} onClick={() => go({ view: 'crew', agent: c.agent })} data-agent={c.agent} />)}</List>
        </Sec>
      )}
      {off.length > 0 && (
        <Sec title={t('crew.off')}>
          <List>{off.map((c) => <Row key={c.agent} dim lead={<Agent agent={c.agent} size={44} />} t={c.name} sub={t(`agent.${c.agent}.job`)} end={<Chip>{planOf(c.agent)}</Chip>} onClick={() => (PREVIEWS.includes(c.agent) ? setPreview(c.agent) : go({ view: 'plan' }))} data-agent={c.agent} />)}</List>
        </Sec>
      )}
    </>
  );
  return (
    <Page>
      <TopHead title={t('view.crew')} owner={owner} line={hours >= 0.5 ? t('crew.saved_hours', { count: hours }) : undefined} />
      {phone ? (
        <>
          {lists}
          <List><Row lead={<Tile n="shield" />} t={t('safety.title')} sub={t('safety.row_sub')} onClick={() => go({ view: 'crew', section: 'safety' })} data-testid="open-safety" /></List>
        </>
      ) : (
        <div className="u-cols" style={{ ['--u-right' as string]: '400px' }}><div className="u-col">{lists}</div><SafetyPanel /></div>
      )}
      {preview && <FeatureLockSheet feature={preview} onClose={() => setPreview(null)} onUpgrade={() => go({ view: 'plan' })} />}
    </Page>
  );
}

interface CrewRow { agent: string; name: string; personality: string; enabled: boolean; permissions: Record<string, boolean> }
const PERMS: Record<string, string[]> = { nudge: ['reviewRequests', 'renewals', 'followUps'], ledger: ['invoiceReminders'] };
/** The rule each switch controls ("Change this rule" from a Why? sheet lands on it). */
const PERM_RULE: Record<string, string> = { reviewRequests: 'nudge.review_request', renewals: 'nudge.renewal', followUps: 'nudge.follow_up', invoiceReminders: 'ledger.invoice_reminder' };

/** One Crew member: talk to it, switch it on or off, how it sounds, what it may do alone, and what it did. */
export function CrewMemberPage({ agent, highlight }: { agent: string; highlight?: string | null }) {
  const { t, ts } = useI18n();
  const { data, go, back, reload } = useBridgeNav();
  const [s, setS] = useState<{ canName?: boolean; reviewUrl: string | null; crew: CrewRow[] } | null>(null);
  const [planAgents, setPlanAgents] = useState<string[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [naming, setNaming] = useState(false);
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    api<any>('/crew/settings').then(setS).catch((e) => setErr((e as ApiError).message));
    api<any>('/billing').then((b) => setPlanAgents(b.plan.features.agents)).catch(() => undefined);
  }, []);
  // "Change this rule" (from Why?) lands here: scroll to the exact switch and make it glow.
  const ready = !!s;
  useEffect(() => {
    if (!highlight || !ready) return;
    const el = document.querySelector(`[data-rule="${CSS.escape(highlight)}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.classList.add('highlight-flash');
  }, [highlight, ready]);
  const send = useCallback(async (work: () => Promise<unknown>) => {
    setErr(null);
    setSaved(false);
    try {
      await work();
      setSaved(true);
    } catch (e) {
      setErr((e as ApiError).message);
    }
  }, []);
  const patch = (body: object) => send(async () => {
    const r = await api<CrewRow>(`/crew/${agent}`, { method: 'PATCH', body });
    setS((x) => (x ? { ...x, crew: x.crew.map((c) => (c.agent === agent ? r : c)) } : x));
    reload();
  });
  const row = s?.crew.find((c) => c.agent === agent);
  const name = row?.name ?? data?.crew.find((c) => c.agent === agent)?.name ?? '';
  const onPlan = !planAgents || planAgents.includes(agent);
  const [role] = roleParts(t(`agent.${agent}.role`));
  const did = (data?.feed ?? []).filter((g) => g.agent === agent).slice(0, 8);
  return (
    <Page className="u-narrow" data-testid={`crew-settings-${agent}`}>
      <BarHead title={name} onBack={back} />
      <div className="cr-top"><Agent agent={agent} size={76} /><b>{role}</b><span>{t(`agent.${agent}.job`)}</span></div>
      {onPlan ? (
        <Two>
          <Btn ic="chat" href={`/chat?agent=${agent}`} data-testid="message-agent">{t('crew.message_short')}</Btn>
          <Btn kind="white" ic="phone" href={`/chat?agent=${agent}&call=1`}>{t('crew.call')}</Btn>
        </Two>
      ) : (
        <Two>
          {PREVIEWS.includes(agent) && <Btn kind="white" onClick={() => setPreview(true)} data-testid="crew-preview-btn">{t('exp.see_preview')}</Btn>}
          <Btn onClick={() => go({ view: 'plan' })}>{t('crew.unlock_on', { plan: planOf(agent) })}</Btn>
        </Two>
      )}
      {agent === 'muse' && row?.enabled && <Btn kind="white" href="/muse" data-testid="see-posts">{t('muse.see_posts')}</Btn>}
      {row && (
        <List>
          {agent !== 'orbit' && <Row t={row.enabled ? t('crew.on_label', { name }) : t('crew.off_label', { name })} end={<Toggle on={row.enabled} label={t('crew.on_label', { name })} disabled={!onPlan && !row.enabled} onChange={(on) => patch({ enabled: on })} />} />}
          <Row plain as="label" t={t('crew.tone')} end={<select value={row.personality} onChange={(e) => patch({ personality: e.target.value })}>{['friendly', 'formal', 'energetic'].map((p) => <option key={p} value={p}>{t(`crew.tone.${p}`)}</option>)}</select>} />
          {s?.canName === false
            ? <Row plain t={t('crew.name')} end={<Chip>Pro</Chip>} label={t('crew.name_locked')} onClick={() => go({ view: 'plan' })} />
            : <Row plain t={t('crew.name')} end={<span className="u-val mut">{row.name}</span>} onClick={() => setNaming(!naming)} expanded={naming} />}
        </List>
      )}
      {naming && row && (
        <Card><Field label={t('crew.name')}><input className="u-input" autoFocus defaultValue={row.name} maxLength={40} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== row.name) void patch({ displayName: v }); setNaming(false); }} /></Field></Card>
      )}
      {row && PERMS[agent] && (
        <Sec title={t('crew.alone')}>
          <List>{PERMS[agent].map((k) => <Row key={k} plain t={t(`crew.perm.${k}`)} data-rule={PERM_RULE[k]} end={<Toggle on={row.permissions?.[k] !== false} label={t(`crew.perm.${k}`)} disabled={!row.enabled} onChange={(on) => patch({ permissions: { [k]: on } })} />} />)}</List>
        </Sec>
      )}
      {row && agent === 'nudge' && (
        <Card>
          <Field label={t('crew.review_link')} hint={t('crew.review_link_hint')}>
            <input className="u-input" type="url" placeholder="https://g.page/r/…/review" defaultValue={s?.reviewUrl ?? ''} onBlur={(e) => { const url = e.target.value.trim(); if (url !== (s?.reviewUrl ?? '')) void send(async () => { await api('/crew/settings/review-link', { method: 'PATCH', body: { url } }); setS((x) => (x ? { ...x, reviewUrl: url } : x)); }); }} />
          </Field>
        </Card>
      )}
      {err && <p className="u-err">{err}</p>}
      {saved && !err && <p className="u-okmsg" role="status">{t('crew.saved')}</p>}
      <Sec title={t('crew.lately')}>
        {did.length ? <List>{did.map((g) => <Row key={g.id} plain t={ts(g.sentence)} end={<Note>{timeAgo(g.at, t)}</Note>} />)}</List> : <Card><p>{t('crew.nothing_yet')}</p></Card>}
      </Sec>
      {preview && <FeatureLockSheet feature={agent} onClose={() => setPreview(false)} onUpgrade={() => go({ view: 'plan' })} />}
    </Page>
  );
}
