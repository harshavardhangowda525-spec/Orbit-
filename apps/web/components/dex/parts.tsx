'use client';

import './dex.css';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import type { DexStep } from '@orbit/shared';
import { useI18n } from '@/lib/i18n';
import { AppPage } from '@/components/ui/AppPage';
import { BarHead } from '@/components/ui/Head';
import { Btn, Card, Field, Ic, Page, Sheet, Toggle, type IconName } from '@/components/ui/Ui';
import { useDexTime, useShot, type DexJob } from './data';

/** The page behind every Dex screen except the conversation. */
export function DexPage({ title, back = '/dex', end, foot, children, testid }: { title: ReactNode; back?: string; end?: ReactNode; foot?: ReactNode; children: ReactNode; testid: string }) {
  const router = useRouter();
  return (
    <AppPage active="dex" noDock noAsk testId={testid} className={foot ? 'dx-foot' : ''}>
      <Page className="u-narrow">
        <BarHead title={title} back={back === 'home' ? undefined : back} onBack={back === 'home' ? () => (window.history.length > 1 ? router.back() : router.push('/bridge')) : undefined} end={end} />
        {children}
        {foot && <div className="u-foot flow">{foot}</div>}
      </Page>
    </AppPage>
  );
}
export const Wait = ({ error, retry }: { error: string | null; retry: () => void }) => {
  const { t } = useI18n();
  return error ? <Card><p role="alert" style={{ marginBottom: 14 }}>{error}</p><Btn onClick={retry}>{t('common.retry')}</Btn></Card> : <><div className="u-sk" style={{ height: 130 }} aria-busy="true" /><div className="u-sk" style={{ height: 240 }} /></>;
};

export const RoseTile = ({ n }: { n: IconName }) => <span className="u-tile dx-ic" aria-hidden><Ic n={n} size={20} /></span>;
export const GreyTile = ({ n }: { n: IconName }) => <span className="u-tile dx-grey" aria-hidden><Ic n={n} size={20} /></span>;

/** A switch that moves at once, and goes back if the server says no. */
export function Switch({ on, onChange, ...r }: { on: boolean; label: string; disabled?: boolean; onChange: (v: boolean) => Promise<unknown> } & Record<`data-${string}`, unknown>) {
  const [want, setWant] = useState<boolean | null>(null);
  return <Toggle {...r} on={want ?? on} onChange={async (v) => { setWant(v); await onChange(v); setWant(null); }} />;
}

/** Dex's own pointer, with its name on it. */
export const Cursor = () => (
  <span className="dx-cursor" aria-hidden>
    <svg width="26" height="26" viewBox="0 0 30 30"><path d="M4 3l20 9.200-8.600 2.900L11.800 24z" fill="#c2255c" stroke="#fff" strokeWidth="2" strokeLinejoin="round" /></svg>
    <span>Dex</span>
  </span>
);

/** What the laptop's screen looks like now, with Dex's pointer on it. */
export function Screen({ job, live }: { job: DexJob; live?: boolean }) {
  const { t } = useI18n();
  const src = useShot(job);
  const [ratio, setRatio] = useState(16 / 10);
  const p = job.pointer;
  return (
    <div className={`dx-screen ${live ? 'live' : ''}`} style={{ aspectRatio: String(ratio) }} data-testid="dex-screen">
      {src ? <img src={src} alt={t('dex.w.pic')} onLoad={(e) => { const i = e.currentTarget; if (i.naturalWidth) setRatio(Math.min(2.4, Math.max(1.2, i.naturalWidth / i.naturalHeight))); }} /> : <><i className="dx-wall" aria-hidden /><span className="dx-soon">{t('dex.w.no_pic')}</span></>}
      {src && p && <span className="dx-at" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}><Cursor /></span>}
    </div>
  );
}

export function Steps({ steps }: { steps: DexStep[] }) {
  const { t } = useI18n();
  return <ol className="dx-steps">{steps.map((s, i) => <li key={i} className={`s${s.s}`} aria-current={s.s === 1 ? 'step' : undefined}><i aria-hidden>{s.s === 2 && <Ic n="check" size={14} w={3} />}</i>{s.t || t('dex.c.your_yes')}</li>)}</ol>;
}

/** Which day and time a weekly job runs. */
export function WhenSheet({ start, timezone, save, remove, onClose, busy, error }: { start: { dow: number; time: string }; timezone: string; save: (v: { dow: number; time: string }) => void; remove?: () => void; onClose: () => void; busy: boolean; error?: string }) {
  const { t } = useI18n();
  const { weekday } = useDexTime(timezone);
  const [dow, setDow] = useState(start.dow);
  const [time, setTime] = useState(start.time);
  return (
    <Sheet title={t('dex.j.when')} onClose={onClose} testId="dex-when">
      <div className="u-two">
        <Field label={t('dex.j.day')}><select className="u-input" value={dow} onChange={(e) => setDow(Number(e.target.value))}>{[1, 2, 3, 4, 5, 6, 0].map((d) => <option key={d} value={d}>{weekday(d)}</option>)}</select></Field>
        <Field label={t('dex.j.time')}><input className="u-input" type="time" required value={time} onChange={(e) => setTime(e.target.value)} /></Field>
      </div>
      <p className="u-small">{t('dex.j.when_sub')}</p>
      {error && <p className="u-err" role="alert">{error}</p>}
      <Btn disabled={busy || !time} onClick={() => save({ dow, time })} data-testid="dex-when-save">{t('common.save')}</Btn>
      {remove && <Btn kind="bad" disabled={busy} onClick={remove}>{t('common.remove')}</Btn>}
    </Sheet>
  );
}
