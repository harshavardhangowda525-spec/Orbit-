'use client';

import '@/components/link/link.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, ApiError, session } from '@/lib/api';
import { homeFor, useSession } from '@/lib/session';
import { useI18n } from '@/lib/i18n';
import { CheckDraw } from '@/components/motion/Kit';
import { Logo } from '@/components/ui/Logo';

interface Start { code: string; secret: string; url: string; expiresAt: string; qrSvg: string }
type Poll = { status: 'pending' | 'expired' | 'denied' } | { status: 'approved'; token: string; businessId: string | null };

/** How many fresh codes we fetch on our own before asking the person to tap. */
const AUTO_RENEW = 4;

/**
 * Use Orbit on this computer: show a QR code (and the same code as six letters),
 * the owner scans it with Orbit on their phone and says yes, and this computer
 * signs in. No password typed on a shared keyboard.
 */
export default function PcPage() {
  const { t } = useI18n();
  const { me, loading, signIn } = useSession();
  const router = useRouter();
  const [link, setLink] = useState<Start | null>(null);
  const [state, setState] = useState<'loading' | 'waiting' | 'expired' | 'denied' | 'done' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [left, setLeft] = useState(0);
  const renewals = useRef(0);
  const finishing = useRef(false);

  // Already signed in here: straight to the app.
  useEffect(() => {
    if (!loading && me && !finishing.current) router.replace(homeFor(me));
  }, [loading, me, router]);

  const start = useCallback(async () => {
    setState('loading');
    setError(null);
    try {
      const s = await api<Start>('/link/start', { method: 'POST', business: false });
      setLink(s);
      setState('waiting');
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('link.pc.offline'));
      setState('error');
    }
  }, [t]);

  useEffect(() => {
    if (!loading && !me) start();
  }, [loading, me, start]);

  // The countdown.
  useEffect(() => {
    if (!link || state !== 'waiting') return;
    const tick = () => setLeft(Math.max(0, Math.round((new Date(link.expiresAt).getTime() - Date.now()) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [link, state]);

  // Ask every two seconds whether the phone has said yes.
  useEffect(() => {
    if (!link || state !== 'waiting') return;
    let stop = false;
    const ask = async () => {
      try {
        const r = await api<Poll>('/link/poll', { method: 'POST', business: false, body: { code: link.code, secret: link.secret } });
        if (stop) return;
        if (r.status === 'approved') {
          finishing.current = true;
          setState('done');
          session.setLinked(true);
          if (r.businessId) session.setBusinessId(r.businessId);
          await signIn(r.token);
          setTimeout(() => window.location.replace('/bridge'), 1100);
        } else if (r.status === 'denied') setState('denied');
        else if (r.status === 'expired') {
          if (renewals.current < AUTO_RENEW) {
            renewals.current += 1;
            start();
          } else setState('expired');
        }
      } catch {
        /* a dropped request: try again on the next tick */
      }
    };
    const id = setInterval(ask, 2000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [link, state, signIn, start]);

  const total = 180;
  const r = 11;
  const circ = 2 * Math.PI * r;
  const mm = Math.floor(left / 60);
  const ss = String(left % 60).padStart(2, '0');
  const fresh = () => {
    renewals.current = 0;
    start();
  };

  return (
    <main className="lk-page" data-testid="pc-page">
      <div className="lk-blob b1" aria-hidden />
      <div className="lk-blob b2" aria-hidden />
      <div className="pc-wrap">
        <section className="pc-left">
          <div className="pc-brand"><Logo size={30} />Orbit</div>
          <h1>{t('link.pc.title')}</h1>
          <p>{t('link.pc.sub')}</p>
          <ol className="pc-steps">
            <li><b>1</b><span>{t('link.pc.step1')}</span></li>
            <li><b>2</b><span>{t('link.pc.step2')} <em>{t('link.devices.title')}</em></span></li>
            <li><b>3</b><span>{t('link.pc.step3')}</span></li>
          </ol>
          <p className="pc-alt">{t('link.pc.alt')} <Link className="lk-link" href="/login">{t('link.pc.email')}</Link></p>
        </section>

        <section className="pc-card lk-glass" aria-live="polite">
          {state === 'done' ? (
            <div className="pc-done" data-testid="pc-done">
              <CheckDraw done size={64} />
              <h2>{t('link.pc.done')}</h2>
              <p>{t('link.pc.opening')}</p>
            </div>
          ) : (
            <>
              <div className={`pc-qr${state === 'waiting' ? '' : ' dim'}`} data-testid="pc-qr">
                {link && <div aria-label={t('link.pc.qr_label')} role="img" dangerouslySetInnerHTML={{ __html: link.qrSvg }} />}
                {state === 'loading' && <div className="sk" />}
                {state === 'waiting' && <div className="beam" aria-hidden />}
                {(state === 'expired' || state === 'denied' || state === 'error') && (
                  <div className="over">
                    <span className={state === 'error' ? 'lk-err' : ''}>{state === 'denied' ? t('link.pc.denied') : state === 'expired' ? t('link.pc.expired') : error}</span>
                    <button className="lk-btn" onClick={fresh}>{t('link.pc.new_code')}</button>
                  </div>
                )}
              </div>
              {link && state === 'waiting' && (
                <>
                  <div className="pc-code" data-testid="pc-code" aria-label={link.code.split('').join(' ')}>{link.code.slice(0, 3)}<span>·</span>{link.code.slice(3)}</div>
                  <p className="pc-codehint">{t('link.pc.code_hint')}</p>
                  <div className="pc-timer">
                    <svg className="pc-ring" viewBox="0 0 26 26" aria-hidden>
                      <circle className="bg" cx="13" cy="13" r={r} />
                      <circle className="fg" cx="13" cy="13" r={r} strokeDasharray={circ} strokeDashoffset={circ * (1 - left / total)} />
                    </svg>
                    {t('link.pc.new_in', { time: `${mm}:${ss}` })}
                  </div>
                  <div className="pc-wait"><i aria-hidden />{t('link.pc.waiting')}</div>
                </>
              )}
            </>
          )}
        </section>
      </div>
    </main>
  );
}

