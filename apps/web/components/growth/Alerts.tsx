'use client';

import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { usePush } from '@/lib/push';
import { useLoad } from '@/lib/useLoad';
import './growth.css';

interface Settings { publicKey: string; devices: number; prefs: Record<'bookings' | 'payments' | 'needsYou' | 'morning', boolean>; quiet: { start: number; end: number } }

export function Bell({ size = 'lg' }: { size?: 'lg' | 'sm' }) {
  return (
    <span className="g-bell" aria-hidden>
      <span className="wave" />
      <span className="wave" />
      <span className="tile">
        <svg width={size === 'lg' ? 44 : 24} height={size === 'lg' ? 44 : 24} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" />
        </svg>
      </span>
    </span>
  );
}

const hourLabel = (h: number, lang: string) => new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { hour: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 1, h)));

/** "Turn on alerts" on Today: shown once, until alerts are on or the owner says not now. */
export function AlertsPrompt({ onOpen }: { onOpen: () => void }) {
  const { t } = useI18n();
  const { state, turnOn } = usePush();
  const [hidden, setHidden] = useState(true);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    try {
      setHidden(localStorage.getItem('orbit.alerts.prompt') === 'no');
    } catch {
      setHidden(false);
    }
  }, []);
  if (hidden || state === 'on' || state === 'unsupported' || state === 'denied') return null;
  const dismiss = () => {
    try { localStorage.setItem('orbit.alerts.prompt', 'no'); } catch { /* private mode */ }
    setHidden(true);
  };
  return (
    <div className="g-alerts-prompt g-rise" data-testid="alerts-prompt">
      <Bell size="sm" />
      <div className="grow" style={{ minWidth: 0 }}>
        <b>{t('alerts.prompt.title')}</b>
        <div className="small muted">{state === 'ios_install' ? t('alerts.ios_hint') : t('alerts.prompt.sub')}</div>
      </div>
      {state === 'ios_install' ? (
        <button className="btn small" onClick={onOpen}>{t('alerts.how')}</button>
      ) : (
        <button className="btn small primary" disabled={busy} onClick={async () => { setBusy(true); try { await turnOn(); } finally { setBusy(false); } }}>{t('alerts.turn_on_short')}</button>
      )}
      <button className="icon-btn" aria-label={t('alerts.not_now')} onClick={dismiss}>×</button>
    </div>
  );
}

/** Phone alerts: turn on for this phone, choose what to hear about, quiet hours, a test, and home-screen install. */
export function AlertsView() {
  const { t, lang } = useI18n();
  const { state, turnOn, turnOff, canInstall, install, standalone } = usePush();
  const { data, reload, setData } = useLoad<Settings>('/push/settings');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async (body: Partial<Pick<Settings, 'prefs' | 'quiet'>>) => {
    // Show the change at once; the saved settings come back from the server.
    setData((d) => (d ? { ...d, ...body } : d));
    try {
      setData(await api<Settings>('/push/settings', { method: 'PATCH', body }));
    } catch (e) {
      setError((e as ApiError).message);
    }
  };
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setMsg(null);
    try {
      await fn();
      await reload();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="stack" data-testid="alerts-view">
      <div className="g-hero card g-rise">
        <Bell />
        <h2>{t('alerts.title')}</h2>
        <p>{t('alerts.sub')}</p>
        {state === 'on' ? (
          <div className="g-chip-row">
            <span className="chip" data-testid="alerts-on">✓ {t('alerts.on_here')}</span>
            <button className="btn small" disabled={busy} onClick={() => act(async () => setMsg(t('alerts.test_sent', { count: (await api<{ sent: number }>('/push/test', { method: 'POST' })).sent })))}>{t('alerts.test')}</button>
            <button className="btn small ghost" disabled={busy} onClick={() => act(turnOff)}>{t('alerts.turn_off')}</button>
          </div>
        ) : state === 'ios_install' ? (
          <p className="small">{t('alerts.ios_steps')}</p>
        ) : state === 'denied' ? (
          <p className="small">{t('alerts.denied')}</p>
        ) : state === 'unsupported' ? (
          <p className="small">{t('alerts.unsupported')}</p>
        ) : (
          <button className="btn primary g-big block" disabled={busy} onClick={() => act(turnOn)} data-testid="alerts-turn-on">{t('alerts.turn_on')}</button>
        )}
        {msg && <p className="small" role="status">{msg}</p>}
        {error && <p className="error small">{error}</p>}
      </div>

      {data && (
        <div className="card stack g-rise" style={{ animationDelay: '.08s' }}>
          <b>{t('alerts.what')}</b>
          <div>
            {(['bookings', 'payments', 'needsYou', 'morning'] as const).map((k) => (
              <label key={k} className="g-toggle">
                <span>{t(`alerts.kind.${k}`)}</span>
                <input type="checkbox" checked={data.prefs[k]} onChange={(e) => save({ prefs: { ...data.prefs, [k]: e.target.checked } })} data-testid={`alerts-${k}`} />
              </label>
            ))}
          </div>
          <div className="row between" style={{ flexWrap: 'wrap', gap: 10 }}>
            <b>{t('alerts.quiet')}</b>
            <div className="row" style={{ gap: 6 }}>
              <select className="input" style={{ width: 'auto', minHeight: 44 }} aria-label={t('alerts.quiet_from')} value={data.quiet.start} onChange={(e) => save({ quiet: { ...data.quiet, start: Number(e.target.value) } })}>
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h, lang)}</option>)}
              </select>
              <span className="small muted">–</span>
              <select className="input" style={{ width: 'auto', minHeight: 44 }} aria-label={t('alerts.quiet_to')} value={data.quiet.end} onChange={(e) => save({ quiet: { ...data.quiet, end: Number(e.target.value) } })}>
                {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h, lang)}</option>)}
              </select>
            </div>
          </div>
          <p className="small muted" style={{ margin: 0 }}>{t('alerts.devices', { count: data.devices })}</p>
        </div>
      )}

      {!standalone && (
        <div className="card row g-rise" style={{ gap: 14, animationDelay: '.16s' }}>
          <span className="agent-dot a-orbit" aria-hidden>O</span>
          <div className="grow"><b>{t('alerts.install.title')}</b><div className="small muted">{canInstall ? t('alerts.install.sub') : t('alerts.install.manual')}</div></div>
          {canInstall && <button className="btn small primary" onClick={() => install()}>{t('alerts.install.add')}</button>}
        </div>
      )}
    </section>
  );
}
