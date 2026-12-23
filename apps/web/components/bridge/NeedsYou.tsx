'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, CheckDraw, Collapse, haptic } from '@/components/motion/Kit';
import type { Sentence } from '@orbit/shared';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { AgentDot } from './Hero';
import { timeAgo } from './Feed';
import { openWhy } from '@/components/trust/WhySheet';
import '@/components/khata/khata.css';

export interface Decision {
  id: string;
  agent: string;
  agentName: string;
  type: string;
  channel: string | null;
  title: Sentence;
  context: Record<string, any>;
  options: { key: string; label: string; style: string }[];
  createdAt: string;
  traceId?: string | null;
}

/**
 * One decision at a time, a lavender card peeking behind when more wait.
 * Tap a button, or swipe: right = primary action, left = later.
 */
export function NeedsYou({ cards, onDecided, onOpen, dayName, variant = 'card' }: { cards: Decision[]; onDecided: () => void; onOpen: (href: string) => void; dayName: string; variant?: 'card' | 'list' }) {
  const { t, ts } = useI18n();
  const [order, setOrder] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; id: number } | null>(null);

  // A decided card stays put (drawing its tick) even if a live refresh drops it first.
  const leaving = useRef(new Map<string, Decision>());
  // Keep the local order (cards moved "for later" go to the back) in step with the server list.
  useEffect(() => {
    setOrder((prev) => [...prev.filter((id) => cards.some((c) => c.id === id) || leaving.current.has(id)), ...cards.map((c) => c.id).filter((id) => !prev.includes(id))]);
  }, [cards]);
  const list = order.map((id) => cards.find((c) => c.id === id) ?? leaving.current.get(id)).filter(Boolean) as Decision[];
  const card = list[0];
  const count = cards.length;
  const countLabel = count === 0 ? t('needs.all_clear') : t('needs.decisions', { count });

  const [value, setValue] = useState('');
  /** Edits to a suggested review reply, by card. */
  const [replies, setReplies] = useState<Record<string, string>>({});
  const replyOf = (c: Decision) => replies[c.id] ?? c.context?.suggestedReply ?? '';
  // Only a real Google review can be posted to; its card carries the review's id.
  const editable = (c: Decision) => c.type === 'review_reply' && !!c.context?.reviewId;
  const replyBox = (c: Decision) => (
    <label className="field" onPointerDown={(e) => e.stopPropagation()}>
      <span className="small muted">{t('needs.review_reply')}</span>
      <textarea className="input" rows={4} style={{ font: 'inherit', fontSize: 16, lineHeight: 1.45, height: 'auto', minHeight: 0, resize: 'vertical' }} maxLength={4000} value={replyOf(c)} onChange={(e) => setReplies((r) => ({ ...r, [c.id]: e.target.value }))} data-testid="review-reply" />
    </label>
  );
  const [done, setDone] = useState<string[]>([]);
  async function decide(c: Decision, key: string) {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ open?: string | null }>(`/bridge/cards/${c.id}/decide`, { body: { option: key, ...(c.type === 'cash_checkin' && value ? { value } : editable(c) ? { value: replyOf(c) } : {}) } });
      setValue('');
      // Draw the tick, then let the row fold away.
      leaving.current.set(c.id, c);
      setDone((d) => [...d, c.id]);
      haptic([8, 40, 8]);
      await new Promise((z) => setTimeout(z, window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 720));
      leaving.current.delete(c.id);
      setOrder((o) => o.filter((id) => id !== c.id));
      onDecided();
      if (r.open) onOpen(r.open);
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
      setDx(0);
    }
  }
  const later = (c: Decision) => setOrder((o) => [...o.filter((id) => id !== c.id), c.id]);

  const primary = card?.options.find((o) => o.style === 'primary') ?? card?.options[0];
  const onDown = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button')) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!start.current) return;
    const d = e.clientX - start.current.x;
    if (Math.abs(d) > 8 && Math.abs(e.clientY - start.current.y) < 40) setDx(d);
  };
  const onUp = () => {
    if (!start.current || !card) return;
    start.current = null;
    if (dx > 110 && primary) decide(card, primary.key);
    else if (dx < -110 && list.length > 1) later(card);
    setDx(0);
  };

  const [openId, setOpenId] = useState<string | null>(null);
  if (variant === 'list') {
    // Liquid: a grouped list. The top decision is open with its buttons; tap any other row to open it.
    const current = list.find((c) => c.id === openId) ?? list[0];
    return (
      <section className="lq-group rv" aria-labelledby="needs-h" data-testid="needs-you">
        <div className="lq-group-head">
          <h2 id="needs-h">{t('zone.needs_you')}</h2>
          <span className="lq-count" data-testid="needs-count">{countLabel}</span>
        </div>
        {!card ? (
          <div className="lq-list lq-clear" data-testid="needs-empty">
            <CheckDraw done size={34} />
            <span className="lq-grow"><b>{t('needs.nothing')}</b><span className="lq-muted">{t('needs.handled', { day: dayName })}</span></span>
          </div>
        ) : (
          <div className="lq-list">
            <AnimatePresence initial={false}>
            {list.map((c) => {
              const isOpen = c.id === current?.id;
              const ctx = c.context ?? {};
              const p = (c.title as { params?: Record<string, unknown> }).params ?? {};
              const who = (typeof p.customer === 'string' && !p.customer.startsWith('~') ? p.customer : typeof ctx.customerName === 'string' ? ctx.customerName : undefined) as string | undefined;
              const [bg, fg] = c.type === 'review_reply' ? ['#FFE8DA', '#D9480F'] : who ? ['#E1ECFF', '#0A64FF'] : ['#E4E5EB', '#3C3C43'];
              const mark = c.type === 'review_reply' ? '★' : (who?.trim()[0] ?? c.agentName[0] ?? '•').toUpperCase();
              const sub = (ctx.suggestion as string | undefined) ?? (c.type === 'handover' ? t('needs.suggest.handover') : c.type === 'review_reply' ? t('needs.suggest.review') : c.type === 'muse_posts' ? t('needs.suggest.muse') : c.type === 'discount' ? t('needs.suggest.discount') : c.agentName);
              return (
                <Collapse key={c.id} className="mk-c">
                <article className={`lq-need ${isOpen ? 'decision open' : ''} ${done.includes(c.id) ? 'mk-done' : ''}`} data-card-type={c.type}>
                  <button type="button" className="lq-need-row" aria-expanded={isOpen} onClick={() => setOpenId(isOpen ? null : c.id)}>
                    {done.includes(c.id) ? <CheckDraw done size={32} /> : <span className="lq-ico" style={{ background: bg, color: fg }} aria-hidden>{mark}</span>}
                    <span className="lq-grow">
                      <b>{ts(c.title)}</b>
                      <span className="lq-muted">{sub} · {timeAgo(c.createdAt, t)}</span>
                    </span>
                    <svg className="lq-chev" width="8" height="14" viewBox="0 0 8 14" aria-hidden><path d="M1 1l6 6-6 6" fill="none" stroke="#B5B6BE" strokeWidth="2" strokeLinecap="round" /></svg>
                  </button>
                  {isOpen && (
                    <div className="lq-need-body">
                      <div className="lq-need-meta">
                        <span>{c.agentName}{c.channel ? ` · ${t(`channel.${c.channel}`)}` : ''}</span>
                        <button className="why-link" onClick={() => openWhy(c.traceId ?? null)} data-testid="card-why">{t('why.link')}</button>
                      </div>
                      <Situation card={c} />
                      {editable(c) && replyBox(c)}
                      {c.type === 'cash_checkin' && (
                        <label className="bill-amount" style={{ fontSize: 22 }}>
                          <span>₹</span>
                          <input className="input" inputMode="decimal" placeholder="8,500" value={value} onChange={(e) => setValue(e.target.value)} aria-label={t('khata.checkin.amount')} data-testid="checkin-amount" />
                        </label>
                      )}
                      <div className="lq-actions">
                        {c.options.map((o) => (
                          <button key={o.key} className={`lq-btn ${o.style === 'primary' ? 'primary' : ''}`} disabled={busy || (editable(c) && o.style === 'primary' && !replyOf(c).trim())} onClick={() => decide(c, o.key)}>{t(o.label)}</button>
                        ))}
                      </div>
                      {error && <p className="error small">{error}</p>}
                    </div>
                  )}
                </article>
                </Collapse>
              );
            })}
            </AnimatePresence>
          </div>
        )}
      </section>
    );
  }

  return (
    <section aria-labelledby="needs-h" data-testid="needs-you">
      <div className="zone-head">
        <h2 id="needs-h">{t('zone.needs_you')}</h2>
        <span className="count" data-testid="needs-count">{countLabel}</span>
      </div>
      {!card ? (
        <div className="clear" data-testid="needs-empty">
          <svg width="44" height="44" viewBox="0 0 44 44" aria-hidden>
            <circle cx="22" cy="22" r="22" fill="#5EE0B5" />
            <path className="tick" d="M13 22.5l6 6 12-13" fill="none" stroke="#10332A" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <div>
            <b>{t('needs.nothing')}</b>
            <span>{t('needs.handled', { day: dayName })}</span>
          </div>
        </div>
      ) : (
        <div className={`stack-wrap ${list.length > 1 ? 'more' : ''}`}>
          <article
            key={card.id}
            className="decision pop"
            data-card-type={card.type}
            style={dx ? { transform: `translateX(${dx}px) rotate(${dx / 40}deg)`, transition: 'none' } : undefined}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={() => { start.current = null; setDx(0); }}
          >
            {dx > 40 && primary && <span className="swipe-label right">{t(primary.label)}</span>}
            {dx < -40 && list.length > 1 && <span className="swipe-label left">{t('needs.later')}</span>}
            <div className="meta">
              <AgentDot agent={card.agent} />
              <span>
                {card.agentName}
                {card.channel ? ` · ${t(`channel.${card.channel}`)}` : ''} · {timeAgo(card.createdAt, t)}
              </span>
              <button className="why-link" style={{ marginLeft: 'auto' }} onPointerDown={(e) => e.stopPropagation()} onClick={() => openWhy(card.traceId ?? null)} data-testid="card-why">{t('why.link')}</button>
            </div>
            <Situation card={card} />
            {editable(card) && replyBox(card)}
            {card.type === 'cash_checkin' && (
              // "How much did you take in cash today?" — type it (or say it to Ask Orbit).
              <label className="bill-amount" onPointerDown={(e) => e.stopPropagation()} style={{ fontSize: 22 }}>
                <span>₹</span>
                <input className="input" inputMode="decimal" placeholder="8,500" value={value} onChange={(e) => setValue(e.target.value)} aria-label={t('khata.checkin.amount')} data-testid="checkin-amount" />
              </label>
            )}
            <div className="actions">
              {card.options.map((o) => (
                <button key={o.key} className={`btn ${o.style === 'primary' ? 'primary' : ''}`} disabled={busy || (editable(card) && o.style === 'primary' && !replyOf(card).trim())} onClick={() => decide(card, o.key)}>
                  {t(o.label)}
                </button>
              ))}
            </div>
            {error && <p className="error small">{error}</p>}
          </article>
        </div>
      )}
    </section>
  );
}

function Situation({ card }: { card: Decision }) {
  const { t, ts } = useI18n();
  const c = card.context ?? {};
  const preview = (c.reviewId ? null : c.suggestedReply) ?? c.draft ?? c.sample ?? c.conversation ?? null;
  const suggestion = c.suggestion ?? (card.type === 'handover' ? t('needs.suggest.handover') : card.type === 'review_reply' && !c.reviewId ? t('needs.suggest.review') : card.type === 'muse_posts' ? t('needs.suggest.muse') : card.type === 'discount' ? t('needs.suggest.discount') : null);
  return (
    <>
      <div className="situation">{ts(card.title)}</div>
      {c.review && <div className="suggest">“{c.review}”</div>}
      {suggestion && <div className="suggest">{suggestion}</div>}
      {preview && <div className="preview">{preview}</div>}
      {(c.audience || c.channels) && (
        <div className="audience">
          {c.audience && <span>{c.audience}</span>}
          {(c.channels ?? []).map((ch: string) => <span key={ch}>{t(`channel.${ch}`)}</span>)}
        </div>
      )}
    </>
  );
}
