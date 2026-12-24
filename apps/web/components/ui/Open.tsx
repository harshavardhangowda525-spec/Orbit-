'use client';

import '@/app/bridge/bridge.css';
import './open.css';
import type { ReactNode } from 'react';
import { SpaceBackdrop } from '@/components/SpaceBackdrop';
import { useI18n } from '@/lib/i18n';
import { useSky } from '@/lib/sky';
import { Ic, Round } from './Ui';

/**
 * A page without the app's navigation: before signing in, setup, and what
 * customers see. One column, with the main button pinned at the bottom of a
 * phone. Customers always get the light look, whatever the owner picked.
 */
export function OpenPage({ children, foot, customer, wide, className = '', testId, busy }: { children: ReactNode; foot?: ReactNode; customer?: boolean; wide?: boolean; className?: string; testId?: string; busy?: boolean }) {
  const own = useSky();
  return (
    <main className={`op space-theme ${customer ? 'sky-liquid' : own} ${foot ? 'has-foot' : ''} ${wide ? 'wide' : ''} ${className}`} data-testid={testId} aria-busy={busy}>
      <SpaceBackdrop variant="app" />
      <div className="u-page op-col">{children}</div>
      {foot && <div className="u-foot">{foot}</div>}
    </main>
  );
}

/** The page's title and one line under it. */
export function Title({ children, sub, center }: { children: ReactNode; sub?: ReactNode; center?: boolean }) {
  return <div className={`op-title ${center ? 'mid' : ''}`}><h1>{children}</h1>{sub && <p>{sub}</p>}</div>;
}

/** Back on the left, the language on the right. */
export function OpenTop({ back, onBack, brand }: { back?: string; onBack?: () => void; brand?: boolean }) {
  const { t } = useI18n();
  return (
    <header className="op-top">
      {brand ? <OrbitMark /> : back || onBack ? <Round n="back" label={t('common.back')} href={back} onClick={onBack} /> : <span />}
      <LanguageButton />
    </header>
  );
}

export function OrbitMark() {
  return (
    <span className="op-mark">
      <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden><circle cx="13" cy="13" r="11" fill="none" stroke="#0a64ff" strokeOpacity=".4" strokeWidth="1.6" /><circle cx="13" cy="13" r="5" fill="#0a64ff" /><circle cx="21.5" cy="6" r="2.6" fill="#c2500a" /></svg>
      Orbit
    </span>
  );
}

function LanguageButton() {
  const { t, lang, setLang, languages } = useI18n();
  return (
    <label className="op-lang">
      <span aria-hidden>{languages.find((l) => l.code === lang)?.nativeName}</span>
      <select aria-label={t('common.language')} value={lang} onChange={(e) => setLang(e.target.value)}>
        {languages.map((l) => <option key={l.code} value={l.code}>{l.nativeName}</option>)}
      </select>
    </label>
  );
}

/** The big green tick when something is finished. */
export const Done = () => <span className="op-done" aria-hidden><Ic n="check" size={40} w={2.4} /></span>;

/** A round tick for a row you agree to or pick. `radio` shows a filled ring instead. */
export const Tick = ({ on, radio }: { on: boolean; radio?: boolean }) => <span className={`op-tick ${on ? 'on' : ''} ${radio ? 'radio' : ''}`} aria-hidden>{on && !radio && <Ic n="check" size={18} w={2.6} />}</span>;
