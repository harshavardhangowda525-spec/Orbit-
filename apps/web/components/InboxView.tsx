'use client';

import Link from 'next/link';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useLive, ownerLiveQuery } from '@/lib/live';
import { timeAgo } from '@/lib/time';
import { usePhone } from '@/lib/use-phone';
import { Find, List, Note, Page, Person, Sec, Seg as Tabs } from '@/components/ui/Ui';
import { TopHead } from '@/components/ui/Head';
import { Thread } from '@/components/inbox/Thread';
import './inbox/inbox.css';
import { AnimatePresence, Collapse, haptic, useToast } from '@/components/motion/Kit';

interface Row {
  id: string; channel: string; status: string; handledBy: string; lastMessageAt: string | null; customer: string | null; preview: string | null; isLead?: boolean;
}
const SEGS = ['all', 'waiting', 'leads'] as const;
type Seg = (typeof SEGS)[number];
/**
 * The Inbox: every channel in one list, the people waiting for you first. Swipe a
 * conversation right to mark it done, left for Done and Reply; tap to open it. On a
 * laptop the open conversation sits beside the list.
 */
export function InboxView({ owner, selected }: { owner?: string | null; selected?: string }) {
  const phone = usePhone();
  const [q, setQ] = useState('');
  const { t } = useI18n();
  const router = useRouter();
  const [seg, setSeg] = useState<Seg>('all');
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => {
    api<Row[]>('/inbox').then((r) => { setRows(r); setError(null); }).catch((e) => setError((e as ApiError).message));
  }, []);
  useEffect(load, [load]);
  useLive(ownerLiveQuery(), (e) => (e.type === 'message.new' || e.type === 'conversation.updated') && load());

  const waiting = (rows ?? []).filter((r) => r.status === 'waiting_staff');
  const leads = (rows ?? []).filter((r) => r.isLead && r.status !== 'closed');
  const find = q.trim().toLowerCase();
  const shown = (seg === 'waiting' ? waiting : seg === 'leads' ? leads : rows ?? []).filter((r) => !find || `${r.customer ?? ''} ${r.preview ?? ''}`.toLowerCase().includes(find));
  const toast = useToast();
  const done = async (id: string) => {
    const who = rows?.find((r) => r.id === id)?.customer;
    toast.show({ title: t('motion.chat_done'), sub: who ?? undefined, color: '#1e9e5a', initial: '✓' });
    setRows((rs) => (rs ?? []).map((r) => (r.id === id ? { ...r, status: 'closed' } : r)));
    try {
      await api(`/inbox/${id}/close`, { body: {} });
    } catch (e) {
      setError((e as ApiError).message);
    }
    load();
  };
  const groups = ([
    ['inbox.group.waiting', shown.filter((r) => r.status === 'waiting_staff')],
    ['inbox.group.aria', shown.filter((r) => r.status !== 'waiting_staff' && r.status !== 'closed' && r.handledBy === 'aria')],
    ['inbox.group.you', shown.filter((r) => r.status !== 'waiting_staff' && r.status !== 'closed' && r.handledBy !== 'aria')],
    ['inbox.group.done', shown.filter((r) => r.status === 'closed')],
  ] as [string, Row[]][]).filter(([, list]) => list.length);
  const current = selected ?? (phone ? undefined : groups[0]?.[1][0]?.id);

  const list = (
    <div className="ib-side">
      <div className="u-stack">
        <Find label={t('inbox.search')} value={q} onChange={setQ} />
        <Tabs label={t('inbox.filters')} value={seg} onChange={setSeg} attr="data-seg" items={[
          { k: 'all', label: t('inbox.filter.all') },
          { k: 'waiting', label: waiting.length ? `${t('inbox.seg.waiting')} ${waiting.length}` : t('inbox.seg.waiting') },
          { k: 'leads', label: t('inbox.seg.leads') },
        ]} />
      </div>
      {error && <p className="u-err">{error}</p>}
      {rows && shown.length === 0 && <List><div className="u-empty">{q ? t('inbox.none_found') : t('inbox.empty')}</div></List>}
      <div className="u-col" data-testid="inbox-list">
        {groups.map(([k, items]) => (
          <Sec key={k} title={t(k)}>
            <ul className="u-list">
              <AnimatePresence initial={false}>
                {items.map((c) => <SwipeRow key={c.id} row={c} on={c.id === current} onOpen={() => router.push(`/inbox/${c.id}`)} onDone={() => done(c.id)} />)}
              </AnimatePresence>
            </ul>
          </Sec>
        ))}
      </div>
      {!rows && !error && <div className="u-sk" style={{ height: 220 }} aria-busy="true" />}
    </div>
  );
  return (
    <Page data-testid="inbox">
      <TopHead title={t('nav.inbox')} owner={owner} />
      {phone ? list : <div className="u-panes">{list}{current ? <Thread key={current} id={current} phone={false} /> : <div className="u-convo empty">{rows && t('inbox.empty')}</div>}</div>}
    </Page>
  );
}

/** A conversation row: swipe left to show Done and Reply (152px), tap to open. */
function SwipeRow({ row: c, on, onOpen, onDone }: { row: Row; on: boolean; onOpen: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [dx, setDx] = useState(0);
  const [open, setOpen] = useState(false);
  const g = useRef<{ x: number; y: number; base: number; axis: 'x' | 'y' | null } | null>(null);
  const moved = useRef(false);
  const armed = useRef(false);
  const W = 152;
  const R = 110;
  const onDown = (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    g.current = { x: e.clientX, y: e.clientY, base: open ? -W : 0, axis: null };
    moved.current = false;
  };
  const onMove = (e: React.PointerEvent) => {
    const s = g.current;
    if (!s) return;
    const mx = e.clientX - s.x, my = e.clientY - s.y;
    if (!s.axis) {
      if (Math.abs(mx) < 8 && Math.abs(my) < 8) return;
      s.axis = Math.abs(mx) > Math.abs(my) ? 'x' : 'y';
      if (s.axis === 'x') (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    }
    if (s.axis !== 'x') return;
    moved.current = true;
    let v = s.base + mx;
    // Rubber band past each edge: right pulls to Done, left reveals Done and Reply.
    if (v > R) v = R + (v - R) / 4;
    if (v < -W) v = -W + (v + W) / 4;
    if ((v > R * 0.8) !== armed.current) { armed.current = v > R * 0.8; haptic(armed.current ? 10 : 4); }
    setDx(v);
  };
  const onUp = () => {
    const s = g.current;
    g.current = null;
    if (!s || s.axis !== 'x') return;
    if (dx > R * 0.8 && c.status !== 'closed') {
      armed.current = false;
      setOpen(false);
      setDx(0);
      onDone();
      return;
    }
    armed.current = false;
    const isOpen = dx < -W / 2;
    setOpen(isOpen);
    setDx(0);
  };
  const x = g.current?.axis === 'x' ? dx : open ? -W : 0;
  const waiting = c.status === 'waiting_staff';
  return (
    <Collapse as="li" className={`ib-row ${open ? 'open' : ''}`} data-status={c.status}>
      <div className={`ib-right ${x > R * 0.8 ? 'armed' : ''}`} aria-hidden style={{ visibility: x > 0 ? 'visible' : 'hidden' }}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        <span>{t('inbox.swipe.done')}</span>
      </div>
      <div className="ib-acts" aria-hidden={!open} style={{ visibility: x < 0 ? 'visible' : 'hidden' }}>
        <button className="done" onClick={() => { setOpen(false); onDone(); }} tabIndex={open ? 0 : -1}>{t('inbox.swipe.done')}</button>
        <button className="reply" onClick={onOpen} tabIndex={open ? 0 : -1}>{t('inbox.swipe.reply')}</button>
      </div>
      <Link
        href={`/inbox/${c.id}`}
        draggable={false}
        className={`u-row sub clip ib-front ${on ? 'on' : ''}`}
        aria-current={on ? 'true' : undefined}
        style={{ transform: `translateX(${x}px)`, transition: g.current?.axis === 'x' ? 'none' : undefined }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onClick={(e) => { if (moved.current || open) { e.preventDefault(); if (!moved.current) setOpen(false); } }}
      >
        <Person name={c.customer ?? t('details.visitor')} size={44} />
        <span className="u-row-in">
          <span className="u-row-tx">
            <span className="u-row-t"><span style={{ minWidth: 0 }}>{c.customer ?? t('details.visitor')}</span>{c.lastMessageAt && <Note tone={waiting ? 'attn' : ''}>{timeAgo(c.lastMessageAt, t)}</Note>}</span>
            <span className="u-row-s">{c.preview ?? ''}</span>
          </span>
        </span>
      </Link>
    </Collapse>
  );
}
