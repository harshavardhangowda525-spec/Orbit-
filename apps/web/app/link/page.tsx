'use client';

import '@/components/link/link.css';
import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useI18n } from '@/lib/i18n';
import { CheckDraw, haptic } from '@/components/motion/Kit';
import { timeAgo } from '@/components/bridge/Feed';

export default function LinkPage() {
  return (
    <Suspense fallback={<main className="lk-page" />}>
      <Approve />
    </Suspense>
  );
}

const PcIcon = ({ size = 34 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" />
  </svg>
);

/**
 * The phone, after scanning the computer's code: "Sign in on this computer?"
 * Yes signs it in as you; "Not me" turns it away.
 */
function Approve() {
  const { t } = useI18n();
  const { me, loading } = useSession();
  const router = useRouter();
  const code = (useSearchParams().get('c') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const [peek, setPeek] = useState<{ label: string; at: string } | null>(null);
  const [state, setState] = useState<'loading' | 'ask' | 'busy' | 'done' | 'denied' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !me) router.replace(`/login?next=${encodeURIComponent(`/link?c=${code}`)}`);
  }, [loading, me, router, code]);

  useEffect(() => {
    if (loading || !me) return;
    if (code.length !== 6) {
      setError(t('link.approve.bad_code'));
      setState('error');
      return;
    }
    api<{ label: string; at: string }>('/link/peek', { method: 'POST', body: { code }, business: false })
      .then((p) => { setPeek(p); setState('ask'); })
      .catch((e) => { setError(e instanceof ApiError && e.code === 'code_expired' ? t('link.approve.expired') : e instanceof ApiError ? e.message : t('link.approve.bad_code')); setState('error'); });
  }, [loading, me, code, t]);

  const answer = async (allow: boolean) => {
    setState('busy');
    try {
      await api('/link/approve', { method: 'POST', body: { code, allow } });
      haptic(allow ? 18 : 8);
      setState(allow ? 'done' : 'denied');
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'code_expired' ? t('link.approve.expired') : e instanceof ApiError ? e.message : t('link.approve.bad_code'));
      setState('error');
    }
  };

  return (
    <main className="lk-page" data-testid="link-page">
      <div className="lk-blob b1" aria-hidden />
      <div className="lk-blob b2" aria-hidden />
      <div className="lk-center">
        <section className="lk-sheet lk-glass" aria-live="polite">
          {(state === 'loading') && <div className="dv-sk" />}

          {(state === 'ask' || state === 'busy') && peek && (
            <>
              <div className="lk-pcicon"><PcIcon /></div>
              <h1>{t('link.approve.title')}</h1>
              <div className="what" data-testid="link-label"><PcIcon size={16} />{peek.label}</div>
              <p>{t('link.approve.asked', { ago: timeAgo(peek.at, t) })}</p>
              <div className="lk-warn">
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" /></svg>
                <span>{t('link.approve.warn')}</span>
              </div>
              <div className="lk-actions">
                <button className="lk-btn wide" disabled={state === 'busy'} onClick={() => answer(true)} data-testid="link-allow">{t('link.approve.yes')}</button>
                <button className="lk-btn ghost wide" disabled={state === 'busy'} onClick={() => answer(false)} data-testid="link-deny">{t('link.approve.not_me')}</button>
              </div>
            </>
          )}

          {state === 'done' && (
            <div data-testid="link-done">
              <div className="lk-pcicon green"><CheckDraw done size={40} /></div>
              <h1>{t('link.approve.done')}</h1>
              <p>{t('link.approve.done_sub', { label: peek?.label ?? '' })}</p>
              <div className="lk-actions">
                <Link className="lk-btn wide" href="/devices">{t('link.approve.see_all')}</Link>
                <Link className="lk-btn ghost wide" href="/chat">{t('link.approve.back')}</Link>
              </div>
            </div>
          )}

          {state === 'denied' && (
            <div data-testid="link-denied">
              <div className="lk-pcicon grey"><PcIcon /></div>
              <h1>{t('link.approve.turned_away')}</h1>
              <p>{t('link.approve.turned_away_sub')}</p>
              <Link className="lk-btn wide" href="/chat">{t('link.approve.back')}</Link>
            </div>
          )}

          {state === 'error' && (
            <div data-testid="link-error">
              <div className="lk-pcicon grey"><PcIcon /></div>
              <h1>{t('link.approve.oops')}</h1>
              <p>{error}</p>
              <div className="lk-actions">
                <Link className="lk-btn wide" href="/devices">{t('link.approve.scan_again')}</Link>
                <Link className="lk-btn ghost wide" href="/chat">{t('link.approve.back')}</Link>
              </div>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
