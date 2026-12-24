'use client';

import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, CheckDraw, Collapse, haptic } from '@/components/motion/Kit';
import type { Sentence } from '@orbit/shared';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Agent, Btn, Note, Person, Quote, Row, Sec, List } from '@/components/ui/Ui';
import { timeAgo } from '@/lib/time';
import { openWhy } from '@/components/trust/WhySheet';
import '@/components/khata/khata.css';
import '@/components/today/today.css';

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
 * What needs the owner. The first decision is open with its buttons; the others
 * are one line each and open with a tap (a laptop shows two open, side by side).
 */
export function NeedsYou({ cards, onDecided, onOpen, dayName, wide = false }: { cards: Decision[]; onDecided: () => void; onOpen: (href: string) => void; dayName: string; wide?: boolean }) {
  const { t, ts } = useI18n();
  const [order, setOrder] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A decided card stays put (drawing its tick) even if a live refresh drops it first.
  const leaving = useRef(new Map<string, Decision>());
  // Keep the local order (cards moved "for later" go to the back) in step with the server list.
  useEffect(() => {
    setOrder((prev) => [...prev.filter((id) => cards.some((c) => c.id === id) || leaving.current.has(id)), ...cards.map((c) => c.id).filter((id) => !prev.includes(id))]);
  }, [cards]);
  const list = order.map((id) => cards.find((c) => c.id === id) ?? leaving.current.get(id)).filter(Boolean) as Decision[];
  const count = cards.length;
  const countLabel = count === 0 ? t('needs.all_clear') : t('needs.decisions', { count });

  const [value, setValue] = useState('');
  /** Edits to a suggested review reply, by card. */
  const [replies, setReplies] = useState<Record<string, string>>({});
  const replyOf = (c: Decision) => replies[c.id] ?? c.context?.suggestedReply ?? '';
  // Only a real Google review can be posted to; its card carries the review's id.
  const editable = (c: Decision) => c.type === 'review_reply' && !!c.context?.reviewId;
  const replyBox = (c: Decision) => (
    <label className="u-field">
      <span>{t('needs.review_reply')}</span>
      <textarea className="u-input" rows={4} maxLength={4000} value={replyOf(c)} onChange={(e) => setReplies((r) => ({ ...r, [c.id]: e.target.value }))} data-testid="review-reply" />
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
    }
  }

  const [openId, setOpenId] = useState<string | null>(null);
  const first = list.find((c) => c.id === openId) ?? list[0];
  const opened = first ? [first, ...(wide ? list.filter((c) => c.id !== first.id).slice(0, 1) : [])] : [];
  const rest = list.filter((c) => !opened.includes(c));
  const lead = (c: Decision) => {
    if (done.includes(c.id)) return <CheckDraw done size={40} />;
    const who = customerOf(c);
    return who ? <Person name={who} /> : <Agent agent={c.agent} />;
  };
  const where = (c: Decision) => `${c.channel ? capital(t(`channel.${c.channel}`)) : c.agentName}, ${timeAgo(c.createdAt, t)}`;

  return (
    <Sec title={<span id="needs-h">{t('zone.needs_you')}</span>} end={<span className="u-note" data-testid="needs-count">{countLabel}</span>} aria-labelledby="needs-h" data-testid="needs-you">
      {!first ? (
        <div className="u-card pad td-clear" data-testid="needs-empty">
          <CheckDraw done size={40} />
          <span><b>{t('needs.nothing')}</b><small>{t('needs.handled', { day: dayName })}</small></span>
        </div>
      ) : (
        <>
          <div className={`td-needs ${opened.length > 1 ? 'two' : ''}`}>
            <AnimatePresence initial={false}>
              {opened.map((c) => (
                <Collapse key={c.id} className="mk-c">
                  <article className={`u-card pad decision open ${done.includes(c.id) ? 'mk-done' : ''}`} data-card-type={c.type}>
                    <div className="td-need-head">
                      {lead(c)}
                      <div>
                        <h3>{ts(c.title)}</h3>
                        <div className="u-row-s">{where(c)}</div>
                      </div>
                      <button type="button" className="u-link tap why-link" onClick={() => openWhy(c.traceId ?? null)} data-testid="card-why">{t('why.link')}</button>
                    </div>
                    <Situation card={c} />
                    {editable(c) && replyBox(c)}
                    {c.type === 'cash_checkin' && (
                      <label className="td-cash">
                        <span>₹</span>
                        <input className="u-input" inputMode="decimal" placeholder="8,500" value={value} onChange={(e) => setValue(e.target.value)} aria-label={t('khata.checkin.amount')} data-testid="checkin-amount" />
                      </label>
                    )}
                    <div className="u-two td-acts">
                      {c.options.map((o) => (
                        <Btn key={o.key} small kind={o.style === 'primary' ? 'main' : 'soft'} disabled={busy || (editable(c) && o.style === 'primary' && !replyOf(c).trim())} onClick={() => decide(c, o.key)}>{t(o.label)}</Btn>
                      ))}
                    </div>
                    {error && first.id === c.id && <p className="u-err">{error}</p>}
                  </article>
                </Collapse>
              ))}
            </AnimatePresence>
          </div>
          {rest.length > 0 && (
            <List>
              {rest.map((c) => <Row key={c.id} lead={lead(c)} t={ts(c.title)} sub={where(c)} onClick={() => setOpenId(c.id)} data-card-row={c.type} />)}
            </List>
          )}
        </>
      )}
    </Sec>
  );
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const customerOf = (c: Decision) => {
  const p = (c.title as { params?: Record<string, unknown> }).params ?? {};
  return (typeof p.customer === 'string' && !p.customer.startsWith('~') ? p.customer : typeof c.context?.customerName === 'string' ? c.context.customerName : null) as string | null;
};
/** `Priya: "Can I…"` reads as just what Priya said: the card already shows who. */
const said = (s: string) => /^[^:\n]{1,40}:\s*[“"]([^”"]+)[”"]$/.exec(s.trim())?.[1] ?? s;

function Situation({ card }: { card: Decision }) {
  const { t } = useI18n();
  const c = card.context ?? {};
  const heard = c.review ?? c.conversation ?? null;
  const draft = (c.reviewId ? null : c.suggestedReply) ?? c.draft ?? c.sample ?? null;
  const suggestion = c.suggestion ?? (card.type === 'handover' ? t('needs.suggest.handover') : card.type === 'review_reply' && !c.reviewId ? t('needs.suggest.review') : card.type === 'muse_posts' ? t('needs.suggest.muse') : card.type === 'discount' ? t('needs.suggest.discount') : null);
  return (
    <>
      {heard && <Quote>{said(String(heard))}</Quote>}
      {suggestion && <p>{suggestion}</p>}
      {draft && <Quote>{draft}</Quote>}
      {(c.audience || c.channels) && (
        <Note>{[c.audience, ...(c.channels ?? []).map((ch: string) => capital(t(`channel.${ch}`)))].filter(Boolean).join(', ')}</Note>
      )}
    </>
  );
}
