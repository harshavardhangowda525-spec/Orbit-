'use client';

import Link from 'next/link';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useLive, ownerLiveQuery } from '@/lib/live';
import { timeAgo } from '@/components/bridge/Feed';

interface Row {
  id: string; channel: string; status: string; handledBy: string; lastMessageAt: string | null; customer: string | null; preview: string | null; isLead?: boolean;
}
const SEGS = ['all', 'waiting', 'leads'] as const;
type Seg = (typeof SEGS)[number];
const TINTS: [string, string][] = [['#E1ECFF', '#0A64FF'], ['#FFE8DA', '#D9480F'], ['#DDF5E8', '#1E9E5A'], ['#EEE6FF', '#6B3FD9'], ['#E4E5EB', '#3C3C43']];
const initials = (name: string | null) => (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
const tint = (id: string) => TINTS[[...id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % TINTS.length];

/**
 * The Inbox: every channel in one list. All / Waiting / Leads at the top.
 * Swipe a conversation left to reply or mark it done; tap to open it.
 */
export function InboxView() {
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
  const shown = seg === 'waiting' ? waiting : seg === 'leads' ? leads : rows ?? [];
  const done = async (id: string) => {
    setRows((rs) => (rs ?? []).map((r) => (r.id === id ? { ...r, status: 'closed' } : r)));
    try {
      await api(`/inbox/${id}/close`, { body: {} });
    } catch (e) {
      setError((e as ApiError).message);
    }
    load();
  };
  const label = (s: Seg) => (s === 'all' ? t('inbox.filter.all') : s === 'waiting' ? `${t('inbox.seg.waiting')} · ${waiting.length}` : `${t('inbox.seg.leads')} · ${leads.length}`);
  const segIndex = SEGS.indexOf(seg);

  return (
    <section className="lq-inbox" data-testid="inbox">
      <div className="lq-seg rv" role="tablist" aria-label={t('inbox.filters')} style={{ ['--n' as any]: SEGS.length }}>
        <span className="lq-seg-pill" aria-hidden style={{ transform: `translateX(${segIndex * 100}%)` }} />
        {SEGS.map((s) => (
          <button key={s} role="tab" aria-selected={seg === s} onClick={() => setSeg(s)} data-seg={s}>{label(s)}</button>
        ))}
      </div>
      {error && <p className="error small">{error}</p>}
      {rows && shown.length === 0 && <div className="lq-list lq-empty rv">{t('inbox.empty')}</div>}
      {shown.length > 0 && (
        <>
          <ul className="lq-list lq-convs rv" data-testid="inbox-list">
            {shown.map((c) => (
              <SwipeRow key={c.id} row={c} onOpen={() => router.push(`/inbox/${c.id}`)} onDone={() => done(c.id)} />
            ))}
          </ul>
          <p className="lq-hint rv">{t('inbox.swipe_hint')}</p>
        </>
      )}
      {!rows && !error && <div className="lq-list rv" aria-busy="true">{[0, 1, 2].map((i) => <div key={i} className="lq-conv-sk" />)}</div>}
    </section>
  );
}

/** A conversation row: swipe left to show Done and Reply (152px), tap to open. */
function SwipeRow({ row: c, onOpen, onDone }: { row: Row; onOpen: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const [dx, setDx] = useState(0);
  const [open, setOpen] = useState(false);
  const g = useRef<{ x: number; y: number; base: number; axis: 'x' | 'y' | null } | null>(null);
  const moved = useRef(false);
  const W = 152;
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
    if (v > 0) v = v / 4;
    if (v < -W) v = -W + (v + W) / 4;
    setDx(v);
  };
  const onUp = () => {
    const s = g.current;
    g.current = null;
    if (!s || s.axis !== 'x') return;
    const isOpen = dx < -W / 2;
    setOpen(isOpen);
    setDx(0);
  };
  const x = g.current?.axis === 'x' ? dx : open ? -W : 0;
  const waiting = c.status === 'waiting_staff';
  const typing = c.handledBy === 'aria' && c.status === 'open';
  const [bg, fg] = tint(c.id);
  return (
    <li className={`lq-conv ${open ? 'open' : ''} ${c.status === 'closed' ? 'closed' : ''}`} data-status={c.status}>
      <div className="lq-conv-acts" aria-hidden={!open}>
        <button className="done" onClick={() => { setOpen(false); onDone(); }} tabIndex={open ? 0 : -1}>{t('inbox.swipe.done')}</button>
        <button className="reply" onClick={onOpen} tabIndex={open ? 0 : -1}>{t('inbox.swipe.reply')}</button>
      </div>
      <Link
        href={`/inbox/${c.id}`}
        draggable={false}
        className="lq-conv-front rowbtn"
        style={{ transform: `translateX(${x}px)`, transition: g.current?.axis === 'x' ? 'none' : undefined }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onClick={(e) => { if (moved.current || open) { e.preventDefault(); if (!moved.current) setOpen(false); } }}
      >
        <span className="lq-av" style={{ background: bg, color: fg }} aria-hidden>{initials(c.customer)}</span>
        <span className="lq-grow">
          <span className="lq-conv-top">
            <b>{c.customer ?? t('details.visitor')}</b>
            <span className={`lq-when ${waiting ? 'attn' : typing ? 'aria' : ''}`}>{waiting ? (c.lastMessageAt ? timeAgo(c.lastMessageAt, t) : '') : typing ? 'Aria' : c.lastMessageAt ? timeAgo(c.lastMessageAt, t) : ''}</span>
          </span>
          <span className="lq-conv-msg">{c.preview ?? ''}</span>
          <span className="lq-conv-meta">{t(`channel.${c.channel}`)} · {c.handledBy === 'aria' ? 'Aria' : t('inbox.you')}{waiting ? ` · ${t('conv.waiting_staff')}` : ''}</span>
        </span>
      </Link>
    </li>
  );
}
