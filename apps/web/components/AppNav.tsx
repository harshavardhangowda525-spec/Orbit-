'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useLive, ownerLiveQuery } from '@/lib/live';
import { timeAgo } from '@/components/bridge/Feed';
import type { Sentence, ThemeKey } from '@orbit/shared';
import { setLook, useLook } from '@/lib/sky';
import { themeWipe, useToast } from '@/components/motion/Kit';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { BendGlass, type BendHandle } from '@/components/premium/BendGlass';
import { Ic, List, Person, Round, Row, Sec } from '@/components/ui/Ui';
import { CommandBar, toggleAsk, useAskOpen } from '@/components/CommandBar';
import './app-nav.css';
import type { View } from '@/lib/bridge-types';
import { Logo } from '@/components/ui/Logo';

export type NavKey = View | 'inbox' | 'chat' | 'posts' | 'dex' | 'computer' | 'account';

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
  look: <><path d="M12 3.5c3.5 4.2 6 7.6 6 10.6a6 6 0 0 1-12 0c0-3 2.5-6.4 6-10.6Z" /><path d="M9 14.5a3 3 0 0 0 3 3" /></>,
  computer: <><rect x="3.5" y="5" width="17" height="11" rx="2" /><path d="M9 20h6M12 16v4" /></>,
  dex: <><rect x="3.5" y="5" width="17" height="11" rx="2" /><path d="M2.5 19.5h19M10 8l5.200 2.100-2.200.700-.800 2.200z" /></>,
  account: <><circle cx="12" cy="8" r="3.6" /><path d="M5 20c1-4 3.6-6 7-6s6 2 7 6" /></>,
  learn: <><circle cx="12" cy="12" r="9" /><path d="M10 8.5v7l5.5-3.5z" /></>,
};

export function Icon({ k, size = 22 }: { k: NavKey; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={size === 24 ? 1.9 : 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[k]}
    </svg>
  );
}

/** The side menu on a laptop: the five everyday places, then Customers and Shop. */
const SIDE: { label?: string; items: NavKey[] }[] = [
  { items: ['today', 'inbox', 'chat', 'money', 'crew'] },
  { label: 'nav.group.cust', items: ['people', 'posts', 'grow'] },
  { label: 'nav.group.shop', items: ['details', 'team', 'dex', 'powers', 'plan'] },
];
/** The Menu on a phone: everything that is not in the tab bar. */
const MENU: { label: string; items: NavKey[] }[] = [
  { label: 'nav.group.cust', items: ['people', 'posts', 'grow'] },
  { label: 'nav.group.shop', items: ['details', 'team', 'dex', 'powers', 'plan'] },
  { label: 'nav.group.app', items: ['alerts', 'look', 'computer', 'learn'] },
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
export const openMoreSheet = () => {
  if (sheetOpen) return;
  // A step of its own, so the phone's Back button closes the Menu instead of leaving the page.
  window.history.pushState({ orbitMenuOpen: true }, '', window.location.href);
  setSheet(true);
};
const closeMoreSheet = () => ((window.history.state as { orbitMenuOpen?: boolean } | null)?.orbitMenuOpen ? window.history.back() : setSheet(false));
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
export function MeButton({ name, size = 44, look = true }: { name?: string | null; size?: number; look?: boolean }) {
  const { t } = useI18n();
  const { me, business } = useSession();
  const { notes } = useNotes(!!(me && (business || me.impersonation)));
  const who = name || me?.user.name || business?.name || '';
  const avatar = (
    <button type="button" className="me-btn" style={{ width: size, height: size, fontSize: Math.round(size * 0.39) }} onClick={openMoreSheet} aria-label={who ? `${who} · ${t('nav.more')}` : t('nav.more')} data-testid="me-button">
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
export function LookButton({ size = 44 }: { size?: number }) {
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
        <svg width={Math.round(size * 0.48)} height={Math.round(size * 0.48)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{LOOK_ICONS[look]}</svg>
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
 * The app's navigation. Laptop: a grouped side menu. Phone and tablet: the dock — a floating glass tab bar with the five
 * everyday places (Today, Inbox, Chat, Money, Crew) and, beside it, a round
 * "Ask Orbit" button. Tap a tab, or press anywhere on the bar and slide: the
 * glass bubble follows the finger (stretching with speed, the icon under it
 * growing) and springs onto the tab where you let go. While sliding, the page
 * gives way to a plain screen with only the big icon of the tab under the finger
 * in the middle; on release that page opens and the icon fades away. A page swipe
 * still drives the bubble (live).
 */
export function AppNav({ active, onSelect, business, badges = {}, whiteLabel = false, live = null, onLive, onAsk, asking = false, noAsk = false, noDock = false }: {
  active: NavKey; onSelect?: (v: View, fromMenu?: boolean) => void; business?: string; badges?: Partial<Record<NavKey, number>>; whiteLabel?: boolean;
  live?: number | null; onLive?: (pos: number | null) => void; onAsk?: () => void; asking?: boolean;
  /** noAsk: a screen with its own reply box; noDock: a full-screen thread (no tab bar on a phone). */
  noAsk?: boolean; noDock?: boolean;
}) {
  const { t, ts } = useI18n();
  const router = useRouter();
  const { me, business: biz } = useSession();
  const more = useSheet();
  const setMore = setSheet;
  const go = (k: NavKey) => {
    // The open Menu is a step in the phone's history; the page chosen from it takes that step's place.
    const menu = more;
    setMore(false);
    const open = (url: string) => (menu ? router.replace(url) : router.push(url));
    if (k === 'chat') return open('/chat');
    if (k === 'posts') return open('/muse');
    if (k === 'dex') return open('/dex');
    if (k === 'computer') return open('/devices');
    if (onSelect) return onSelect(k as View, menu);
    open(k === 'inbox' ? '/inbox' : k === 'today' ? '/bridge' : `/bridge?view=${k}`);
  };
  // Pages outside the Bridge bring their own Ask Orbit, so the mic works on every screen.
  const own = !onAsk && !noAsk;
  const askingNow = useAskOpen();
  const ask = () => (onAsk ? onAsk() : toggleAsk());
  useEffect(() => {
    if (!more) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && closeMoreSheet();
    const popped = () => setSheet(false);
    window.addEventListener('keydown', esc);
    window.addEventListener('popstate', popped);
    return () => {
      window.removeEventListener('keydown', esc);
      window.removeEventListener('popstate', popped);
    };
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
    const inner = r.width - 8; // 4px padding each side
    return Math.max(0, Math.min(slots - 1, ((x - r.left - 4) / inner) * slots - 0.5));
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
  const { notes, reload: reloadNotes } = useNotes(!!(me && (biz || me.impersonation)));
  useEffect(() => {
    if (more && notes?.unread) api('/notifications/read', { body: {} }).then(reloadNotes).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [more, notes?.unread]);
  const who = me?.user.name || '';
  const calm = useReducedMotion();
  // A business with its own brand does not open with Orbit's logo film.
  useEffect(() => { try { if (whiteLabel) localStorage.setItem('orbit:own-brand', '1'); else if (biz) localStorage.removeItem('orbit:own-brand'); } catch { /* private window */ } }, [whiteLabel, biz]);
  const planName = usePlanName(!!biz);
  return (
    <>
      <aside className="app-side" aria-label={t('nav.label')} data-testid="app-nav">
        <div className="side-brand">
          {whiteLabel ? <Person name={business || biz?.name} size={26} /> : (
            <Logo />
          )}
          <b>{whiteLabel ? (business || biz?.name || '') : 'Orbit'}</b>
        </div>
        <nav className="side-groups">
          {SIDE.map((g) => (
            <div key={g.label ?? 'main'}>
              {g.label && <div className="side-label">{t(g.label)}</div>}
              {g.items.map((k) => (
                <button key={k} type="button" className="side-item" aria-current={active === k || (k === 'team' && active === 'alerts') ? 'page' : undefined} onClick={() => go(k)} data-nav={k}>
                  <Icon k={k} size={21} />
                  <span className="side-text">{k === 'team' ? t('nav.team_alerts') : label(k)}</span>
                  {badge(k)}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <button type="button" className="side-acct" onClick={() => router.push('/account')} data-testid="side-account">
          <Me name={who} size={36} />
          <span className="side-acct-tx"><b>{biz?.name ?? business ?? who}</b>{planName && <span>{t('menu.plan_only', { plan: planName })}</span>}</span>
          {!!notes?.unread && <span className="nav-badge" aria-label={t('bridge.notifications', { count: notes.unread })}>{notes.unread}</span>}
        </button>
      </aside>

      {(drag || landing) && (
        <div className={`tab-stage ${drag ? '' : 'leaving'}`} data-testid="tab-stage" aria-hidden>
          <div key={drag ? DOCK_TABS[near] : landing!} className="tab-stage-mark">
            <Icon k={(drag ? DOCK_TABS[near] : landing!) as NavKey} size={64} />
            <span>{label((drag ? DOCK_TABS[near] : landing!) as NavKey)}</span>
          </div>
        </div>
      )}
      {!noDock && <div className="dock">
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
        <button type="button" className={`ask-btn ${asking || askingNow ? 'on' : ''}`} aria-label={t('nav.ask')} aria-expanded={asking || askingNow} onClick={ask} data-testid="ask-orbit">
          <Ic n="mic" size={26} />
        </button>
      </div>}
      {own && <CommandBar suggestions={['suggest.how_today', 'suggest.tomorrow_bookings', 'suggest.who_unpaid']} onDone={() => undefined} running={false} whiteLabel={whiteLabel}
        onOpen={(screen, id) => router.push(screen === 'conversation' && id ? `/inbox/${id}` : screen === 'today' ? '/bridge' : screen === 'inbox' ? '/inbox' : `/bridge?view=${screen}`)} />}

      <AnimatePresence>
      {more && (
        <motion.div key="more" className="more-sheet" role="dialog" aria-modal="true" aria-label={t('nav.menu')} data-noswipe
          initial={calm ? { opacity: 0 } : { x: '100%' }} animate={{ x: 0, opacity: 1 }} exit={calm ? { opacity: 0 } : { x: '100%' }} transition={calm ? { duration: 0.15 } : { type: 'spring', stiffness: 380, damping: 38, mass: 0.9 }}>
          <div className="more-card u-page" data-testid="more-card">
            <header className="u-top">
              <div><h1>{t('nav.menu')}</h1></div>
              <Round n="x" label={t('common.close')} onClick={closeMoreSheet} />
            </header>
            <List>
              <Row lead={<Me name={who} size={48} />} t={biz?.name ?? who} sub={planName ? (who ? t('menu.plan', { name: who.split(' ')[0]!, plan: planName }) : t('menu.plan_only', { plan: planName })) : who} onClick={() => { setMore(false); router.replace('/account'); }} data-testid="open-account" />
            </List>
            {!!notes?.items.length && (
              <Sec title={t('menu.latest')} data-testid="notes">
                <List>
                  {notes.items.slice(0, 3).map((n) => <Row key={n.id} plain t={ts(n.title)} when={timeAgo(n.at, t)} onClick={() => { setMore(false); router.replace(n.link || '/bridge'); }} go={false} className={n.readAt ? '' : 'unread'} />)}
                </List>
              </Sec>
            )}
            {MENU.map((g) => (
              <Sec key={g.label} title={t(g.label)}>
                <List>
                  {g.items.map((k) => <Row key={k} className="more-item" lead={<span className="more-ic"><Icon k={k} size={24} /></span>} t={label(k)} end={badge(k)} onClick={() => go(k)} data-nav={k} />)}
                </List>
              </Sec>
            ))}
          </div>
        </motion.div>
      )}
      </AnimatePresence>
    </>
  );
}

/** The owner's own avatar, always the same warm colour. */
export const Me = ({ name, size = 44 }: { name?: string | null; size?: number }) => <span className="u-av me-face" aria-hidden style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}>{(name?.trim()[0] ?? '•').toUpperCase()}</span>;

/** The plan's name, for the account rows. */
export function usePlanName(ready: boolean) {
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (ready) api<{ plan: { name: string } }>('/billing').then((b) => setName(b.plan.name)).catch(() => undefined);
  }, [ready]);
  return name;
}
