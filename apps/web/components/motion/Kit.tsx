'use client';

/**
 * Orbit's motion kit: the ten micro-interactions every screen shares.
 * Transform and opacity only (GPU friendly); each one falls back to a calm,
 * instant change when the person has asked their device for less motion.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion as useMotionReduced } from 'motion/react';
import './motion.css';

export const SPRING = { type: 'spring', stiffness: 420, damping: 32, mass: 0.9 } as const;
const calmNow = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const haptic = (p: number | number[]) => {
  try {
    navigator.vibrate?.(p);
  } catch {
    /* not on this device */
  }
};

/* ---------------------------------------------------------------- 1. Night wipe */

/**
 * Change the theme with a circle that grows from where the person tapped.
 * `change` may be async (saving the theme, then reloading): the old screen
 * stays frozen until it finishes, so the wipe shows the real new look.
 */
export async function themeWipe(at: { clientX: number; clientY: number } | null, change: () => unknown) {
  const doc = document as Document & { startViewTransition?: (cb: () => Promise<void> | void) => { ready: Promise<void>; finished: Promise<void> } };
  if (!doc.startViewTransition || calmNow()) {
    await change();
    return;
  }
  const x = at?.clientX ?? window.innerWidth / 2;
  const y = at?.clientY ?? window.innerHeight / 2;
  const r = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
  document.documentElement.classList.add('mk-wiping');
  const vt = doc.startViewTransition(async () => {
    // Never hold the screen for more than 2.5 s, even on a slow network.
    await Promise.race([Promise.resolve(change()), new Promise((z) => setTimeout(z, 2500))]);
    await new Promise((z) => requestAnimationFrame(() => requestAnimationFrame(z)));
  });
  try {
    await vt.ready;
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
      // Starts fast so the circle is visible from the first frame, then settles.
      { duration: 560, easing: 'cubic-bezier(.22,.8,.24,1)', pseudoElement: '::view-transition-new(root)' },
    );
    await vt.finished;
  } catch {
    /* the transition was skipped: the change still happened */
  } finally {
    document.documentElement.classList.remove('mk-wiping');
  }
}

/* ---------------------------------------------------------------- 2. Rolling numbers */

/**
 * A number whose digits roll to new values. `format` turns the number into text
 * (₹12,480, 37); only the digits 0–9 roll, everything else sits still.
 * When `from0` is true the first paint rolls up from zero.
 */
export function Odometer({ value, format = (n) => String(Math.round(n)), from0 = false, className }: { value: number; format?: (n: number) => string; from0?: boolean; className?: string }) {
  const text = format(value);
  const [shown, setShown] = useState(() => (from0 ? text.replace(/[0-9]/g, '0') : text));
  const calm = useMotionReduced();
  useEffect(() => {
    // One frame at the old value, then the new one, so the first roll is seen.
    const id = requestAnimationFrame(() => setShown(text));
    return () => cancelAnimationFrame(id);
  }, [text]);
  if (calm || !/[0-9]/.test(text)) return <span className={className}>{text}</span>;
  const chars = [...shown];
  const digitCount = chars.filter((c) => /[0-9]/.test(c)).length;
  let d = 0;
  return (
    <span className={`mk-odo ${className ?? ''}`}>
      <span className="mk-sr">{text}</span>
      {chars.map((c, i) => {
        // Keyed from the right, so adding a digit at the front doesn't re-roll the rest.
        const key = chars.length - i;
        if (!/[0-9]/.test(c)) return <span key={`s${key}`} className="mk-odo-sep" data-c={c} aria-hidden />;
        const fromRight = digitCount - 1 - d++;
        return (
          <span key={`d${key}`} className="mk-odo-col" aria-hidden>
            {/* The reel's digits are drawn by CSS, so the page's text stays just the number. */}
            <span className="mk-odo-reel" style={{ transform: `translateY(${-Number(c) * 1.15}em)`, transitionDelay: `${fromRight * 55}ms` }} />
          </span>
        );
      })}
    </span>
  );
}

/* ---------------------------------------------------------------- 3. Text decode */

const GLYPHS = 'ABCDEFGHJKLMNOPQRSTUVWXYZ0123456789#%&*+=';
const latinish = (s: string) => /^[\x20-\x7E₹·—–’‘“”…]*$/.test(s);

/**
 * Text that resolves left to right out of scrambled letters, like Orbit thinking.
 * Hindi, Kannada and other scripts fade in instead (scrambling them reads as noise).
 * Screen readers always get the final text.
 */
export function DecodeText({ text, speed = 22, className }: { text: string; speed?: number; className?: string }) {
  const [out, setOut] = useState<{ done: string; noise: string }>({ done: '', noise: '' });
  const [fade, setFade] = useState(false);
  useEffect(() => {
    if (calmNow() || !latinish(text)) {
      setOut({ done: text, noise: '' });
      setFade(!calmNow());
      return;
    }
    setFade(false);
    let f = 0;
    let id: ReturnType<typeof setTimeout>;
    const tick = () => {
      f++;
      const n = Math.min(text.length, Math.floor(f / 1.5));
      let noise = '';
      for (let i = n; i < Math.min(text.length, n + 5); i++) noise += text[i] === ' ' ? ' ' : GLYPHS[(Math.random() * GLYPHS.length) | 0];
      setOut({ done: text.slice(0, n), noise });
      if (n < text.length) id = setTimeout(tick, speed);
    };
    tick();
    return () => clearTimeout(id);
  }, [text, speed]);
  return (
    <span className={`${className ?? ''} ${fade ? 'mk-fadein' : ''}`} aria-label={text}>
      <span aria-hidden>{out.done}{out.noise && <span className="mk-noise">{out.noise}</span>}</span>
    </span>
  );
}

/* ---------------------------------------------------------------- 8. Checkmark draw */

/** A round tick that draws itself: ring, then fill, then the tick. */
export function CheckDraw({ done, size = 28, className }: { done: boolean; size?: number; className?: string }) {
  // Start undrawn for one frame, so a tick that mounts already done still draws itself.
  const [on, setOn] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setOn(done));
    return () => cancelAnimationFrame(id);
  }, [done]);
  return (
    <svg className={`mk-check ${on ? 'on' : ''} ${className ?? ''}`} width={size} height={size} viewBox="0 0 30 30" aria-hidden>
      <circle className="ring" cx="15" cy="15" r="13.5" />
      <circle className="fill" cx="15" cy="15" r="13.5" />
      <circle className="arc" cx="15" cy="15" r="13.5" pathLength={100} />
      <path className="tick" d="M9 15.5l4 4 8-9" pathLength={100} />
    </svg>
  );
}

/* ---------------------------------------------------------------- 6. Toast stack */

export interface ToastInput { title: string; sub?: string; color?: string; initial?: string; action?: { label: string; onClick: () => void }; ms?: number }
interface ToastItem extends ToastInput { id: number }
const ToastCtx = createContext<{ show: (t: ToastInput) => void }>({ show: () => undefined });
export const useToast = () => useContext(ToastCtx);

/** Notices stack at the bottom: three visible, the rest tucked; hover or focus spreads them out. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [list, setList] = useState<ToastItem[]>([]);
  const [open, setOpen] = useState(false);
  const seq = useRef(0);
  const timers = useRef(new Map<number, { t: ReturnType<typeof setTimeout>; left: number; at: number }>());
  const dismiss = useCallback((id: number) => {
    const tm = timers.current.get(id);
    if (tm) clearTimeout(tm.t);
    timers.current.delete(id);
    setList((l) => l.filter((x) => x.id !== id));
  }, []);
  const arm = useCallback((id: number, left: number) => {
    timers.current.set(id, { t: setTimeout(() => dismiss(id), left), left, at: Date.now() });
  }, [dismiss]);
  const show = useCallback((t: ToastInput) => {
    const id = ++seq.current;
    setList((l) => [{ ...t, id }, ...l].slice(0, 6));
    arm(id, t.ms ?? (t.action ? 6000 : 4200));
  }, [arm]);
  const pause = () => {
    setOpen(true);
    timers.current.forEach((v) => {
      clearTimeout(v.t);
      v.left = Math.max(800, v.left - (Date.now() - v.at));
    });
  };
  const resume = () => {
    setOpen(false);
    timers.current.forEach((v, id) => arm(id, v.left));
  };
  useEffect(() => () => timers.current.forEach((v) => clearTimeout(v.t)), []);
  const value = useMemo(() => ({ show }), [show]);
  return (
    <ToastCtx.Provider value={value}>
      {children}
      <div className="mk-toasts" aria-live="polite" onPointerEnter={pause} onPointerLeave={resume} onFocus={pause} onBlur={resume}>
        <AnimatePresence initial={false}>
          {list.map((t, k) => (
            <motion.div
              key={t.id}
              className="mk-toast"
              role="status"
              layout={false}
              initial={{ opacity: 0, y: 40, scale: 0.92 }}
              animate={{ opacity: k < 3 ? 1 : 0, y: open ? -k * 72 : -k * 11, scale: open ? 1 : 1 - k * 0.05, zIndex: 50 - k }}
              exit={{ opacity: 0, x: 120, transition: { duration: 0.22 } }}
              transition={SPRING}
              drag="x"
              dragSnapToOrigin
              dragElastic={0.6}
              onDragEnd={(_, info) => Math.abs(info.offset.x) > 80 && dismiss(t.id)}
              style={{ pointerEvents: k < 3 ? 'auto' : 'none' }}
            >
              {t.initial && <span className="mk-toast-ic" style={{ background: t.color ?? 'var(--primary, #0a64ff)' }} aria-hidden>{t.initial}</span>}
              <span className="mk-toast-txt"><b>{t.title}</b>{t.sub && <small>{t.sub}</small>}</span>
              {t.action && <button className="mk-toast-act" onClick={() => { t.action!.onClick(); dismiss(t.id); }}>{t.action.label}</button>}
              <button className="mk-toast-x" onClick={() => dismiss(t.id)} aria-label="Dismiss">×</button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

/* ---------------------------------------------------------------- 9. Delete collapse */

/**
 * Wrap each row of a list in this, inside <AnimatePresence initial={false}>.
 * Leaving: the row slides aside and fades, then its space closes so the rows
 * below glide up. Arriving: the reverse.
 */
export function Collapse({ children, as = 'div', className, style, ...rest }: { children: ReactNode; as?: 'div' | 'li'; className?: string; style?: React.CSSProperties } & Record<string, unknown>) {
  const M = as === 'li' ? motion.li : motion.div;
  return (
    <M
      className={className}
      style={{ overflow: 'hidden', ...style } as never}
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto', x: 0, scale: 1, transition: { height: { duration: 0.32, ease: [0.2, 0.8, 0.2, 1] }, opacity: { duration: 0.25, delay: 0.1 } } }}
      exit={{
        opacity: 0,
        x: 28,
        scale: 0.96,
        height: 0,
        transition: { opacity: { duration: 0.18 }, x: { duration: 0.2 }, scale: { duration: 0.2 }, height: { delay: 0.16, duration: 0.36, ease: [0.2, 0.8, 0.2, 1] } },
      }}
      {...rest}
    >
      {children}
    </M>
  );
}

/* ---------------------------------------------------------------- 5. Crew fan-out */

export interface FanPerson { key: string; name: string; initial: string; color: string; ink?: string; onClick?: () => void }

/** A tight stack of faces that fans out into a named arc when tapped. */
export function AvatarFan({ people, label, size = 44 }: { people: FanPerson[]; label: string; size?: number }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(320);
  useEffect(() => {
    if (!box.current) return;
    const ro = new ResizeObserver(([e]) => setW(e.contentRect.width));
    ro.observe(box.current);
    return () => ro.disconnect();
  }, []);
  const n = people.length;
  const gap = Math.min(size + 18, n > 1 ? (w - size) / (n - 1) : 0);
  return (
    <div className={`mk-fan ${open ? 'open' : ''}`} ref={box} style={{ height: open ? size + 34 : size + 6 }}>
      <button type="button" className="mk-fan-hit" aria-expanded={open} aria-label={label} onClick={() => { setOpen((o) => !o); haptic(4); }} hidden={open} />
      {people.map((p, i) => {
        const k = i - (n - 1) / 2;
        return (
          <motion.button
            key={p.key}
            type="button"
            className="mk-fan-av"
            tabIndex={open ? 0 : -1}
            aria-label={p.name}
            style={{ width: size, height: size, marginLeft: -size / 2, background: p.color, color: p.ink ?? '#fff', zIndex: open ? 1 : n - i }}
            animate={open ? { x: k * gap, y: k * k * 1.5, rotate: 0 } : { x: i * (size * 0.42) - ((n - 1) * size * 0.42) / 2, y: 0, rotate: k * 3 }}
            transition={{ ...SPRING, delay: open ? i * 0.04 : (n - 1 - i) * 0.02 }}
            onClick={() => (open ? p.onClick?.() : setOpen(true))}
          >
            {p.initial}
            <span className="mk-fan-name">{p.name}</span>
          </motion.button>
        );
      })}
      {open && <button type="button" className="mk-fan-close" onClick={() => setOpen(false)} aria-label="Close">×</button>}
    </div>
  );
}

/* ---------------------------------------------------------------- 10. Cover flow */

/**
 * A native, snap-scrolling row of cards that tilt away in 3D around the centre one.
 * Arrow keys and the buttons move one card; it is flat when motion is off.
 */
export function CoverFlow<T>({ items, render, label, startIndex = 0, onCenter, cardWidth = 200 }: { items: T[]; render: (item: T, i: number, centred: boolean) => ReactNode; label: string; startIndex?: number; onCenter?: (i: number) => void; cardWidth?: number }) {
  const sc = useRef<HTMLDivElement>(null);
  const [mid, setMid] = useState(startIndex);
  const raf = useRef(0);
  const flow = useCallback(() => {
    const el = sc.current;
    if (!el) return;
    const centre = el.scrollLeft + el.clientWidth / 2;
    const calm = calmNow();
    let best = 0;
    let bestD = Infinity;
    [...el.children].forEach((c, i) => {
      const card = c as HTMLElement;
      const o = (card.offsetLeft + card.offsetWidth / 2 - centre) / card.offsetWidth;
      if (Math.abs(o) < bestD) { bestD = Math.abs(o); best = i; }
      const a = Math.max(-1, Math.min(1, o));
      card.style.transform = calm ? '' : `translateX(${-o * 16}px) rotateY(${-a * 42}deg) translateZ(${-Math.abs(a) * 110}px) scale(${1 - Math.min(1, Math.abs(o)) * 0.07})`;
      card.style.opacity = String(1 - Math.min(0.55, Math.abs(o) * 0.22));
      card.style.zIndex = String(100 - Math.round(Math.abs(o) * 10));
    });
    setMid((m) => (m === best ? m : best));
  }, []);
  useEffect(() => {
    const el = sc.current;
    if (!el) return;
    const card = el.children[startIndex] as HTMLElement | undefined;
    if (card) el.scrollLeft = card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2;
    flow();
    const ro = new ResizeObserver(flow);
    ro.observe(el);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length]);
  useEffect(() => onCenter?.(mid), [mid, onCenter]);
  const go = (d: number) => {
    const el = sc.current;
    const card = el?.children[Math.max(0, Math.min(items.length - 1, mid + d))] as HTMLElement | undefined;
    if (!el || !card) return;
    el.scrollTo({ left: card.offsetLeft - (el.clientWidth - card.offsetWidth) / 2, behavior: calmNow() ? 'auto' : 'smooth' });
    haptic(3);
  };
  return (
    <div className="mk-cf-wrap">
      <div
        ref={sc}
        className="mk-cf"
        tabIndex={0}
        role="group"
        aria-label={label}
        style={{ ['--cw' as string]: `${cardWidth}px` }}
        onScroll={() => { cancelAnimationFrame(raf.current); raf.current = requestAnimationFrame(flow); }}
        onKeyDown={(e) => { if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); } if (e.key === 'ArrowRight') { e.preventDefault(); go(1); } }}
      >
        {items.map((it, i) => <div key={i} className="mk-cf-card" onClickCapture={() => i !== mid && go(i - mid)}>{render(it, i, i === mid)}</div>)}
      </div>
      {items.length > 1 && (
        <div className="mk-cf-nav">
          <button type="button" onClick={() => go(-1)} disabled={mid === 0} aria-label="Previous">‹</button>
          <button type="button" onClick={() => go(1)} disabled={mid === items.length - 1} aria-label="Next">›</button>
        </div>
      )}
    </div>
  );
}

export { AnimatePresence, motion, haptic };
