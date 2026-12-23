'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n';
import { LanguagePicker } from '@/components/LanguagePicker';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useLive, ownerLiveQuery } from '@/lib/live';
import { timeAgo } from '@/components/bridge/Feed';
import type { Sentence, ThemeKey } from '@orbit/shared';
import { setLook, useLook } from '@/lib/sky';
import { themeWipe, useToast } from '@/components/motion/Kit';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { BendGlass, type BendHandle } from '@/components/premium/BendGlass';
import './app-nav.css';
import type { View } from '@/lib/bridge-types';

export type NavKey = View | 'inbox' | 'chat' | 'posts';

const ICONS: Record<NavKey, React.ReactNode> = {
  today: <path d="M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10" />,
  chat: <><path d="M4.5 18.5V7a3 3 0 0 1 3-3h9a3 3 0 0 1 3 3v6.5a3 3 0 0 1-3 3H9z" /><circle cx="9.5" cy="10.3" r=".9" fill="currentColor" /><circle cx="14.5" cy="10.3" r=".9" fill="currentColor" /></>,
  inbox: <path d="M4 13.5 6.5 5h11L20 13.5M4 13.5V19h16v-5.5M4 13.5h4.5l1.5 2.5h4l1.5-2.5H20" />,
  posts: <><rect x="4" y="4" width="16" height="16" rx="4" /><path d="m4.5 16 4.5-4.5 4 4 2.5-2.5 4 4" /><circle cx="15" cy="8.8" r="1.4" /></>,
  people: <><circle cx="9" cy="9" r="3.2" /><path d="M3.5 19c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5" /><circle cx="17" cy="9.5" r="2.4" /><path d="M16 14.6c2.3.1 3.9 1.5 4.5 4.4" /></>,
  money: <path d="M3 6.5h18v11H3zM12 9.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 1 0 0-5.2M6.5 9.5v5M17.5 9.5v5" />,
  crew: <path d="M12 9.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 1 0 0-4.8M3.5 12a8.5 8.5 0 0 1 14.6-5.9M20.5 12a8.5 8.5 0 0 1-14.6 5.9M19.5 5.5h.01M4.5 18.5h.01" />,
  details: <><path d="M4 20V9l8-5 8 5v11" /><path d="M9 20v-6h6v6" /></>,
  powers: <path d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z" />,
  plan: <><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><path d="M3.5 9.5h17M7 15h4" /></>,
  tomorrow: <><rect x="4" y="5" width="16" height="15" rx="2.5" /><path d="M4 9.5h16M9 3v4M15 3v4M10 14.5l2 2 3-3.5" /></>,
  rewind: <path d="M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5M12 8v4.5l3 1.8" />,
  grow: <><rect x="3" y="8" width="18" height="13" rx="2" /><path d="M12 8v13M3 12h18M12 8c-2-4-6-4-6-1.5S10 8 12 8zM12 8c2-4 6-4 6-1.5S14 8 12 8z" /></>,
  team: <><circle cx="8" cy="8.5" r="3" /><path d="M2.5 19c.7-3 2.8-4.5 5.5-4.5s4.8 1.5 5.5 4.5" /><path d="M16 11.5v6M13 14.5h6" /></>,
  alerts: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" /></>,
  learn: <><circle cx="12" cy="12" r="9" /><path d="M10 8.5v7l5.5-3.5z" /></>,
};

export function Icon({ k, size = 22 }: { k: NavKey; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={size === 24 ? 1.9 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[k]}
    </svg>
  );
}

const GROUPS: { label: string; items: NavKey[]; soon?: boolean }[] = [
  { label: 'nav.group.home', items: ['today', 'chat', 'inbox'] },
  { label: 'nav.group.customers', items: ['people', 'money', 'posts', 'grow'] },
  { label: 'nav.group.team', items: ['crew', 'team'] },
  { label: 'nav.group.setup', items: ['details', 'powers', 'plan', 'alerts', 'learn'] },
  { label: 'nav.group.soon', items: ['tomorrow', 'rewind'], soon: true },
];
export const PHONE_TABS = ['today', 'inbox', 'money', 'crew'] as const;
export type TabKey = (typeof PHONE_TABS)[number];
/* The bottom bar has a fifth slot, Chat, in the middle. Chat is its own page, so the Bridge's
   swipe pager keeps the four PHONE_TABS; positions are mapped between the two. */
export const DOCK_TABS = ['today', 'inbox', 'chat', 'money', 'crew'] as const;
type DockKey = (typeof DOCK_TABS)[number];
const isDock = (k: NavKey): k is DockKey => (DOCK_TABS as readonly string[]).includes(k);
export const pagerToDock = (p: number) => (p <= 1 ? p : p >= 2 ? p + 1 : 1 + (p - 1) * 2);
export const dockToPager = (d: number) => (d <= 1 ? d : d >= 3 ? d - 1 : 1 + (d - 1) / 2);

/* The "me" sheet (everything that is not one of the four tabs) opens from the avatar on each screen. */
let sheetOpen = false;
const sheetSubs = new Set<() => void>();
const setSheet = (v: boolean) => { sheetOpen = v; sheetSubs.forEach((f) => f()); };
export const openMoreSheet = () => setSheet(true);
const useSheet = () => useSyncExternalStore((f) => { sheetSubs.add(f); return () => void sheetSubs.delete(f); }, () => sheetOpen, () => false);

type Notes = { unread: number; items: { id: string; title: Sentence; link: string | null; at: string; readAt: string | null }[] };
/** In-app notifications, kept fresh over the live socket. */
export function useNotes(ready: boolean) {
  const [notes, setNotes] = useState<Notes | null>(null);
  const load = useCallback(() => api<Notes>('/notifications').then(setNotes).catch(() => undefined), []);
  useEffect(() => { if (ready) load(); }, [ready, load]);
  useLive(ready ? ownerLiveQuery() : null, (e) => e.type === 'notification.new' && load());
  return { notes, reload: load };
}

/** The owner's round avatar (top right of each screen): opens the sheet; a red dot when notifications are unread. The look button sits just before it. */
export function MeButton({ name, size = 40, look = true }: { name?: string | null; size?: number; look?: boolean }) {
  const { t } = useI18n();
  const { me, business } = useSession();
  const { notes } = useNotes(!!(me && (business || me.impersonation)));
  const who = name || me?.user.name || business?.name || '';
  const avatar = (
    <button type="button" className="me-btn" style={{ width: size, height: size }} onClick={openMoreSheet} aria-label={who ? `${who} · ${t('nav.more')}` : t('nav.more')} data-testid="me-button">
      {(who.trim()[0] ?? '•').toUpperCase()}
      {!!notes?.unread && <span className="me-dot" data-testid="bell-dot" aria-label={t('bridge.notifications', { count: notes.unread })} />}
    </button>
  );
  if (!look) return avatar;
  return <span className="me-pair"><LookButton size={size} />{avatar}</span>;
}

const LOOK_ICONS: Record<ThemeKey, React.ReactNode> = {
  light: <><circle cx="12" cy="12" r="4" /><ellipse cx="12" cy="12" rx="9.5" ry="4" transform="rotate(-28 12 12)" /></>,
  liquid: <><path d="M12 3.5c3.5 4.2 6 7.6 6 10.6a6 6 0 0 1-12 0c0-3 2.5-6.4 6-10.6Z" /><path d="M9 14.5a3 3 0 0 0 3 3" /></>,
  space: <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" />,
};
/** Orbit (light), Liquid and Dark, in the order the owner sees them. */
const LOOKS: ThemeKey[] = ['light', 'liquid', 'space'];

/**
 * The look button, beside the owner's photo on every screen: shows the current look;
 * tap it, pick Orbit, Liquid or Dark, and the new look sweeps out from the button.
 * Saved to the business, so the computer and every phone match. Owners and managers only.
 */
export function LookButton({ size = 40 }: { size?: number }) {
  const { t } = useI18n();
  const toast = useToast();
  const { business } = useSession();
  const look = useLook();
  const [open, setOpen] = useState<{ top: number; right: number } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      const n = e.target as Node;
      if (!pop.current?.contains(n) && !btn.current?.contains(n)) setOpen(null);
    };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(null); btn.current?.focus(); } };
    const shut = () => setOpen(null);
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    window.addEventListener('resize', shut);
    window.addEventListener('scroll', shut, true);
    pop.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', esc);
      window.removeEventListener('resize', shut);
      window.removeEventListener('scroll', shut, true);
    };
  }, [open]);
  if (!business || business.role === 'staff') return null;
  const name = (k: ThemeKey) => t(`exp.theme.${k}`);
  const toggle = () => {
    if (open) return setOpen(null);
    const r = btn.current!.getBoundingClientRect();
    setOpen({ top: r.bottom + 10, right: Math.max(8, window.innerWidth - r.right - 4) });
  };
  const choose = (k: ThemeKey) => {
    setOpen(null);
    if (k === look) return;
    const prev = look;
    const r = btn.current?.getBoundingClientRect();
    const at = r ? { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 } : null;
    // The new look shows at once and sweeps in; it saves behind the animation.
    themeWipe(at, () => setLook(k));
    api('/experience/appearance', { method: 'PATCH', body: { theme: k } })
      .then(() => window.dispatchEvent(new Event('orbit:look')))
      .catch(() => {
        setLook(prev);
        toast.show({ title: t('look.failed') });
      });
  };
  const arrow = (e: React.KeyboardEvent, i: number) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const bs = pop.current?.querySelectorAll<HTMLButtonElement>('button');
    bs?.[(i + d + LOOKS.length) % LOOKS.length]?.focus();
  };
  return (
    <>
      <button ref={btn} type="button" className="look-btn" style={{ width: size, height: size }} onClick={toggle} aria-label={t('look.button', { look: name(look) })} aria-haspopup="true" aria-expanded={!!open} data-testid="look-button" data-look={look}>
        <svg width={Math.round(size * 0.55)} height={Math.round(size * 0.55)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{LOOK_ICONS[look]}</svg>
      </button>
      {open && createPortal(
        <div ref={pop} className={`look-pop look-pop-${look}`} role="radiogroup" aria-label={t('look.title')} style={{ top: open.top, right: open.right }} data-testid="look-pop">
          {LOOKS.map((k, i) => (
            <button key={k} type="button" role="radio" aria-checked={k === look} tabIndex={k === look ? 0 : -1} className={`look-opt ${k === look ? 'on' : ''}`} onClick={() => choose(k)} onKeyDown={(e) => arrow(e, i)} data-testid={`look-${k}`}>
              <span className={`look-sw look-sw-${k}`} aria-hidden />
              {name(k)}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}

/**
 * The app's navigation. Laptop: a grouped sidebar (icons only on narrower
 * laptops). Phone and tablet: the dock — a floating glass tab bar with the four
 * everyday places (Today, Inbox, Money, Crew) and, beside it, a round glass
 * "Ask Orbit" button. Tap a tab, or press anywhere on the bar and slide: the
 * glass bubble follows the finger (stretching with speed, the icon under it
 * growing) and springs onto the tab where you let go. While sliding, the page
 * gives way to a plain screen with only the big icon of the tab under the finger
 * in the middle; on release that page opens and the icon fades away. A page swipe
 * still drives the bubble (live).
 */
export function AppNav({ active, onSelect, business, badges = {}, whiteLabel = false, live = null, onLive, onAsk, asking = false }: {
  active: NavKey; onSelect?: (v: View) => void; business?: string; badges?: Partial<Record<NavKey, number>>; whiteLabel?: boolean;
  live?: number | null; onLive?: (pos: number | null) => void; onAsk?: () => void; asking?: boolean;
}) {
  const { t, ts } = useI18n();
  const router = useRouter();
  const { me, business: biz, signOut } = useSession();
  const more = useSheet();
  const setMore = setSheet;
  const go = (k: NavKey) => {
    setMore(false);
    if (k === 'chat') return router.push('/chat');
    if (k === 'posts') return router.push('/muse');
    if (onSelect) return onSelect(k as View);
    if (k === 'inbox') return router.push('/inbox');
    router.push(k === 'today' ? '/bridge' : `/bridge?view=${k}`);
  };
  const ask = () => (onAsk ? onAsk() : router.push('/bridge?ask=1'));
  useEffect(() => {
    if (!more) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMore(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [more]);
  useEffect(() => () => setSheet(false), []);
  const slots = DOCK_TABS.length;
  const activeSlot = isDock(active) ? DOCK_TABS.indexOf(active) : -1;
  const barRef = useRef<HTMLElement>(null);
  const bend = useRef<BendHandle>(null);
  const bendAt = (x: number) => { const r = barRef.current?.getBoundingClientRect(); if (r) bend.current?.press(Math.max(0, Math.min(r.width, x - r.left))); };
  const press = useRef<{ x0: number; moved: boolean; pos: number; at: number } | null>(null);
  const justDragged = useRef(false);
  const [drag, setDrag] = useState<{ pos: number; speed: number } | null>(null);
  // After letting go: the tab's icon fades out over the page it opened.
  const [landing, setLanding] = useState<NavKey | null>(null);
  const slotAt = (x: number) => {
    const r = barRef.current!.getBoundingClientRect();
    const inner = r.width - 12; // 6px padding each side
    return Math.max(0, Math.min(slots - 1, ((x - r.left - 6) / inner) * slots - 0.5));
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const p = press.current;
      if (!p) return;
      if (!p.moved && Math.abs(e.clientX - p.x0) < 8) return;
      p.moved = true;
      bendAt(e.clientX);
      const pos = slotAt(e.clientX);
      const now = performance.now();
      const speed = Math.abs(pos - p.pos) / Math.max(8, now - p.at) * 100;
      p.pos = pos;
      p.at = now;
      setDrag({ pos, speed });
    };
    const up = () => {
      const p = press.current;
      press.current = null;
      bend.current?.release();
      if (!p?.moved) return;
      justDragged.current = true;
      setTimeout(() => (justDragged.current = false), 0);
      setDrag(null);
      const i = Math.round(p.pos);
      setLanding(DOCK_TABS[i]);
      setTimeout(() => setLanding(null), 420);
      if (DOCK_TABS[i] !== active) go(DOCK_TABS[i]);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
  const onBarDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    press.current = { x0: e.clientX, moved: false, pos: Math.max(0, activeSlot), at: performance.now() };
    bendAt(e.clientX);
  };
  // The bubble follows the bar drag, else a page swipe, else the current tab.
  const pos = drag ? drag.pos : live == null ? null : pagerToDock(live);
  const lifted = pos != null;
  const pc = lifted ? Math.max(0, Math.min(slots - 1, pos!)) : activeSlot;
  const near = Math.round(pc);
  const mag = (i: number) => (lifted ? 1 + 0.24 * Math.max(0, 1 - Math.abs(i - pc)) : 1);
  const stretch = drag ? Math.min(drag.speed * 0.3, 0.38) : 0;
  const tap = (fn: () => void) => () => {
    if (!justDragged.current) fn();
  };

  // White-label businesses never see the Orbit name.
  const label = (k: NavKey) => (whiteLabel && k === 'learn' ? t('nav.learn_wl') : t(`nav.${k}`));
  const badge = (k: NavKey) => (badges[k] ? <span className="nav-badge" aria-label={t('nav.waiting', { count: badges[k]! })}>{badges[k]! > 99 ? '99+' : badges[k]}</span> : null);
  const moreItems = GROUPS.flatMap((g) => g.items.map((k) => ({ k, soon: !!g.soon }))).filter((x) => !isDock(x.k));
  const { notes, reload: reloadNotes } = useNotes(more && !!(me && (biz || me.impersonation)));
  useEffect(() => {
    if (more && notes?.unread) api('/notifications/read', { body: {} }).then(reloadNotes).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [more, notes?.unread]);
  const who = me?.user.name || '';
  const calm = useReducedMotion();
  // Phones: a glass panel from the left. Laptops: a small card under the avatar.
  const phone = typeof window !== 'undefined' && window.matchMedia('(max-width: 1023px)').matches;
  const away = calm ? { opacity: 0 } : phone ? { x: '-108%' } : { opacity: 0, y: -10 };
  const hour = new Date().getHours();
  const hello = t(hour < 12 ? 'menu.morning' : hour < 18 ? 'menu.afternoon' : 'menu.evening');

  return (
    <>
      <aside className="app-side" aria-label={t('nav.label')} data-testid="app-nav">
        <div className="side-brand">
          {whiteLabel ? (
            <span className="agent-dot a-orbit" aria-hidden>{(business ?? 'B')[0]?.toUpperCase()}</span>
          ) : (
            <div className="logo" aria-hidden><div className="ring" /><div className="core" /><div className="spin"><i /></div></div>
          )}
          <div className="side-name">
            <b>{whiteLabel ? (business || 'Workspace') : 'Orbit'}</b>
            {!whiteLabel && business && <span>{business}</span>}
          </div>
        </div>
        <nav className="side-groups">
          {GROUPS.map((g) => (
            <div key={g.label} className={`side-group ${g.soon ? 'soon' : ''}`}>
              <div className="side-label">{t(g.label)}</div>
              {g.items.map((k) => (
                <button key={k} className="side-item" aria-current={active === k ? 'page' : undefined} onClick={() => go(k)} title={label(k)} data-nav={k}>
                  <Icon k={k} />
                  <span className="side-text">{label(k)}</span>
                  {badge(k)}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="side-foot"><LanguagePicker compact /></div>
      </aside>

      {(drag || landing) && (
        <div className={`tab-stage ${drag ? '' : 'leaving'}`} data-testid="tab-stage" aria-hidden>
          <div key={drag ? DOCK_TABS[near] : landing!} className="tab-stage-mark">
            <Icon k={(drag ? DOCK_TABS[near] : landing!) as NavKey} size={64} />
            <span>{label((drag ? DOCK_TABS[near] : landing!) as NavKey)}</span>
          </div>
        </div>
      )}
      <div className="dock">
        <nav ref={barRef} className={`tabbar ${drag ? 'dragging' : ''} ${lifted ? 'lifted' : ''}`} aria-label={t('nav.label')} data-testid="tab-bar" onPointerDown={onBarDown}>
          <BendGlass ref={bend} />
          <span className="tab-pill-track" aria-hidden style={{ ['--slots' as string]: slots }}>
            <span
              className="tab-pill"
              style={{
                opacity: pc < 0 ? 0 : 1,
                transform: `translateX(${Math.max(0, pc) * 100}%) scale(${1 + stretch + (lifted ? 0.06 : 0)}, ${lifted ? 1.1 : 1})`,
                transition: lifted ? 'transform .14s ease-out, background .2s' : undefined,
              }}
            />
          </span>
          {DOCK_TABS.map((k, i) => (
            <button key={k} className={`tab ${near === i ? 'near' : ''}`} aria-current={active === k ? 'page' : undefined} onClick={tap(() => go(k))} data-nav={k}>
              <span className="tab-icon" style={{ transform: `scale(${mag(i)})` }}><Icon k={k} size={24} /></span>
              <span>{label(k)}</span>
              {badge(k)}
            </button>
          ))}
        </nav>
        <button type="button" className={`ask-btn ${asking ? 'on' : ''}`} aria-label={t('nav.ask')} aria-expanded={asking} onClick={ask} data-testid="ask-orbit">
          <svg width="25" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden><path d="M12 3.5a3 3 0 0 0-3 3V12a3 3 0 0 0 6 0V6.5a3 3 0 0 0-3-3ZM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" /></svg>
        </button>
      </div>

      <AnimatePresence>
      {more && (
        <motion.div key="more" className="more-sheet" role="dialog" aria-modal="true" aria-label={t('nav.more')} onClick={(e) => e.target === e.currentTarget && setMore(false)}
          initial={{ backgroundColor: 'rgba(20, 24, 40, 0)' }} animate={{ backgroundColor: 'rgba(20, 24, 40, 0.26)' }} exit={{ backgroundColor: 'rgba(20, 24, 40, 0)' }} transition={{ duration: 0.24 }}>
          <motion.div className="more-card" data-testid="more-card" initial={away} animate={{ x: 0, y: 0, opacity: 1 }} exit={away}
            transition={calm ? { duration: 0.15 } : { type: 'spring', stiffness: 380, damping: 36, mass: 0.9 }}
            drag={phone && !calm ? 'x' : false} dragDirectionLock dragConstraints={{ left: 0, right: 0 }} dragElastic={{ left: 0.9, right: 0.04 }}
            onDragEnd={(_, i) => { if (i.offset.x < -70 || i.velocity.x < -450) setMore(false); }}>
            <div className="more-hello"><span>{hello}</span>{who && <b>{who.split(' ')[0]}</b>}</div>
            <div className="more-me">
              <button type="button" className="more-acct" onClick={() => { setMore(false); router.push('/account'); }} data-testid="open-account">
                <span className="me-btn" aria-hidden style={{ width: 44, height: 44 }}>{(who.trim()[0] ?? '•').toUpperCase()}</span>
                <span className="more-who"><b>{biz?.name ?? who}</b><span>{t('account.title')} ›</span></span>
              </button>
              <button className="more-out" onClick={signOut}>{t('bridge.sign_out')}</button>
            </div>
            <div className="more-grid">
              {moreItems.map(({ k, soon }) => (
                <button key={k} className={`more-item ${soon ? 'soon' : ''}`} aria-current={active === k ? 'page' : undefined} onClick={() => go(k)} data-nav={k}>
                  <Icon k={k} />
                  <span>{label(k)}</span>
                  {badge(k)}
                  {soon && <small>{t('nav.soon')}</small>}
                </button>
              ))}
            </div>
            <div className="more-notes" data-testid="notes">
              <div className="more-h">{t('bridge.notifications_title')}</div>
              {!notes?.items.length && <p className="more-empty">{t('bridge.no_notifications')}</p>}
              {notes?.items.slice(0, 6).map((n) => (
                <a key={n.id} href={n.link ?? '#'} className={`more-row ${n.readAt ? '' : 'unread'}`}>
                  <span>{ts(n.title)}</span>
                  <small>{timeAgo(n.at, t)}</small>
                </a>
              ))}
            </div>
            <div className="more-foot"><span>{t('common.language')}</span><LanguagePicker compact /></div>
          </motion.div>
        </motion.div>
      )}
      </AnimatePresence>
    </>
  );
}
