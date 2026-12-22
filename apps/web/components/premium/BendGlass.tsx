'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import './premium.css';

const ROOM = 12; // space above and below the bar for the bend
const DEPTH = 8; // how far it bends under a thumb
const REACH = 74; // how wide the bend is, each side

export interface BendHandle {
  /** Press at x (px from the bar's left edge). */
  press: (x: number) => void;
  release: () => void;
}

/** The bar's outline with its middle pushed down by `a` px around `x`: a flat strip that flexes, round ends stay put. */
function outline(w: number, h: number, x: number, a: number) {
  const r = h / 2;
  const top = ROOM;
  const bot = ROOM + h;
  const dip = (px: number) => {
    const d = Math.abs(px - x) / REACH;
    // The ends are fixed, so the bend fades out towards them.
    const ends = Math.min(1, Math.max(0, Math.min(px - r * 0.4, w - r * 0.4 - px) / r));
    return d >= 1 ? 0 : a * (0.5 + 0.5 * Math.cos(Math.PI * d)) * ends;
  };
  const n = 28;
  const at = (i: number) => r + ((w - 2 * r) * i) / n;
  let d = `M${r} ${(top + dip(r)).toFixed(2)}`;
  for (let i = 1; i <= n; i++) d += `L${at(i).toFixed(2)} ${(top + dip(at(i))).toFixed(2)}`;
  d += `A${r} ${r} 0 0 1 ${w - r} ${(bot + dip(w - r)).toFixed(2)}`;
  for (let i = n - 1; i >= 0; i--) d += `L${at(i).toFixed(2)} ${(bot + dip(at(i))).toFixed(2)}`;
  return { d: `${d}A${r} ${r} 0 0 1 ${r} ${(top + dip(r)).toFixed(2)}Z`, dip };
}

/**
 * The frosted surface of the phone tab bar. It bends under the thumb, follows it
 * along the bar, and wobbles back flat on release. Drawn directly (no React
 * render per frame); the tabs above it ride the same bend.
 */
export const BendGlass = forwardRef<BendHandle>(function BendGlass(_, ref) {
  const glass = useRef<HTMLSpanElement>(null);
  const line = useRef<SVGPathElement>(null);
  const s = useRef({ x: 0, tx: 0, a: 0, v: 0, ta: 0, raf: 0, at: 0, w: 0, h: 0 });

  const draw = () => {
    const c = s.current;
    if (!glass.current || !c.w) return;
    const { d, dip } = outline(c.w, c.h, c.x, c.a);
    glass.current.style.clipPath = `path('${d}')`;
    line.current?.setAttribute('d', d);
    const bar = glass.current.parentElement!;
    bar.querySelectorAll<HTMLElement>('.tab').forEach((el) => {
      const y = dip(el.offsetLeft + el.offsetWidth / 2);
      el.style.translate = Math.abs(y) < 0.05 ? '' : `0 ${y.toFixed(2)}px`;
    });
  };
  const step = (now: number) => {
    const c = s.current;
    const dt = Math.min(0.032, (now - c.at) / 1000 || 0.016);
    c.at = now;
    c.x += (c.tx - c.x) * Math.min(1, dt * 26);
    // Quick to bend, then a loose spring back with one small wobble.
    const k = c.ta ? 620 : 420;
    const damp = c.ta ? 34 : 15;
    c.v += ((c.ta - c.a) * k - c.v * damp) * dt;
    c.a += c.v * dt;
    const still = Math.abs(c.ta - c.a) < 0.04 && Math.abs(c.v) < 0.5 && Math.abs(c.tx - c.x) < 0.3;
    if (still) { c.a = c.ta; c.v = 0; c.x = c.tx; }
    draw();
    c.raf = still ? 0 : requestAnimationFrame(step);
  };
  const run = () => {
    const c = s.current;
    if (c.raf) return;
    c.at = performance.now();
    c.raf = requestAnimationFrame(step);
  };

  useImperativeHandle(ref, () => ({
    press: (x) => {
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const c = s.current;
      if (!c.ta && Math.abs(c.a) < 0.5) c.x = x; // a new press bends where the thumb is, not from the last place
      c.tx = x;
      c.ta = DEPTH;
      run();
    },
    release: () => {
      if (!s.current.ta) return;
      s.current.ta = 0;
      run();
    },
  }));

  useEffect(() => {
    const bar = glass.current?.parentElement;
    if (!bar) return;
    const c = s.current;
    const size = () => { c.w = bar.offsetWidth; c.h = bar.offsetHeight; draw(); };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(bar);
    return () => { ro.disconnect(); cancelAnimationFrame(c.raf); c.raf = 0; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <span ref={glass} className="bend-glass" aria-hidden data-testid="bend-glass" />
      <svg className="bend-line" aria-hidden><path ref={line} /></svg>
    </>
  );
});
