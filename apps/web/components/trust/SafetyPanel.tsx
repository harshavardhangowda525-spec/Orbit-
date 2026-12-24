'use client';

import { useCallback, useEffect, useState } from 'react';
import type { Sentence } from '@orbit/shared';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useBridgeNav } from '@/lib/bridge-nav';
import { BarHead } from '@/components/ui/Head';
import { Card, List, Note, Page, Pill, Row, Sec, Small, Toggle } from '@/components/ui/Ui';
import './trust.css';

interface Safety { holdSeconds: Record<string, number>; reviewBeforeSend: Record<string, boolean>; maxSeconds: number }
interface Change { id: string; entity: string; label: Sentence; createdAt: string; undoUntil: string; revertedAt: string | null }
interface Exception { id: string; rule: string; customer: string; createdAt: string }

const HOLD_TYPES = ['message', 'bulk_message', 'booking_change', 'calls'] as const;
const STEPS = [0, 10, 30, 60, 120, 180, 300];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** Channels the owner can review Aria's replies on. Website chat and chat links are one switch. */
const REVIEW: { key: string; channels: string[] }[] = [
  { key: 'whatsapp', channels: ['whatsapp'] },
  { key: 'website_chat', channels: ['website_chat', 'chat_link'] },
  { key: 'instagram', channels: ['instagram'] },
  { key: 'messenger', channels: ['messenger'] },
  { key: 'gmail', channels: ['gmail', 'outlook'] },
  { key: 'sms', channels: ['sms'] },
];

/**
 * Crew → Safety: how long Orbit waits before sending (so Undo is possible),
 * whether Aria's replies need the owner's OK first, the last 24 hours of
 * settings changes (each undoable), and customers the owner switched things off for.
 */
export function SafetyPanel({ highlight }: { highlight?: string | null }) {
  const { t, ts } = useI18n();
  const [s, setS] = useState<Safety | null>(null);
  const [changes, setChanges] = useState<Change[]>([]);
  const [exceptions, setExceptions] = useState<Exception[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    api<Safety>('/trust/safety').then(setS).catch(() => undefined);
    api<Change[]>('/trust/changes').then(setChanges).catch(() => undefined);
    api<Exception[]>('/trust/exceptions').then(setExceptions).catch(() => undefined);
  }, []);
  useEffect(load, [load]);

  const save = async (body: object) => {
    setErr(null);
    setMsg(null);
    try {
      setS(await api<Safety>('/trust/safety', { method: 'PATCH', body }));
      setMsg(t('safety.saved'));
      api<Change[]>('/trust/changes').then(setChanges).catch(() => undefined);
    } catch (e) {
      setErr((e as ApiError).message);
    }
  };
  const act = async (path: string, method: string) => {
    setErr(null);
    try {
      await api(path, { method });
      load();
    } catch (e) {
      setErr((e as ApiError).message);
    }
  };
  const label = (secs: number) => (secs === 0 ? t('safety.off') : secs < 60 ? t('safety.seconds', { count: secs }) : t('safety.minutes', { count: secs / 60 }));

  return (
    <div id="safety" className={`u-col ${highlight === 'safety.review_before_send' || highlight === 'safety' ? 'highlight-flash' : ''}`} data-testid="safety">
      {s && (
        <Sec title={t('safety.time_title')}>
          <List>
            {HOLD_TYPES.map((k) => (
              <Row key={k} plain as="label" t={t(`safety.hold.${k}`)} end={
                <select value={s.holdSeconds[k] ?? 0} onChange={(e) => save({ holdSeconds: { [k]: Number(e.target.value) } })} data-hold={k}>
                  {STEPS.filter((v) => v <= s.maxSeconds).map((v) => <option key={v} value={v}>{label(v)}</option>)}
                </select>} />
            ))}
          </List>
          <Small>{t('safety.sub')}</Small>
        </Sec>
      )}
      {s && (
        <Sec title={t('safety.review_title2')}>
          <List>
            {REVIEW.map((r) => (
              <Row key={r.key} plain t={cap(t(`channel.${r.key}`))} end={<Toggle on={r.channels.some((c) => s.reviewBeforeSend[c])} label={cap(t(`channel.${r.key}`))} onChange={(on) => save({ reviewBeforeSend: Object.fromEntries(r.channels.map((c) => [c, on])) })} data-review={r.key} />} />
            ))}
          </List>
          <Small>{t('safety.review_sub')}</Small>
        </Sec>
      )}
      <Sec title={t('safety.changes_title')} end={t('safety.last_day')}>
        {changes.length === 0 ? <Card><p>{t('safety.changes_empty')}</p></Card> : (
          <ul className="u-list" data-testid="changes">
            {changes.map((c) => (
              <li key={c.id}><Row plain t={ts(c.label)} sub={new Date(c.createdAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}
                end={c.revertedAt ? <Note>{t('safety.undone')}</Note> : new Date(c.undoUntil) > new Date() && <Pill onClick={() => act(`/trust/changes/${c.id}/undo`, 'POST')}>{t('safety.undo')}</Pill>} /></li>
            ))}
          </ul>
        )}
      </Sec>
      <Sec title={t('safety.exceptions_title')}>
        {exceptions.length === 0 ? <Card><p>{t('safety.exceptions_empty')}</p></Card> : (
          <List>{exceptions.map((x) => <Row key={x.id} plain t={x.customer} sub={t(`why.rule.${x.rule}`)} end={<Pill onClick={() => act(`/trust/exceptions/${x.id}`, 'DELETE')}>{t('safety.remove')}</Pill>} />)}</List>
        )}
      </Sec>
      {err && <p className="u-err">{err}</p>}
      {msg && !err && <p className="u-okmsg" role="status">{msg}</p>}
    </div>
  );
}

/** Safety on its own page (a laptop shows the same beside the Crew). */
export function SafetyPage({ highlight }: { highlight?: string | null }) {
  const { t } = useI18n();
  const { back } = useBridgeNav();
  return <Page className="u-narrow"><BarHead title={t('safety.title')} onBack={back} /><SafetyPanel highlight={highlight} /></Page>;
}
