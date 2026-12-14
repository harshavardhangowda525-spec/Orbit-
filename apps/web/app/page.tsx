'use client';

import './welcome.css';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n';
import { homeFor, useSession } from '@/lib/session';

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
  const onDown = (e: React.PointerEvent<HTMLElement>) => {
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

  const pc = clamp(p);
  const on = (k: number) => `wl-slide ${near === k ? 'on' : ''}`;
  const av = (l: string, bg: string, x: number, y: number, size: number, glow: string) => (
    <span className="wl-c" style={{ left: x, top: y, width: size, height: size, background: bg, fontSize: size < 32 ? 13 : 15, boxShadow: `0 6px 14px ${glow}` }}>{l}</span>
  );

  return (
    <main className="welcome" data-slide={near} onPointerDown={onDown}>
      <i className="wl-blob a" aria-hidden style={{ transform: `translateX(${Math.round(pc * 40)}px)` }} />
      <i className="wl-blob b" aria-hidden style={{ background: ['#7BE3B4', '#C5B0FF', '#7BE3B4', '#FFB27A'][near] }} />
      <header className="wl-top">
        <span className="wl-brand">
          <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden><circle cx="13" cy="13" r="10" fill="none" stroke="#0B0B0F" strokeWidth="1.6" opacity=".25" /><circle cx="13" cy="13" r="4.4" fill="#0A64FF" /><circle cx="21.6" cy="8" r="2.4" fill="#F26B1D" /></svg>
          Orbit
        </span>
        <div className="wl-lang" role="radiogroup" aria-label={t('common.language')}>
          <span className="wl-lang-pill" aria-hidden style={{ transform: `translateX(${Math.max(0, LANGS.findIndex(([k]) => k === lang)) * 40}px)` }} />
          {LANGS.map(([k, label]) => (
            <button key={k} role="radio" aria-checked={lang === k} onClick={() => setLang(k)}>{label}</button>
          ))}
        </div>
      </header>

      <div className="wl-stage" onKeyDown={onKey} tabIndex={0} aria-roledescription="carousel" aria-label={t('welcome.slide', { n: near + 1 })}>
        <div className="wl-track" style={{ transform: `translateX(${-p * 25}%)`, transition: pos == null ? undefined : 'none' }}>
          <section className={on(0)} aria-hidden={near !== 0}>
            <div className="wl-art s0">
              <div className="pop wl-orbit">
                <svg width="300" height="300" viewBox="0 0 300 300" aria-hidden><circle cx="150" cy="150" r="140" fill="none" stroke="rgba(11,11,15,.1)" strokeDasharray="2 6" /><circle cx="150" cy="150" r="92" fill="none" stroke="rgba(11,11,15,.1)" /></svg>
                <div className="o2">
                  {av('N', '#F26B1D', 136, -14, 30, 'rgba(242,107,29,.4)')}
                  {av('V', '#6B3FD9', 271, 160, 30, 'rgba(107,63,217,.4)')}
                  {av('S', '#E0A100', 20, 222, 30, 'rgba(224,161,0,.4)')}
                </div>
                <div className="o1">
                  {av('A', '#0A64FF', 88, -16, 34, 'rgba(10,100,255,.45)')}
                  {av('L', '#1E9E5A', 4, 150, 34, 'rgba(30,158,90,.45)')}
                  {av('K', '#0B0B0F', 168, 150, 34, 'rgba(0,0,0,.35)')}
                </div>
                <div className="wl-core">
                  <svg width="46" height="46" viewBox="0 0 26 26" aria-hidden><circle cx="13" cy="13" r="5.5" fill="#0A64FF" /><circle cx="21.2" cy="7.6" r="2.6" fill="#F26B1D" /></svg>
                </div>
              </div>
            </div>
          </section>
          <section className={on(1)} aria-hidden={near !== 1}>
            <div className="wl-art s1">
              <div className="pop wl-them"><small className="g">{t('welcome.d.wa')}</small>{t('welcome.d.ask')}</div>
              <div className="pop wl-us"><small>Aria</small>{t('welcome.d.reply')}</div>
              <div className="pop wl-booked"><span>✓</span>{t('welcome.d.booked')}</div>
              <div className="pop wl-vox">
                <span className="ic"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" /></svg></span>
                <span><b>{t('welcome.d.vox')}</b><small>{t('welcome.d.vox_sub')}</small></span>
              </div>
            </div>
          </section>
          <section className={on(2)} aria-hidden={near !== 2}>
            <div className="wl-art s2">
              <div className="pop wl-bill-w">
                <div className="wl-bill">
                  <b className="nm">Sharma Beauty Supplies</b>
                  <span>GSTIN 29ABCDE1234F1Z5</span>
                  <div className="rows">
                    <span>Supplies</span><span>₹5,000</span><span>CGST</span><span>₹450</span><span>SGST</span><span>₹450</span>
                    <b className="tot">Total</b><b className="tot">₹5,900</b>
                  </div>
                  <span className="scan" />
                </div>
              </div>
              <div className="pop wl-khata"><small>Khata</small><div>{t('welcome.d.filed')}</div><div className="g">{t('welcome.d.gst')}</div></div>
              <div className="pop wl-ledger"><small>Ledger</small><div>{t('welcome.d.collected')}</div></div>
            </div>
          </section>
          <section className={on(3)} aria-hidden={near !== 3}>
            <div className="wl-art s3">
              <div className="pop wl-need">
                <small>{t('welcome.d.needs')}</small>
                <b>{t('welcome.d.discount')}</b>
                <span className="sub">{t('welcome.d.sister')}</span>
                <div className="row"><span className="yes">{t('welcome.d.allow')}</span><span>{t('welcome.d.decline')}</span></div>
              </div>
              <div className="pop wl-undo">
                <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden><circle cx="13" cy="13" r="10" fill="none" stroke="rgba(255,255,255,.2)" strokeWidth="3" /><circle className="run" cx="13" cy="13" r="10" fill="none" stroke="#fff" strokeWidth="3" strokeDasharray="63" transform="rotate(-90 13 13)" /></svg>
                <span>{t('welcome.d.reminders')}</span>
                <b>{t('welcome.d.undo')}</b>
              </div>
              <div className="pop wl-why"><span>?</span>{t('welcome.d.why')}</div>
            </div>
          </section>
        </div>
      </div>

      <div className="wl-copy" aria-live="polite">
        <h1>{t(`welcome.s${near + 1}.title`)}</h1>
        <p>{t(`welcome.s${near + 1}.body`)}</p>
      </div>

      <div className="wl-actions">
        <div className="wl-dots">
          {Array.from({ length: SLIDES }, (_, k) => {
            const w = Math.max(0, 1 - Math.abs(k - pc));
            return (
              <button
                key={k}
                aria-label={t('welcome.slide', { n: k + 1 })}
                aria-current={near === k ? 'step' : undefined}
                onClick={() => setI(k)}
                style={{ width: Math.round(8 + 20 * w), background: w > 0.5 ? '#0A64FF' : 'rgba(11, 11, 15, 0.18)' }}
              />
            );
          })}
        </div>
        {last ? (
          <Link className="wl-btn" href="/login?mode=signup" data-testid="welcome-start">{t('welcome.start')}</Link>
        ) : (
          <button className="wl-btn" onClick={() => setI((x) => clamp(x + 1))}>{t('welcome.next')}</button>
        )}
        <Link className="wl-link" href="/login">{t('welcome.have')}</Link>
      </div>
    </main>
  );
}
