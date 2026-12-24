'use client';

import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { usePush } from '@/lib/push';
import { useLoad } from '@/lib/useLoad';
import { useBridgeNav } from '@/lib/bridge-nav';
import { BarHead } from '@/components/ui/Head';
import { Btn, Field, List, Page, Row, Sec, Sheet, Small, Tile, Toggle, Two } from '@/components/ui/Ui';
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
  const { t } = useI18n();
  const { back } = useBridgeNav();
  return <Page className="u-narrow"><BarHead title={t('nav.alerts')} onBack={back} root /><AlertsBody /></Page>;
}

export function AlertsBody() {
  const { t, lang } = useI18n();
  const { state, turnOn, turnOff, canInstall, install, standalone } = usePush();
  const { data, reload, setData } = useLoad<Settings>('/push/settings');
  const [hours, setHours] = useState(false);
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

  const why = state === 'ios_install' ? t('alerts.ios_steps') : state === 'denied' ? t('alerts.denied') : state === 'unsupported' ? t('alerts.unsupported') : t('alerts.off_sub');
  const range = data && `${hourLabel(data.quiet.start, lang)} – ${hourLabel(data.quiet.end, lang)}`;
  const pickHour = (k: 'start' | 'end', label: string) => (
    <Field label={label}>
      <select className="u-input" value={data!.quiet[k]} onChange={(e) => save({ quiet: { ...data!.quiet, [k]: Number(e.target.value) } })}>
        {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{hourLabel(h, lang)}</option>)}
      </select>
    </Field>
  );
  return (
    <div className="u-col" data-testid="alerts-view">
      {state === 'on' ? (
        <List>
          <Row lead={<Tile n="bell" />} t={t('alerts.on_here')} sub={data ? t('alerts.devices', { count: data.devices }) : ' '} data-testid="alerts-on" />
          <Row plain t={t('alerts.test')} go={false} disabled={busy} onClick={() => act(async () => setMsg(t('alerts.test_sent', { count: (await api<{ sent: number }>('/push/test', { method: 'POST' })).sent })))} />
          <Row plain t={t('alerts.turn_off')} go={false} disabled={busy} onClick={() => act(turnOff)} />
        </List>
      ) : (
        <div className="al-off">
          <b>{t('alerts.off_here')}</b>
          <p>{why}</p>
          {!['ios_install', 'denied', 'unsupported'].includes(state) && <Btn small disabled={busy} onClick={() => act(turnOn)} data-testid="alerts-turn-on">{t('alerts.turn_on')}</Btn>}
        </div>
      )}
      {msg && <p className="u-okmsg" role="status">{msg}</p>}
      {error && <p className="u-err">{error}</p>}
      {data && (
        <>
          <Sec title={t('alerts.what')}>
            <List>{(['bookings', 'payments', 'needsYou', 'morning'] as const).map((k) => <Row key={k} plain t={t(`alerts.kind.${k}`)} end={<Toggle on={data.prefs[k]} label={t(`alerts.kind.${k}`)} onChange={(on) => save({ prefs: { ...data.prefs, [k]: on } })} data-testid={`alerts-${k}`} />} />)}</List>
          </Sec>
          <List><Row plain t={t('alerts.quiet')} end={<span className="u-val mut">{range}</span>} onClick={() => setHours(true)} data-testid="alerts-quiet" /></List>
        </>
      )}
      {!standalone && <List><Row lead={<Tile n="plus" />} t={t('alerts.install.title')} sub={canInstall ? t('alerts.install.sub') : t('alerts.install.manual')} go={canInstall} onClick={canInstall ? () => install() : undefined} /></List>}
      {hours && data && (
        <Sheet title={t('alerts.quiet')} onClose={() => setHours(false)}>
          <div className="u-stack"><Small>{t('alerts.quiet_sub')}</Small><Two>{pickHour('start', t('alerts.quiet_from'))}{pickHour('end', t('alerts.quiet_to'))}</Two><Btn onClick={() => setHours(false)}>{t('learn.done')}</Btn></div>
        </Sheet>
      )}
    </div>
  );
}
