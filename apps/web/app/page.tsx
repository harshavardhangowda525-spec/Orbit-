'use client';

import './welcome.css';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n';
import { homeFor, useSession } from '@/lib/session';
import { SpaceBackdrop } from '@/components/SpaceBackdrop';

const SLIDES = 4;
const LANGS: [string, string][] = [['en', 'EN'], ['hi', 'हि'], ['kn', 'ಕ']];

/**
 * Welcome: four slides that say what Orbit does, in Liquid. Swipe (or drag with
 * a mouse) between them; the page follows the finger, rubber-bands at the ends
 * and a quick flick moves one slide. Signed-in owners go straight to their home.
 */
export default function Welcome() {
  const { t, lang, setLang } = useI18n();
  const { me, loading } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!loading && me) router.replace(homeFor(me));
  }, [loading, me, router]);

  const [i, setI] = useState(0);
  const [pos, setPos] = useState<number | null>(null);
  const g = useRef<{ x0: number; y0: number; w: number; x: number; at: number; v: number; axis: 'x' | 'y' | null; start: number } | null>(null);
  const clamp = (n: number) => Math.max(0, Math.min(SLIDES - 1, n));

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const s = g.current;
      if (!s) return;
      const now = performance.now();
      s.v = (e.clientX - s.x) / Math.max(1, now - s.at);
      s.x = e.clientX;
      s.at = now;
      const dx = e.clientX - s.x0;
      const dy = e.clientY - s.y0;
      if (!s.axis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        s.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
      if (s.axis !== 'x') return;
      let p = s.start - dx / s.w;
      if (p < 0) p /= 3;
      if (p > SLIDES - 1) p = SLIDES - 1 + (p - (SLIDES - 1)) / 3;
      setPos(p);
    };
    const up = () => {
      const s = g.current;
      g.current = null;
      if (!s || s.axis !== 'x') return;
      setPos((p) => {
        let target = Math.round(p ?? s.start);
        if (s.v < -0.3) target = s.start + 1;
        else if (s.v > 0.3) target = s.start - 1;
        setI(clamp(target));
        return null;
      });
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }, []);
  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button, a')) return;
    g.current = { x0: e.clientX, y0: e.clientY, w: e.currentTarget.getBoundingClientRect().width, x: e.clientX, at: performance.now(), v: 0, axis: null, start: i };
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowRight') setI((x) => clamp(x + 1));
    if (e.key === 'ArrowLeft') setI((x) => clamp(x - 1));
  };

  const p = pos ?? i;
  const near = Math.round(clamp(p));
  const last = near === SLIDES - 1;

  return (
    <main className="space-theme welcome" data-slide={near}>
      <SpaceBackdrop />
      <header className="wl-top">
        <span className="wl-brand"><span className="wl-logo" aria-hidden><i /></span>Orbit</span>
        <div className="wl-lang" role="radiogroup" aria-label={t('common.language')}>
          <span className="wl-lang-pill" aria-hidden style={{ transform: `translateX(${Math.max(0, LANGS.findIndex(([k]) => k === lang)) * 100}%)` }} />
          {LANGS.map(([k, label]) => (
            <button key={k} role="radio" aria-checked={lang === k} onClick={() => setLang(k)}>{label}</button>
          ))}
        </div>
      </header>

      <div className="wl-stage" onPointerDown={onDown} onKeyDown={onKey} tabIndex={0} aria-roledescription="carousel" aria-label={t('welcome.slide', { n: near + 1 })}>
        <div className="wl-track" style={{ transform: `translateX(${-p * 100}%)`, transition: pos == null ? undefined : 'none' }}>
          <section className={`wl-slide ${near === 0 ? 'on' : ''}`} aria-hidden={near !== 0}>
            <div className="wl-art orbit-art" aria-hidden>
              <div className="wl-ring r1" /><div className="wl-ring r2" />
              <div className="wl-core"><span className="wl-logo big"><i /></span></div>
              {[['A', '#0A64FF', 0], ['V', '#6B3FD9', -6], ['N', '#F26B1D', -12], ['L', '#1E9E5A', -18], ['K', '#3C3C43', -24]].map(([l, c, d]) => (
                <div key={l as string} className="wl-lane" style={{ animationDelay: `${d}s` }}>
                  <span style={{ background: c as string, animationDelay: `${d}s` }}>{l}</span>
                </div>
              ))}
            </div>
          </section>
          <section className={`wl-slide ${near === 1 ? 'on' : ''}`} aria-hidden={near !== 1}>
            <div className="wl-art chat-art" aria-hidden>
              <div className="wl-bub them"><small>WhatsApp</small>{t('welcome.demo.customer')}</div>
              <div className="wl-bub us"><small>Aria</small>{t('welcome.demo.reply')}</div>
              <div className="wl-typing"><i /><i /><i /></div>
            </div>
          </section>
          <section className={`wl-slide ${near === 2 ? 'on' : ''}`} aria-hidden={near !== 2}>
            <div className="wl-art bill-art" aria-hidden>
              <div className="wl-bill">
                <b>Sharma Beauty Supplies</b>
                <span className="ln" /><span className="ln s" /><span className="ln" />
                <div className="tot"><span>GST</span><span>₹900</span></div>
                <div className="tot big"><span>Total</span><span>₹5,900</span></div>
                <i className="scan" />
              </div>
              <div className="wl-chip"><span>✓</span>{t('welcome.demo.bill')}</div>
            </div>
          </section>
          <section className={`wl-slide ${near === 3 ? 'on' : ''}`} aria-hidden={near !== 3}>
            <div className="wl-art ok-art" aria-hidden>
              <div className="wl-ask">
                <b>{t('welcome.demo.ask')}</b>
                <div className="row"><span className="yes">{t('welcome.demo.yes')}</span><span className="no">{t('welcome.demo.no')}</span></div>
                <span className="why">{t('welcome.demo.why')}</span>
              </div>
              <svg className="wl-undo" viewBox="0 0 44 44"><circle cx="22" cy="22" r="18" /><circle className="run" cx="22" cy="22" r="18" /></svg>
            </div>
          </section>
        </div>
      </div>

      <div className="wl-copy" aria-live="polite">
        <h1 key={`h${near}${lang}`}>{t(`welcome.s${near + 1}.title`)}</h1>
        <p key={`p${near}${lang}`}>{t(`welcome.s${near + 1}.body`)}</p>
      </div>

      <div className="wl-dots">
        {Array.from({ length: SLIDES }, (_, k) => {
          const w = Math.max(0, 1 - Math.abs(k - clamp(p)));
          return (
            <button
              key={k}
              aria-label={t('welcome.slide', { n: k + 1 })}
              aria-current={near === k ? 'step' : undefined}
              onClick={() => setI(k)}
              style={{ width: 8 + 20 * w, background: w > 0.5 ? '#0A64FF' : 'rgba(11, 11, 15, 0.18)' }}
            />
          );
        })}
      </div>

      <div className="wl-actions">
        {last ? (
          <Link className="wl-btn" href="/login?mode=signup" data-testid="welcome-start">{t('welcome.start')}</Link>
        ) : (
          <button className="wl-btn" onClick={() => setI((x) => clamp(x + 1))}>{t('welcome.next')}</button>
        )}
        <Link className="wl-link" href="/login">{t('welcome.have')}</Link>
        <p className="wl-under">{t('landing.under2')} · <Link href="/privacy">Privacy</Link></p>
      </div>
    </main>
  );
}
