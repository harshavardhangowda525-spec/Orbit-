'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n';
import { LanguagePicker } from '@/components/LanguagePicker';
import './app-nav.css';
import type { View } from '@/lib/bridge-types';

export type NavKey = View | 'inbox' | 'chat';

const ICONS: Record<NavKey, React.ReactNode> = {
  today: <path d="M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10" />,
  chat: <><path d="M4.5 18.5V7a3 3 0 0 1 3-3h9a3 3 0 0 1 3 3v6.5a3 3 0 0 1-3 3H9z" /><circle cx="9.5" cy="10.3" r=".9" fill="currentColor" /><circle cx="14.5" cy="10.3" r=".9" fill="currentColor" /></>,
  inbox: <path d="M4 13.5 6.5 5h11L20 13.5M4 13.5V19h16v-5.5M4 13.5h4.5l1.5 2.5h4l1.5-2.5H20" />,
  people: <><circle cx="9" cy="9" r="3.2" /><path d="M3.5 19c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5" /><circle cx="17" cy="9.5" r="2.4" /><path d="M16 14.6c2.3.1 3.9 1.5 4.5 4.4" /></>,
  money: <><rect x="3" y="6" width="18" height="12" rx="2.5" /><circle cx="12" cy="12" r="2.6" /><path d="M6.5 9.5v5M17.5 9.5v5" /></>,
  crew: <><circle cx="12" cy="12" r="2.6" /><circle cx="12" cy="12" r="8" strokeDasharray="2.5 3" /><circle cx="19.5" cy="9" r="1.6" fill="currentColor" /><circle cx="5.5" cy="15.5" r="1.6" fill="currentColor" /></>,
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

function Icon({ k }: { k: NavKey }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {ICONS[k]}
    </svg>
  );
}

const GROUPS: { label: string; items: NavKey[]; soon?: boolean }[] = [
  { label: 'nav.group.home', items: ['today', 'chat', 'inbox'] },
  { label: 'nav.group.customers', items: ['people', 'money', 'grow'] },
  { label: 'nav.group.team', items: ['crew', 'team'] },
  { label: 'nav.group.setup', items: ['details', 'powers', 'plan', 'alerts', 'learn'] },
  { label: 'nav.group.soon', items: ['tomorrow', 'rewind'], soon: true },
];
const PHONE_TABS: NavKey[] = ['today', 'chat', 'inbox', 'money'];

/**
 * The app's navigation. Laptop: a grouped sidebar (icons only on narrower
 * laptops). Phone and tablet: a floating glass tab bar with the four everyday
 * places and "More" for the rest. Tap a tab, or press anywhere on the bar and
 * slide: the glass bubble follows the finger (stretching with speed, the icon
 * under it growing) and springs onto the tab where you let go.
 * The Inbox and Today show what is waiting.
 */
export function AppNav({ active, onSelect, business, badges = {}, whiteLabel = false }: { active: NavKey; onSelect?: (v: View) => void; business?: string; badges?: Partial<Record<NavKey, number>>; whiteLabel?: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [more, setMore] = useState(false);
  const go = (k: NavKey) => {
    setMore(false);
    if (k === 'inbox') return router.push('/inbox');
    if (k === 'chat') return router.push('/chat');
    if (onSelect) onSelect(k as View);
    else router.push(k === 'today' ? '/bridge' : `/bridge?view=${k}`);
  };
  useEffect(() => {
    if (!more) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMore(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [more]);
  // Sliding the tab bar. Slots: the four tabs, then More.
  const slots = PHONE_TABS.length + 1;
  const activeSlot = PHONE_TABS.includes(active) ? PHONE_TABS.indexOf(active) : PHONE_TABS.length;
  const barRef = useRef<HTMLElement>(null);
  const press = useRef<{ x0: number; moved: boolean; pos: number; at: number } | null>(null);
  const justDragged = useRef(false);
  const [drag, setDrag] = useState<{ pos: number; speed: number } | null>(null);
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
      if (!p?.moved) return;
      justDragged.current = true;
      setTimeout(() => (justDragged.current = false), 0);
      setDrag(null);
      const i = Math.round(p.pos);
      if (i >= PHONE_TABS.length) setMore(true);
      else if (PHONE_TABS[i] !== active) go(PHONE_TABS[i]);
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
    press.current = { x0: e.clientX, moved: false, pos: activeSlot, at: performance.now() };
  };
  const pillPos = drag ? drag.pos : activeSlot;
  const near = drag ? Math.round(drag.pos) : activeSlot;
  const mag = (i: number) => (drag ? 1 + 0.24 * Math.max(0, 1 - Math.abs(i - drag.pos)) : 1);
  const tap = (fn: () => void) => () => {
    if (!justDragged.current) fn();
  };

  // White-label businesses never see the Orbit name.
  const label = (k: NavKey) => (whiteLabel && k === 'learn' ? t('nav.learn_wl') : t(`nav.${k}`));
  const badge = (k: NavKey) => (badges[k] ? <span className="nav-badge" aria-label={t('nav.waiting', { count: badges[k]! })}>{badges[k]! > 99 ? '99+' : badges[k]}</span> : null);
  const moreItems = GROUPS.flatMap((g) => g.items.map((k) => ({ k, soon: !!g.soon }))).filter((x) => !PHONE_TABS.includes(x.k));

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

      <nav ref={barRef} className={`tabbar ${drag ? 'dragging' : ''}`} aria-label={t('nav.label')} data-testid="tab-bar" onPointerDown={onBarDown}>
        <span
          className="tab-pill"
          aria-hidden
          style={{ transform: `translateX(${pillPos * 100}%) scale(${drag ? 1 + Math.min(drag.speed * 0.3, 0.38) : 1}, ${drag ? 1.1 : 1})` }}
        />
        {PHONE_TABS.map((k, i) => (
          <button key={k} className={`tab ${near === i ? 'near' : ''}`} aria-current={active === k ? 'page' : undefined} onClick={tap(() => go(k))} data-nav={k}>
            <span className="tab-icon" style={{ transform: `scale(${mag(i)})` }}><Icon k={k} />{badge(k)}</span>
            <span>{label(k)}</span>
          </button>
        ))}
        <button className={`tab ${near === PHONE_TABS.length ? 'near' : ''}`} aria-expanded={more} aria-current={!PHONE_TABS.includes(active) ? 'page' : undefined} onClick={tap(() => setMore(!more))} data-nav="more">
          <span className="tab-icon" style={{ transform: `scale(${mag(PHONE_TABS.length)})` }}>
            <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
          </span>
          <span>{t('nav.more')}</span>
        </button>
      </nav>

      {more && (
        <div className="more-sheet" role="dialog" aria-label={t('nav.more')} onClick={(e) => e.target === e.currentTarget && setMore(false)}>
          <div className="more-card">
            <div className="more-grab" aria-hidden />
            <div className="more-grid">
              {moreItems.map(({ k, soon }) => (
                <button key={k} className={`more-item ${soon ? 'soon' : ''}`} aria-current={active === k ? 'page' : undefined} onClick={() => go(k)} data-nav={k}>
                  <Icon k={k} />
                  <span>{label(k)}</span>
                  {soon && <small>{t('nav.soon')}</small>}
                </button>
              ))}
            </div>
            <div className="more-foot"><span className="small muted">{t('common.language')}</span><LanguagePicker compact /></div>
          </div>
        </div>
      )}
    </>
  );
}
