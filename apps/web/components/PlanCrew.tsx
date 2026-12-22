'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { BillingPeriod } from '@orbit/shared';
import { BillingPeriodDialog, type PeriodPlan } from './BillingPeriodDialog';
import { openRazorpayCheckout } from '@/lib/razorpay';
import { useSession } from '@/lib/session';
import { HoldDialog } from './premium/HoldButton';
import { ReceiptPrinter, type Receipt } from './premium/ReceiptPrinter';

interface Plan { code: string; name: string; billingPrices?: PeriodPlan['billingPrices']; prices: { INR: number; USD: number }; limits: Record<string, any>; features: { agents: string[]; customPricing?: boolean } }
interface Meter { used: number; cap: number | null; resetsAt?: string }
interface Billing {
  plan: Plan; plans: Plan[]; usage: { aiConversations: number; staff: number; tasks: number };
  meters: { today: Meter; month: Meter; assistantToday: Meter; wallet: number } | null;
  subscription: { planCode: string; billingPeriod?: BillingPeriod; status: string; url: string | null; currentEnd: string | null; cancelAtCycleEnd: boolean } | null; billing: boolean; testMode?: boolean;
}
interface TestOrder { orderId: string; code: string; name: string; amount: number; period?: BillingPeriod }

/** Plan: what the business is on, this month's use, and upgrading via Razorpay Standard Checkout. */
export function PlanView() {
  const { t, money } = useI18n();
  const { business, me, refresh } = useSession();
  const owner = business?.role === 'owner';
  const [b, setB] = useState<Billing | null>(null);
  const [selected, setSelected] = useState<PeriodPlan | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [okMsg, setOkMsg] = useState<string | null>(null);
  const [testOrder, setTestOrder] = useState<TestOrder | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [ending, setEnding] = useState<'ask' | 'busy' | null>(null);
  const [endError, setEndError] = useState<string | null>(null);
  const periodName = (p?: BillingPeriod) => (p ? t(`plan.option_${p}`) : null);
  const load = useCallback(() => api<Billing>('/billing').then(setB).catch((e) => setMsg((e as ApiError).message)), []);
  useEffect(() => {
    load();
  }, [load]);
  const choose = (plan: Plan) => {
    if (plan.billingPrices) setSelected({ code: plan.code, name: plan.name, billingPrices: plan.billingPrices });
    else void upgrade(plan.code);
  };
  const upgrade = async (code: string, billingPeriod?: BillingPeriod, expectedAmountPaise?: number) => {
    setBusy(code);
    setMsg(null);
    setOkMsg(null);
    try {
      const r = await api<{
        url: string | null;
        subscriptionId?: string;
        orderId?: string;
        keyId?: string;
        name?: string;
        amount?: number;
        currency?: string;
        test?: boolean;
      }>('/billing/upgrade', { body: { plan: code, billingPeriod, expectedAmountPaise } });
      const chosen = b?.plans.find((p) => p.code === code);
      // Test mode: Orbit's own test payment screen instead of Razorpay. No money moves.
      if (r.test && r.orderId) {
        setTestOrder({ orderId: r.orderId, code, name: chosen?.name ?? r.name ?? code, amount: r.amount ?? 0, period: billingPeriod });
        return;
      }
      const out = await openRazorpayCheckout({
        keyId: r.keyId,
        orderId: r.orderId,
        subscriptionId: r.subscriptionId,
        amount: r.amount,
        currency: r.currency ?? 'INR',
        name: r.name ?? 'Orbit',
        description: chosen ? [chosen.name, billingPeriod && t(`plan.option_${billingPeriod}`)].filter(Boolean).join(' · ') : code,
        prefill: {
          name: me?.user.name ?? undefined,
          email: me?.user.email ?? undefined,
          contact: me?.user.phone ?? undefined,
        },
      });
      if (out.status === 'paid') {
        const verified = await api<{ pending?: boolean }>('/billing/verify-payment', {
          body: {
            razorpay_payment_id: out.razorpay_payment_id,
            razorpay_order_id: out.razorpay_order_id,
            razorpay_subscription_id: out.razorpay_subscription_id,
            razorpay_signature: out.razorpay_signature,
          },
        });
        await load();
        await refresh().catch(() => null);
        setOkMsg(verified.pending ? t('plan.pending_capture') : t('plan.upgraded', { plan: chosen?.name ?? code }));
        const paise = r.amount ?? expectedAmountPaise;
        // Only for money that has really been taken.
        if (!verified.pending && paise) setReceipt({ plan: chosen?.name ?? code, period: periodName(billingPeriod), amount: paise / 100, reference: out.razorpay_payment_id ?? r.orderId ?? r.subscriptionId ?? '', test: false, at: new Date() });
        setBusy(null);
        return;
      }
      if (out.status === 'cancelled') {
        setOkMsg(t('plan.cancelled_checkout'));
        setBusy(null);
        return;
      }
      if (out.status === 'failed') {
        setMsg(out.message);
        setBusy(null);
        return;
      }
      if (r.url) {
        window.location.href = r.url;
        return;
      }
      setMsg(t('chat.error'));
      setBusy(null);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'price_changed') await load();
      setMsg((e as ApiError).message);
      setBusy(null);
    }
  };
  const finishTest = async (outcome: 'paid' | 'failed' | 'cancelled') => {
    const o = testOrder;
    if (!o) return;
    try {
      if (outcome === 'cancelled') {
        setOkMsg(t('plan.cancelled_checkout'));
      } else {
        await api('/billing/test-pay', { body: { orderId: o.orderId, outcome } });
        if (outcome === 'paid') {
          await load();
          await refresh().catch(() => null);
          setOkMsg(t('plan.upgraded', { plan: o.name }));
          setReceipt({ plan: o.name, period: periodName(o.period), amount: o.amount / 100, reference: o.orderId, test: true, at: new Date() });
        } else setMsg(t('plan.test_failed'));
      }
    } catch (e) {
      setMsg((e as ApiError).message);
    }
    setTestOrder(null);
    setBusy(null);
  };
  const cancel = async () => {
    setEnding('busy');
    setEndError(null);
    try {
      await api('/billing/cancel', { body: {} });
      setEnding(null);
      load();
    } catch (e) {
      setEndError((e as ApiError).message);
      setEnding('ask');
    }
  };
  if (!b) return <p className="muted">{msg ?? t('common.loading')}</p>;
  const lim = b.plan.limits;
  const m = b.meters;
  const when = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) : '');
  // On Free, the next plan's biggest gains (from the plan configuration).
  const idx = b.plans.findIndex((p) => p.code === b.plan.code);
  const next = b.plans.slice(idx + 1).find((p) => !p.features.customPricing && p.prices.INR > 0);
  const gains = (p: Plan) => [
    p.limits.aiConversationsPerMonth ? t('plan.ai_month_n', { n: p.limits.aiConversationsPerMonth }) : p.limits.aiConversationsPerDay ? t('plan.ai_day_n', { n: p.limits.aiConversationsPerDay }) : t('plan.ai_unlimited'),
    ...p.features.agents.filter((a) => a !== 'orbit' && !b.plan.features.agents.includes(a)).map((a) => t(`agent.${a}.name`)),
    ...(p.limits.callMinutesPerMonth > 0 ? [t('plan.calls_n', { n: p.limits.callMinutesPerMonth })] : []),
  ];
  const bar = (used: number, cap: number | null) => (cap == null ? null : <div className="bar"><i style={{ width: `${Math.min(100, (used / Math.max(1, cap)) * 100)}%` }} className={used >= cap ? 'full' : ''} /></div>);
  return (
    <section className="stack plan" data-testid="plan">
      <div>
        <h2>{t('view.plan')}</h2>
        <p className="muted small">{t('plan.current', { plan: b.plan.name })}{b.subscription?.status === 'active' && b.subscription.billingPeriod ? ` · ${t(`plan.option_${b.subscription.billingPeriod}`)}` : ''}{b.subscription?.status === 'active' && b.subscription.currentEnd ? ` · ${t(b.subscription.cancelAtCycleEnd ? 'plan.ends' : 'plan.renews', { date: new Date(b.subscription.currentEnd).toLocaleDateString() })}` : ''}</p>
        {b.testMode && <span className="chip test-mode-chip" data-testid="billing-test-mode">{t('plan.test_mode')}</span>}
      </div>
      {receipt && <ReceiptPrinter receipt={receipt} onClose={() => setReceipt(null)} />}
      {ending && <HoldDialog title={t('plan.cancel')} body={t('plan.cancel_confirm')} action={t('plan.hold_cancel')} busy={ending === 'busy'} error={endError} onConfirm={cancel} onClose={() => { setEnding(null); setEndError(null); }} />}
      {testOrder && <TestCheckout order={testOrder} onDone={finishTest} />}
      {selected && <BillingPeriodDialog plan={selected} onClose={() => setSelected(null)}
        onCheckout={(period, amount) => { setSelected(null); void upgrade(selected.code, period, amount); }}
        onRequested={() => { setSelected(null); setMsg(null); setOkMsg(t('plan.quote_sent')); }} />}
      {msg && <p role="alert" className="error">{msg}</p>}
      {okMsg && !msg && <p role="status" className="note small" data-testid="plan-ok">{okMsg}</p>}
      <div className="card stack">
        <h3>{t('plan.usage')}</h3>
        {m?.today.cap != null && (
          <>
            <div className="usage-row" data-testid="meter-today"><span>{t('plan.today_replies', { used: m.today.used, cap: m.today.cap })}</span><small className="muted">{t('plan.resets_at', { time: when(m.today.resetsAt) })}</small></div>
            {bar(m.today.used, m.today.cap)}
          </>
        )}
        {m && (
          <>
            <div className="usage-row" data-testid="meter-month"><span>{m.month.cap != null ? t('plan.month_conversations', { used: m.month.used, cap: m.month.cap }) : t('plan.month_unlimited', { used: m.month.used })}</span>{m.month.cap != null && <small className="muted">{t('plan.resets_at', { time: when(m.month.resetsAt) })}</small>}</div>
            {bar(m.month.used, m.month.cap)}
            {m.wallet > 0 && <div className="usage-row small"><span>{t('plan.wallet', { amount: money(m.wallet) })}</span></div>}
          </>
        )}
        <div className="usage-row"><span>{t('plan.staff')}</span><b>{b.usage.staff}{lim.staffCalendars != null ? ` / ${lim.staffCalendars}` : ''}</b></div>
        {bar(b.usage.staff, lim.staffCalendars)}
      </div>
      {next && owner && b.plan.prices.INR === 0 && (
        <div className="card stack plan-next" data-testid="plan-next">
          <b>{t('plan.next_adds', { plan: next.name })}</b>
          <ul className="small">{gains(next).map((g) => <li key={g}>{g}</li>)}</ul>
          <button className="btn primary" disabled={!!busy} onClick={() => choose(next)}>{busy === next.code ? t('common.wait') : t('plan.choose', { plan: next.name })}</button>
        </div>
      )}
      <div className="plan-grid">
        {b.plans.map((p) => {
          const current = p.code === b.plan.code;
          return (
            <div key={p.code} className={`card plan-card ${current ? 'current' : ''}`} data-plan={p.code}>
              <b className="plan-name">{p.name}</b>
              <div className="plan-price">{p.features.customPricing ? <>{t('plan.custom_price')}</> : <>{money(p.billingPrices?.monthly ?? p.prices.INR)}<span>{t('plan.per_month')}</span></>}</div>
              <ul className="small">
                <li>{p.limits.aiConversationsPerMonth != null ? t('plan.ai_month_n', { n: p.limits.aiConversationsPerMonth }) : p.limits.aiConversationsPerDay != null ? t('plan.ai_day_n', { n: p.limits.aiConversationsPerDay }) : t('plan.ai_unlimited')}</li>
                {p.limits.callMinutesPerMonth > 0 && <li>{t('plan.calls_n', { n: p.limits.callMinutesPerMonth })}</li>}
                <li>{p.limits.staffCalendars == null ? t('plan.staff_unlimited') : t('plan.staff_n', { n: p.limits.staffCalendars })}</li>
                <li>{t('plan.crew', { names: p.features.agents.filter((a) => a !== 'orbit').map((a) => t(`agent.${a}.name`)).join(', ') })}</li>
              </ul>
              {current ? <span className="chip">{t('plan.your_plan')}</span> : p.features.customPricing ? (
                <span className="chip">{t('plan.custom')}</span>
              ) : p.prices.INR > 0 && owner ? (
                <button className="btn primary" disabled={!!busy} onClick={() => choose(p)}>{busy === p.code ? t('common.wait') : t('plan.choose', { plan: p.name })}</button>
              ) : null}
            </div>
          );
        })}
      </div>
      {!b.billing && <p className="note small">{t('plan.no_billing')}</p>}
      {owner && b.subscription?.status === 'active' && !b.subscription.cancelAtCycleEnd && <button className="link-btn small" onClick={() => setEnding('ask')}>{t('plan.cancel')}</button>}
    </section>
  );
}

/** Test mode only: stands in for the Razorpay window. The owner picks the outcome; nothing is charged. */
function TestCheckout({ order, onDone }: { order: TestOrder; onDone: (outcome: 'paid' | 'failed' | 'cancelled') => Promise<void> }) {
  const { t, money } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  const [sending, setSending] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal?.();
    return () => el?.close();
  }, []);
  const pick = async (outcome: 'paid' | 'failed' | 'cancelled') => {
    setSending(true);
    await onDone(outcome);
  };
  return (
    <dialog ref={ref} className="billing-period-dialog test-checkout" aria-labelledby="test-checkout-title" data-testid="test-checkout"
      onCancel={(e) => { e.preventDefault(); if (!sending) void pick('cancelled'); }}>
      <div className="stack">
        <div className="billing-period-head">
          <h3 id="test-checkout-title">{t('plan.test_title')}</h3>
          <button type="button" className="link-btn" aria-label={t('common.close')} disabled={sending} onClick={() => pick('cancelled')}>×</button>
        </div>
        <span className="chip test-mode-chip">{t('plan.test_mode')}</span>
        <p><b>{order.name}</b>{order.period ? ` · ${t(`plan.option_${order.period}`)}` : ''} · {money(order.amount / 100)}</p>
        <p className="small muted">{t('plan.test_body')}</p>
        <button type="button" className="btn primary" disabled={sending} data-testid="test-pay" onClick={() => pick('paid')}>{t('plan.test_pay')}</button>
        <button type="button" className="btn" disabled={sending} data-testid="test-fail" onClick={() => pick('failed')}>{t('plan.test_fail')}</button>
      </div>
    </dialog>
  );
}

interface CrewRow { agent: string; name: string; personality: string; enabled: boolean; permissions: Record<string, boolean> }
const PERMS: Record<string, string[]> = { nudge: ['reviewRequests', 'renewals', 'followUps'], ledger: ['invoiceReminders'] };
/** The rule each switch controls ("Change this rule" from a Why? sheet lands on it). */
const PERM_RULE: Record<string, string> = { reviewRequests: 'nudge.review_request', renewals: 'nudge.renewal', followUps: 'nudge.follow_up', invoiceReminders: 'ledger.invoice_reminder' };

/** One Crew member's settings: on/off, name, tone, and what it may do on its own. */
export function CrewSettings({ agent }: { agent: string }) {
  const { t } = useI18n();
  const [s, setS] = useState<{ canName?: boolean; reviewUrl: string | null; crew: CrewRow[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [planAgents, setPlanAgents] = useState<string[] | null>(null);
  const load = useCallback(() => {
    api<any>('/crew/settings').then(setS).catch(() => undefined);
    api<Billing>('/billing').then((b) => setPlanAgents(b.plan.features.agents)).catch(() => undefined);
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const row = s?.crew.find((c) => c.agent === agent);
  const onPlan = !planAgents || planAgents.includes(agent);
  if (!row) return null;
  const patch = async (body: object) => {
    setErr(null);
    setSaved(false);
    try {
      const r = await api<CrewRow>(`/crew/${agent}`, { method: 'PATCH', body });
      setS((x) => (x ? { ...x, crew: x.crew.map((c) => (c.agent === agent ? r : c)) } : x));
      setSaved(true);
    } catch (e) {
      setErr((e as ApiError).message);
    }
  };
  const saveLink = async (url: string) => {
    setErr(null);
    try {
      await api('/crew/settings/review-link', { method: 'PATCH', body: { url } });
      setSaved(true);
    } catch (e) {
      setErr((e as ApiError).message);
    }
  };
  return (
    <div className="crew-settings stack" data-testid={`crew-settings-${agent}`}>
      {agent !== 'orbit' && (
        <label className="check-line">
          <input type="checkbox" checked={row.enabled} disabled={!onPlan && !row.enabled} onChange={(e) => patch({ enabled: e.target.checked })} />
          <span>{row.enabled ? t('crew.on_label', { name: row.name }) : t('crew.off_label', { name: row.name })}{!onPlan ? ` (${t('powers.upgrade')})` : ''}</span>
        </label>
      )}
      <div className="grid2">
        <label className="field"><span>{t('crew.name')}{s?.canName === false ? ` · ${t('crew.name_pro')}` : ''}</span><input className="input" defaultValue={row.name} maxLength={40} disabled={s?.canName === false} title={s?.canName === false ? t('crew.name_locked') : undefined} onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== row.name && patch({ displayName: e.target.value.trim() })} /></label>
        <label className="field"><span>{t('crew.tone')}</span>
          <select className="input" value={row.personality} onChange={(e) => patch({ personality: e.target.value })}>
            {['friendly', 'formal', 'energetic'].map((p) => <option key={p} value={p}>{t(`crew.tone.${p}`)}</option>)}
          </select>
        </label>
      </div>
      {(PERMS[agent] ?? []).map((k) => (
        <label key={k} className="check-line" data-rule={PERM_RULE[k]}>
          <input type="checkbox" checked={row.permissions?.[k] !== false} disabled={!row.enabled} onChange={(e) => patch({ permissions: { [k]: e.target.checked } })} />
          <span>{t(`crew.perm.${k}`)}</span>
        </label>
      ))}
      {agent === 'nudge' && (
        <label className="field"><span>{t('crew.review_link')}</span>
          <input className="input" type="url" placeholder="https://g.page/r/…/review" defaultValue={s?.reviewUrl ?? ''} onBlur={(e) => e.target.value !== (s?.reviewUrl ?? '') && saveLink(e.target.value.trim())} />
          <small className="muted">{t('crew.review_link_hint')}</small>
        </label>
      )}
      {err && <p className="error small">{err}</p>}
      {saved && !err && <p className="small muted">{t('crew.saved')}</p>}
    </div>
  );
}
