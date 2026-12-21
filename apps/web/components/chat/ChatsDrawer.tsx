'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import type { BridgeData } from '@/lib/bridge-types';
import { AGENT_COLOR } from '@/components/bridge/Liquid';
import { openMoreSheet } from '@/components/AppNav';
import { timeAgo } from '@/components/bridge/Feed';
import { AnimatePresence, motion, SPRING } from '@/components/motion/Kit';
import { lastStored } from './ChatsList';

const Ico = ({ d }: { d: string }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg>
);
const HOME = 'M3 11.5 12 4l9 7.5M5.5 9.5V20h13V9.5';
const PC = 'M3 5h18v11H3zM8 20h8M12 16v4';
const MORE = 'M5 12h.01M12 12h.01M19 12h.01';

/**
 * The side drawer on the phone's Chats home: who you are and your plan, the
 * places you go most, your Crew (with Rename), and the chats you had last.
 * Slides in from the left; swipe it back, tap outside or press Escape to close.
 */
export function ChatsDrawer({ open, onClose, data, bizId, orbitName }: { open: boolean; onClose: () => void; data: BridgeData | null; bizId: string | null; orbitName: string }) {
  const { t } = useI18n();
  const { me, business } = useSession();
  const first = useRef<HTMLAnchorElement>(null);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', key);
    const id = setTimeout(() => first.current?.focus(), 60);
    return () => {
      window.removeEventListener('keydown', key);
      clearTimeout(id);
    };
  }, [open, onClose]);

  const crew = useMemo(() => {
    if (!data) return [];
    return [{ agent: 'orbit', name: orbitName, working: data.crew.some((c) => c.working) }, ...data.crew.filter((c) => c.agent !== 'orbit' && c.enabled)];
  }, [data, orbitName]);

  const recents = useMemo(() => {
    if (!open || !bizId) return [];
    return crew
      .map((c) => ({ ...c, last: lastStored(bizId, c.agent) }))
      .filter((c) => c.last?.at)
      .sort((a, b) => (b.last!.at! > a.last!.at! ? 1 : -1))
      .slice(0, 4);
  }, [open, bizId, crew]);

  const who = me?.user.name || data?.owner.firstName || business?.name || '';
  const plan = data?.experience?.plan.name;

  if (!mounted) return null;
  // On the page itself, so it sits above the tab bar (the list below has its own layer).
  return createPortal(
    <AnimatePresence>
      {open && (
        <>
          <motion.div key="scrim" className="cd-scrim" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} />
          <motion.aside
            key="drawer"
            className="cd-drawer"
            role="dialog"
            aria-modal="true"
            aria-label={t('crewchat.drawer.label')}
            data-testid="chats-drawer"
            initial={{ x: '-104%' }}
            animate={{ x: 0 }}
            exit={{ x: '-104%' }}
            transition={SPRING}
            drag="x"
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={{ left: 0.7, right: 0 }}
            onDragEnd={(_, i) => { if (i.offset.x < -80 || i.velocity.x < -400) onClose(); }}
          >
            <div className="cd-me">
              <span className="cd-av">{(who.trim()[0] ?? '•').toUpperCase()}</span>
              <span className="cd-who">
                <b>{who}</b>
                <small>{business?.name}{plan && <em className="cd-plan">{plan}</em>}</small>
              </span>
            </div>

            <nav className="cd-nav">
              <Link ref={first} href="/bridge" className="cd-item" onClick={onClose}><Ico d={HOME} />{t('crewchat.drawer.home')}</Link>
              <Link href="/devices" className="cd-item" onClick={onClose} data-testid="drawer-devices"><Ico d={PC} />{t('link.devices.title')}</Link>
              <button className="cd-item" onClick={() => { onClose(); setTimeout(openMoreSheet, 280); }}><Ico d={MORE} />{t('crewchat.drawer.more')}</button>
            </nav>

            <div className="cd-sec">
              <div className="cd-h"><span>{t('crewchat.drawer.crew')}</span><Link href="/chat/crew" className="cd-rename" onClick={onClose} data-testid="drawer-rename">{t('crewchat.drawer.rename')}</Link></div>
              {crew.map((c) => (
                <Link key={c.agent} href={`/chat?agent=${c.agent}`} className="cd-crew" onClick={onClose}>
                  <i style={{ background: AGENT_COLOR[c.agent] ?? '#0A64FF' }}>{c.name[0]?.toUpperCase()}{c.working && <s aria-hidden />}</i>
                  <span><b>{c.name}</b><small>{t(`chats.role.${c.agent}`)}</small></span>
                </Link>
              ))}
            </div>

            {recents.length > 0 && (
              <div className="cd-sec">
                <div className="cd-h"><span>{t('crewchat.drawer.recent')}</span></div>
                {recents.map((r) => (
                  <Link key={r.agent} href={`/chat?agent=${r.agent}`} className="cd-recent" onClick={onClose}>
                    <b>{r.name}<small>{timeAgo(r.last!.at!, t)}</small></b>
                    <span>{r.last!.mine ? `${t('crewchat.drawer.you')}: ` : ''}{r.last!.text}</span>
                  </Link>
                ))}
              </div>
            )}
          </motion.aside>
        </>
      )}
    </AnimatePresence>,
    document.body,
  );
}
