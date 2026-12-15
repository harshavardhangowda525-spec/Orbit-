'use client';

import './agree.css';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { TERMS_DATE, TERMS_VERSION } from '@orbit/shared';
import { TermsText } from '@/components/legal/TermsText';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { homeFor, needsTerms, useSession } from '@/lib/session';

const POINTS = [
  { k: 'p1', bg: '#0A64FF', d: 'M5 5h14v10H9l-4 4z' },
  { k: 'p2', bg: '#1E9E5A', d: 'M12 3 4 6v6c0 4.4 3.4 8 8 9 4.6-1 8-4.6 8-9V6z' },
  { k: 'p3', bg: '#F26B1D', d: 'M4 7h16v11H4zM4 11h16' },
  { k: 'p4', bg: '#6B3FD9', d: 'M12 3v12m0 0-4-4m4 4 4-4M5 21h14' },
];
const CHECKS = ['c1', 'c2', 'c3', 'c4'] as const;

/** Consent screen: the owner agrees to the current Terms before using Orbit (and again when they change). */
export default function Agree() {
  const { t } = useI18n();
  const { me, loading, refresh, signOut } = useSession();
  const router = useRouter();
  const [on, setOn] = useState([false, false, false, false]);
  const [hint, setHint] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = on[0] && on[1] && on[2];
  const updated = !!me?.user.termsVersion && me.user.termsVersion !== TERMS_VERSION;

  const next = () => {
    let n: string | null = null;
    try { n = new URLSearchParams(window.location.search).get('next'); } catch { /* no window */ }
    return n && /^\/[a-z]/.test(n) && !n.startsWith('/agree') ? n : null;
  };

  useEffect(() => {
    if (loading) return;
    if (!me) router.replace('/login');
    else if (!needsTerms(me)) router.replace(next() ?? homeFor(me));
  }, [loading, me, router]);

  useEffect(() => {
    if (!sheet) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setSheet(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [sheet]);

  async function agree() {
    if (!ready) {
      setHint((h) => h + 1);
      requestAnimationFrame(() => document.querySelector('.ag-check.need')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/auth/terms', { body: { version: TERMS_VERSION, customerConsent: true, aiAcknowledged: true, marketing: on[3] }, business: false });
      const m = await refresh();
      router.replace(next() ?? homeFor(m));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('chat.error'));
      setBusy(false);
    }
  }

  if (loading || !me) return <main className="ag" aria-busy="true" />;

  return (
    <main className="ag">
      <div className="ag-blob a" aria-hidden />
      <div className="ag-blob b" aria-hidden />
      <div className="ag-scroll">
        <h1 className="ag-h1">{t(updated ? 'agree.title_updated' : 'agree.title')}</h1>
        <p className="ag-sub">{t('agree.sub')}</p>

        <div className="ag-points">
          {POINTS.map((p, i) => (
            <div className="ag-point" key={p.k} style={{ animationDelay: `${i * 70}ms` }}>
              <span className="ag-ico" style={{ background: p.bg }}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={p.d} /></svg>
              </span>
              <span><b>{t(`agree.${p.k}.t`)}</b><span>{t(`agree.${p.k}.s`)}</span></span>
            </div>
          ))}
        </div>

        <div className={`ag-checks${hint % 2 ? ' shake' : ''}`} key={hint}>
          {CHECKS.map((c, i) => {
            const need = hint > 0 && i < 3 && !on[i];
            return (
              <button key={c} type="button" role="checkbox" aria-checked={on[i]} data-testid={`agree-${c}`}
                className={`ag-check${on[i] ? ' on' : ''}${need ? ' need' : ''}`}
                onClick={() => setOn((o) => o.map((v, j) => (j === i ? !v : v)))}>
                <span className="ag-box" aria-hidden>{on[i] && <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>}</span>
                <span>{t(`agree.${c}`)}{i === 3 && <small>{t('agree.optional')}</small>}</span>
              </button>
            );
          })}
        </div>

        <button type="button" className="ag-link" onClick={() => setSheet(true)}>{t('agree.read_full')}</button>
        <p className="ag-note">{t('agree.version_note', { version: TERMS_VERSION, date: TERMS_DATE })}</p>
        <button type="button" className="ag-link muted" onClick={signOut}>{t('agree.sign_out')}</button>
      </div>

      <div className="ag-foot">
        {hint > 0 && !ready && <p className="ag-hint" role="alert">{t('agree.need_ticks')}</p>}
        {error && <p className="ag-hint" role="alert">{error}</p>}
        <button type="button" className={`ag-btn${ready ? ' ready' : ''}`} aria-disabled={!ready || busy} data-testid="agree-continue" onClick={agree}>
          {busy && <span className="ag-spin" aria-hidden />}{t('agree.continue')}
        </button>
      </div>

      <div className={`ag-scrim${sheet ? ' open' : ''}`} onClick={() => setSheet(false)} aria-hidden />
      <section className={`ag-sheet${sheet ? ' open' : ''}`} role="dialog" aria-modal="true" aria-label={t('terms.title')} aria-hidden={!sheet}>
        <header>
          <i aria-hidden />
          <div className="ag-sheet-top"><b>{t('terms.title')}</b><button type="button" aria-label={t('common.close')} onClick={() => setSheet(false)}>✕</button></div>
        </header>
        <div className="ag-sheet-body">
          <TermsText />
        </div>
        <div className="ag-sheet-foot"><button type="button" onClick={() => setSheet(false)}>{t('agree.done_reading')}</button></div>
      </section>
    </main>
  );
}
