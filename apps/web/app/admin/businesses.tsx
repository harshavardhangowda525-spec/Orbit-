'use client';

import { useEffect, useMemo, useState } from 'react';
import { api, apiDownload, ApiError, session } from '@/lib/api';
import { AvatarFan, useToast, type FanPerson } from '@/components/motion/Kit';
import { AGENT_COLOR } from '@/components/bridge/Liquid';
import { healthColor, Icon, ICON, initials, inr, monthName, plural, Ring, useLoad, type OnError } from './lib';

interface Biz {
  id: string; name: string; slug: string; type: string; status: string; plan: string; planName: string; createdAt: string; lastActiveAt: string | null; trialEndsAt: string | null;
  coupon: string | null; aiPaused: boolean; whatsapp: boolean; bookings14: number; conversations14: number; failedPayment: boolean; paying: boolean; monthly: number; trial: boolean;
  health: number; idleDays: number | null; reasons: { key: string; good: boolean }[];
}
type Filter = 'all' | 'stuck' | 'trial' | 'risk';
const FILTERS: [Filter, string][] = [['all', 'All'], ['stuck', 'Stuck'], ['trial', 'Trial ending'], ['risk', 'At risk']];
const TINTS: [string, string][] = [['#E1ECFF', '#0A64FF'], ['#DDF5E8', '#1E9E5A'], ['#FFE8DA', '#D9480F'], ['#EEE6FF', '#6B3FD9'], ['#FFE3EC', '#C2185B'], ['#E4E5EB', '#3C3C43']];
const tint = (id: string) => TINTS[[...id].reduce((s, c) => s + c.charCodeAt(0), 0) % TINTS.length];
const daysUntil = (s: string | null) => (s ? Math.ceil((+new Date(s) - Date.now()) / 86_400_000) : null);
const seen = (b: Biz) => (b.idleDays == null ? 'never' : b.idleDays === 0 ? 'today' : `${b.idleDays}d`);

/** One short line on what matters most about a business right now. */
function noteFor(b: Biz) {
  if (b.failedPayment) return 'A payment failed';
  if (b.aiPaused) return 'AI paused';
  const t = daysUntil(b.trialEndsAt);
  if (!b.whatsapp) return `Stuck on WhatsApp${b.trial && t != null && t >= 0 ? ` · trial ends in ${plural(t, 'day')}` : ''}`;
  if (b.trial && t != null && t >= 0 && t <= 7) return `Trial ends in ${plural(t, 'day')}`;
  if (!b.bookings14) return 'No bookings in 14 days';
  if (b.idleDays != null && b.idleDays > 7) return `Quiet for ${b.idleDays} days`;
  return `${plural(b.bookings14, 'booking')} in 14 days`;
}
function whyText(b: Biz) {
  const t: Record<string, string> = {
    wa_on: 'WhatsApp connected', wa_off: 'WhatsApp not connected', bookings: `${plural(b.bookings14, 'booking')} in 14 days`, no_bookings: 'no bookings in 14 days',
    active: b.idleDays === 0 ? 'active today' : 'active this week', idle: b.idleDays == null ? 'never used Orbit' : `quiet for ${b.idleDays} days`, payment_failed: 'a payment failed',
  };
  const good = b.reasons.filter((r) => r.good).map((r) => t[r.key]);
  const bad = b.reasons.filter((r) => !r.good).map((r) => t[r.key]);
  return [bad.length ? `${cap(bad.join(', '))}.` : '', good.length ? `${cap(good.join(', '))}.` : ''].filter(Boolean).join(' ');
}
const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function Businesses({ onError, role, month, clearMonth }: { onError: OnError; role: string; month: string | null; clearMonth: () => void }) {
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);
  const qs = new URLSearchParams({ filter, ...(query ? { q: query } : {}), ...(month ? { month } : {}) }).toString();
  const { data, load } = useLoad<{ counts: Record<Filter, number>; items: Biz[] }>(`/admin/insight/businesses?${qs}`, onError, [qs]);
  const { data: plans } = useLoad<any[]>('/admin/plans', onError);
  const [sel, setSel] = useState<string | null>(() => (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('id') : null));
  const items = data?.items ?? [];
  const chosen = items.find((b) => b.id === sel) ?? null;
  useEffect(() => {
    if (!sel && items[0] && typeof window !== 'undefined' && window.matchMedia('(min-width: 1200px)').matches) setSel(items[0].id);
  }, [items, sel]);

  return (
    <>
      <header className="la-head la-rv">
        <div>
          <div className="la-kicker">Every change asks for a reason and lands in the audit log</div>
          <h1>Businesses</h1>
        </div>
        <label className="la-search" style={{ width: 'min(340px, 100%)' }}>
          <Icon d={ICON.search} size={16} />
          <input placeholder="Name or link" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search businesses" />
        </label>
      </header>
      <div className="la-filters la-rv" role="group" aria-label="Show">
        {FILTERS.map(([k, l]) => (
          <button key={k} className="la-chip" aria-pressed={filter === k} onClick={() => setFilter(k)}>{l} <span>{data?.counts[k] ?? '·'}</span></button>
        ))}
        {month && <button className="la-chip" aria-pressed onClick={clearMonth}>Signed up {monthName(month)} <span>✕</span></button>}
      </div>
      <div className="la-split">
        <section className="la-list la-white la-rv" aria-label="Business list">
          <div className="la-list-head"><span>Business</span><span>Plan</span><span>Health</span><span>Pays</span><span>Seen</span></div>
          {items.map((b) => {
            const [bg, ink] = tint(b.id);
            return (
              <button key={b.id} className="la-brow" aria-pressed={b.id === sel} onClick={() => setSel(b.id)}>
                <span className="la-who"><span className="la-init" style={{ background: bg, color: ink }}>{initials(b.name)}</span><span><b>{b.name}</b><small>{noteFor(b)}</small></span></span>
                <span className="la-plan-cell"><span className="la-plan">{b.planName}{b.trial ? ' · trial' : ''}</span></span>
                <span className="la-health"><span className="la-track"><i className="la-bar" style={{ width: `${b.health}%`, background: healthColor(b.health) }} /></span><b style={{ color: healthColor(b.health) }}>{b.health}</b></span>
                <span className="pays">{b.paying ? inr(b.monthly) : b.trial ? 'Trial' : '—'}</span>
                <span className="seen">{seen(b)}</span>
              </button>
            );
          })}
          {data && !items.length && <div className="la-empty"><b>No businesses here</b>{filter === 'stuck' ? 'Everyone who signed up in the last 30 days has WhatsApp connected.' : 'Try another filter or search.'}</div>}
          {!data && <div className="la-empty">Loading…</div>}
          <div className="la-list-foot"><span>Health = WhatsApp, bookings, conversations, activity and payments over the last 14 days. Tap a business to see why.</span>{items.length >= 300 && <span>Showing the first 300.</span>}</div>
        </section>
        <div className={`la-detail-wrap ${sel ? 'open' : ''}`}>
          {sel && (
            <Detail key={sel} id={sel} item={chosen} role={role} plans={plans ?? []} onError={onError}
              onClose={() => setSel(null)} onChanged={load} />
          )}
        </div>
      </div>
    </>
  );
}

type Act = 'credit' | 'coupon' | 'trial' | 'limits' | 'refund' | 'lock' | 'login' | 'note';
const ACTIONS: { key: Act; label: string; d: string; money?: boolean; owner?: boolean }[] = [
  { key: 'credit', label: 'Add credit', d: ICON.credit, money: true },
  { key: 'coupon', label: 'Coupon', d: ICON.coupons, money: true },
  { key: 'trial', label: 'Extend trial', d: ICON.trial, money: true },
  { key: 'limits', label: 'Limits', d: ICON.limits },
  { key: 'refund', label: 'Refund', d: ICON.refund, money: true },
  { key: 'lock', label: 'Lock price', d: ICON.lock, money: true },
  { key: 'login', label: 'Log in as', d: ICON.login },
  { key: 'note', label: 'Note', d: ICON.note },
];
const LIMIT_KEYS: [string, string][] = [
  ['aiConversationsPerMonth', 'AI conversations / month'], ['aiConversationsPerDay', 'AI conversations / day'],
  ['staffCalendars', 'Staff calendars'], ['callMinutesPerMonth', 'Call minutes / month'],
];

function Detail({ id, item, role, plans, onError, onClose, onChanged }: { id: string; item: Biz | null; role: string; plans: any[]; onError: OnError; onClose: () => void; onChanged: () => void }) {
  const { data: d, load } = useLoad<any>(`/admin/centre/businesses/${id}`, onError, [id]);
  const [act, setAct] = useState<Act | null>(null);
  const money = role === 'owner' || role === 'finance';
  const canAct = role !== 'viewer';
  const toast = useToast();

  const reload = () => { load(); onChanged(); };
  /** Runs one audited action; money ones may come back "pending" for a second admin. */
  const run = async (path: string, body: unknown, done: string) => {
    onError(null);
    try {
      const r = await api<any>(`/admin/centre/businesses/${id}/${path}`, { body, business: false });
      if (r?.status === 'pending') toast.show({ title: 'Sent for approval', sub: 'A second admin approves money and price changes', color: '#F26B1D' });
      else toast.show({ title: done, sub: 'Logged in the audit log', color: '#1E9E5A' });
      setAct(null);
      reload();
      return true;
    } catch (e) {
      onError((e as ApiError).message);
      return false;
    }
  };
  const patch = async (body: object, done: string) => {
    onError(null);
    try {
      await api(`/admin/businesses/${id}`, { method: 'PATCH', body, business: false });
      toast.show({ title: done, sub: 'Logged in the audit log', color: '#1E9E5A' });
      reload();
    } catch (e) {
      onError((e as ApiError).message);
    }
  };
  const del = async () => {
    const slug = prompt(`Delete ${d.business.name} and all its data? Type its address name (${d.business.slug}) to confirm.`);
    if (!slug) return;
    try {
      await api(`/admin/centre/businesses/${id}?confirm=${encodeURIComponent(slug)}`, { method: 'DELETE', business: false });
      onClose();
      onChanged();
    } catch (e) {
      onError((e as ApiError).message);
    }
  };

  const crew: FanPerson[] = useMemo(() => (d?.crew ?? []).map((c: any) => ({
    key: c.agent, name: `${c.name}${c.enabled ? '' : ' (off)'}`, initial: (c.name ?? c.agent)[0]?.toUpperCase() ?? '?', color: c.enabled ? AGENT_COLOR[c.agent] ?? '#0B0B0F' : '#C7C7CC',
  })), [d]);

  if (!d) return <section className="la-detail la-glass" aria-label="Selected business"><p className="la-sub">Loading…</p></section>;
  const b = d.business;
  const m = d.meters;
  const h = item?.health ?? null;
  const [bg, ink] = tint(id);
  const on = d.crew.filter((c: any) => c.enabled).length;
  return (
    <section className="la-detail la-glass la-swap" aria-label="Selected business" data-testid="business-detail">
      <div className="la-detail-head">
        <span className="la-init" style={{ background: bg, color: ink }}>{initials(b.name)}</span>
        <div><h2>{b.name}</h2><div className="la-sub">/{b.slug} · {b.type} · {b.planName}{b.status !== 'live' ? ` · ${b.status}` : ''}</div></div>
        {h != null && <Ring value={h} size={60} stroke={9} color={healthColor(h)}><span style={{ fontSize: 18, color: healthColor(h) }}>{h}</span></Ring>}
        <button className="la-x la-detail-close" onClick={onClose} aria-label="Close"><Icon d={ICON.close} size={14} /></button>
      </div>
      {item && <div className="la-why"><b>Why {item.health}:</b> {whyText(item)}</div>}
      <div className="la-facts">
        <div><span>Plan</span><b>{b.planName}{b.trial_ends_at ? ` · trial to ${new Date(b.trial_ends_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}` : ''}</b></div>
        {item && <div><span>Pays</span><b>{item.paying ? `${inr(item.monthly)} / month` : item.trial ? 'On trial' : 'Not paying'}{item.failedPayment ? ' · failed' : ''}</b></div>}
        {m && <div><span>Conversations this month</span><b>{m.month.used.toLocaleString('en-IN')}{m.month.cap != null ? ` of ${m.month.cap.toLocaleString('en-IN')}` : ''}</b></div>}
        <div><span>Wallet</span><b>{inr(b.ai_wallet_balance)}</b></div>
        {(b.applied_coupon || b.price_lock) && <div><span>Deal</span><b>{[b.applied_coupon && `Coupon ${b.applied_coupon}`, b.price_lock && `Locked at ${inr(b.price_lock.INR)}`].filter(Boolean).join(' · ')}</b></div>}
        <div><span>Owner</span><b>{d.owners.filter((o: any) => o.role === 'owner').map((o: any) => o.name || o.email || o.phone).join(', ') || '—'}</b></div>
        <div><span>Powers</span><b>{d.powers.map((p: any) => p.type).join(', ') || 'none'}</b></div>
      </div>
      {crew.length > 0 && (
        <div className="la-crew"><AvatarFan people={crew} label={`${b.name}'s crew`} size={36} /><span className="la-sub">{on} of {crew.length} crew on</span></div>
      )}
      {canAct && (
        <div className="la-tiles" role="group" aria-label="Actions">
          {ACTIONS.map((a) => (
            <button key={a.key} className="la-tile" aria-pressed={act === a.key} disabled={!!a.money && !money} title={a.money && !money ? 'Owner or finance only' : undefined} onClick={() => setAct(act === a.key ? null : a.key)}>
              <Icon d={a.d} size={22} />{a.label}
            </button>
          ))}
        </div>
      )}
      {act && <ActionSheet key={act} act={act} d={d} role={role} plans={plans} run={run} onClose={() => setAct(null)} onError={onError} />}

      {canAct && (
        <div className="la-more-ctl">
          <select aria-label="Status" value={b.status} onChange={(e) => patch({ status: e.target.value }, `Status set to ${e.target.value}`)}>{['onboarding', 'live', 'paused', 'suspended'].map((s) => <option key={s}>{s}</option>)}</select>
          {money && <select aria-label="Plan" value={b.plan} onChange={(e) => patch({ planCode: e.target.value }, 'Plan changed')}>{plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select>}
          <button className="la-btn small" onClick={() => { const reason = b.ai_paused ? '' : prompt('Why pause AI for this business? (goes in the audit log)'); if (b.ai_paused || reason) run('ai', { paused: !b.ai_paused, reason: reason || undefined }, b.ai_paused ? 'AI resumed' : 'AI paused'); }}>{b.ai_paused ? 'Resume AI' : 'Pause AI'}</button>
          {role === 'owner' && <button className="la-btn small" onClick={() => apiDownload(`/admin/centre/businesses/${id}/export`, `orbit-${b.slug}.json`).catch((e) => onError(e.message))}>Export data</button>}
          {role === 'owner' && <button className="la-btn small danger" onClick={del}>Delete…</button>}
        </div>
      )}

      <details className="la-history">
        <summary>History, payments and notes</summary>
        <h4>Support notes</h4>
        {d.notes.length ? d.notes.map((n: any) => <div key={n.id} className="ln">{n.body} <span className="la-sub">· {n.author} · {new Date(n.at).toLocaleDateString('en-IN')}</span></div>) : <div className="ln la-sub">None yet.</div>}
        <h4>Plan history</h4>
        {d.planHistory.map((x: any, i: number) => <div key={i} className="ln">{new Date(x.at).toLocaleDateString('en-IN')} · {x.kind} {x.from ?? '—'} → {x.to ?? '—'}{x.amount ? ` · ${inr(x.amount)}` : ''}</div>)}
        <h4>Payments</h4>
        {d.payments.length ? d.payments.map((p: any) => <div key={p.paymentId} className="ln">{new Date(p.chargedAt).toLocaleDateString('en-IN')} · {p.plan} · {inr(p.amount)} <span className="la-sub">{p.paymentId}</span></div>) : <div className="ln la-sub">No payments yet.</div>}
        <h4>Wallet</h4>
        {d.wallet.length ? d.wallet.map((w: any, i: number) => <div key={i} className="ln">{new Date(w.at).toLocaleDateString('en-IN')} · {w.kind} {inr(w.amount)} {w.note ?? ''}</div>) : <div className="ln la-sub">No wallet movements.</div>}
        <h4>Messages from Orbit</h4>
        {d.messages.length ? d.messages.map((x: any, i: number) => <div key={i} className="ln">{new Date(x.sentAt).toLocaleDateString('en-IN')} · {x.channel} · {x.subject} · {x.status}{x.readAt ? ' · read' : ''}</div>) : <div className="ln la-sub">None sent.</div>}
      </details>
    </section>
  );
}

function ActionSheet({ act, d, role, plans, run, onClose, onError }: {
  act: Act; d: any; role: string; plans: any[]; onError: OnError; onClose: () => void;
  run: (path: string, body: unknown, done: string) => Promise<boolean>;
}) {
  const b = d.business;
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState<number | ''>(act === 'credit' ? 500 : '');
  const [days, setDays] = useState(14);
  const [plan, setPlan] = useState<string>(act === 'trial' ? (plans.find((p) => p.code === 'pro')?.code ?? b.plan) : b.plan);
  const [code, setCode] = useState<string>(b.applied_coupon ?? '');
  const [paymentId, setPaymentId] = useState<string>(d.payments[0]?.paymentId ?? '');
  const [limits, setLimits] = useState<Record<string, number | null>>({ ...(b.limit_overrides ?? {}) });
  const [write, setWrite] = useState(false);
  const [busy, setBusy] = useState(false);
  const needReason = act !== 'note';
  const ok = (!needReason || reason.trim().length >= 3) && !busy;

  const titles: Record<Act, string> = {
    credit: `Add credit to ${b.name}`, coupon: 'Apply a coupon', trial: 'Extend the trial', limits: 'Custom limits', refund: 'Refund a payment', lock: 'Lock a founding price', login: `Log in as ${b.name}`, note: 'Add a support note',
  };
  const go = async () => {
    setBusy(true);
    const r = reason.trim();
    let done = false;
    if (act === 'credit' && amount) done = await run('credit', { amountInr: Number(amount), kind: 'credit', note: r }, `Credit of ${inr(Number(amount))} added`);
    if (act === 'coupon') done = await run('coupon', { code: code.trim() || null, reason: r }, code.trim() ? `Coupon ${code.trim().toUpperCase()} applied` : 'Coupon removed');
    if (act === 'trial') done = await run('trial', { plan, days, reason: r }, `Trial on ${plans.find((p) => p.code === plan)?.name ?? plan} for ${days} days`);
    if (act === 'limits') done = await run('limits', { limits, reason: r }, 'Limits saved');
    if (act === 'refund' && amount) done = await run('refund', { amountInr: Number(amount), paymentId: paymentId || undefined, note: r }, `Refund of ${inr(Number(amount))} started`);
    if (act === 'lock') done = await run('price-lock', amount === '' ? null : { plan, INR: Number(amount), reason: r }, amount === '' ? 'Price lock removed' : `Price locked at ${inr(Number(amount))}`);
    if (act === 'note') done = await run('notes', { body: reason.trim() }, 'Note added');
    if (act === 'login') {
      try {
        const res = await api<{ token: string }>(`/admin/businesses/${b.id}/impersonate`, { body: { write: role === 'owner' && write, reason: r }, business: false });
        sessionStorage.setItem('orbit.admin.token', session.token() ?? '');
        session.setToken(res.token);
        session.setBusinessId(b.id);
        window.location.href = '/bridge';
        return;
      } catch (e) {
        onError((e as ApiError).message);
      }
    }
    if (!done) setBusy(false);
  };

  const amountField = (label: string, presets: number[]) => (
    <>
      <div className="la-opts">{presets.map((v) => <button key={v} type="button" className="la-opt" aria-pressed={amount === v} onClick={() => setAmount(v)}>{inr(v)}</button>)}</div>
      <label className="la-field">{label}<input type="number" min={0} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value === '' ? '' : Number(e.target.value))} /></label>
    </>
  );
  const notes: Record<Act, string> = {
    credit: 'Goes into the AI wallet. Large amounts wait for a second admin.',
    coupon: 'Empty removes the coupon. Applies from the next charge.',
    trial: 'Starts now; at the end they drop back to their paid plan or Free.',
    limits: 'Empty means the plan’s own limit.',
    refund: 'Through Razorpay, back to the card or UPI they paid with.',
    lock: 'Their price stays this even when the plan price changes. Empty removes the lock.',
    login: role === 'owner' ? 'Read-only unless you allow changes. Ends after an hour.' : 'Read-only. Ends after an hour.',
    note: 'Only the Orbit team sees notes.',
  };
  const cta: Record<Act, string> = {
    credit: amount ? `Add ${inr(Number(amount))}` : 'Add credit', coupon: code.trim() ? 'Apply' : 'Remove coupon', trial: `Extend ${days} days`, limits: 'Save limits',
    refund: amount ? `Refund ${inr(Number(amount))}` : 'Refund', lock: amount === '' ? 'Remove lock' : 'Lock price', login: write ? 'Log in, allow changes' : 'Log in read-only', note: 'Add note',
  };
  return (
    <div className="la-sheet" role="dialog" aria-label={titles[act]}>
      <div className="la-sheet-head"><b>{titles[act]}</b><button className="la-x" onClick={onClose} aria-label="Close"><Icon d={ICON.close} size={14} /></button></div>
      {act === 'credit' && amountField('Amount (₹)', [200, 500, 1000, 2000])}
      {act === 'refund' && (
        <>
          {amountField('Amount (₹)', d.payments[0] ? [Number(d.payments[0].amount)] : [])}
          <label className="la-field">Payment<select value={paymentId} onChange={(e) => setPaymentId(e.target.value)}><option value="">Not linked to a payment</option>{d.payments.map((p: any) => <option key={p.paymentId} value={p.paymentId}>{new Date(p.chargedAt).toLocaleDateString('en-IN')} · {inr(p.amount)} · {p.paymentId}</option>)}</select></label>
        </>
      )}
      {act === 'coupon' && <label className="la-field">Coupon code<input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="DIWALI30" /></label>}
      {act === 'trial' && (
        <>
          <div className="la-opts">{[7, 14, 30].map((v) => <button key={v} type="button" className="la-opt" aria-pressed={days === v} onClick={() => setDays(v)}>+{v} days</button>)}</div>
          <label className="la-field">Plan during the trial<select value={plan} onChange={(e) => setPlan(e.target.value)}>{plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select></label>
        </>
      )}
      {act === 'lock' && (
        <div className="la-field-row">
          <label className="la-field">Plan<select value={plan} onChange={(e) => setPlan(e.target.value)}>{plans.map((p) => <option key={p.code} value={p.code}>{p.name}</option>)}</select></label>
          <label className="la-field">Monthly price (₹)<input type="number" min={0} value={amount} placeholder={b.price_lock ? String(b.price_lock.INR) : ''} onChange={(e) => setAmount(e.target.value === '' ? '' : Number(e.target.value))} /></label>
        </div>
      )}
      {act === 'limits' && (
        <div className="la-field-row">
          {LIMIT_KEYS.map(([k, l]) => (
            <label key={k} className="la-field">{l}<input type="number" min={0} placeholder="Plan's limit" value={limits[k] ?? ''} onChange={(e) => setLimits((x) => { const n = { ...x }; if (e.target.value === '') delete n[k]; else n[k] = Number(e.target.value); return n; })} /></label>
          ))}
        </div>
      )}
      {act === 'login' && role === 'owner' && (
        <div className="la-opts"><button type="button" className="la-opt" aria-pressed={!write} onClick={() => setWrite(false)}>Read-only</button><button type="button" className="la-opt" aria-pressed={write} onClick={() => setWrite(true)}>Allow changes</button></div>
      )}
      <label className="la-field">{act === 'note' ? 'Note' : 'Reason (required, goes in the audit log)'}
        {act === 'note' ? <textarea rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="What happened, what you agreed" />
          : <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="e.g. Asked on WhatsApp, waiting on GST papers" />}
      </label>
      <div className="la-sheet-foot"><span>{notes[act]}</span><button className="la-btn primary small" disabled={!ok || ((act === 'credit' || act === 'refund') && !amount) || (act === 'note' && !reason.trim())} onClick={go}>{busy ? 'Working…' : cta[act]}</button></div>
    </div>
  );
}
