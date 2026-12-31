'use client';

import './plan.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { BillingPeriod } from '@orbit/shared';
import { useBridgeNav } from '@/lib/bridge-nav';
import { BarHead } from './ui/Head';
import { Btn, Card, Field, Ic, List, Meter, Page, Row, Sec, Seg, Sheet, Small } from './ui/Ui';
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
  subscription: { planCode: string; billingPeriod?: BillingPeriod; status: string; url: string | null; currentEnd: string | null; cancelAtCycleEnd: boolean } | null; billing: boolean; testMode?: boolean; graceUntil?: string | null;
}
export interface TestOrder { orderId: string; code?: string; name: string; amount: number; period?: BillingPeriod }

/** Plan: what the business is on, this month's use, and upgrading via Razorpay Standard Checkout. */
export function PlanView() {
  const { t, money, lang } = useI18n();
  const { back, phone } = useBridgeNav();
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
  // The plan they are on is offered again only when its payment ran out and it is about to end.
  const shown = b?.plans.filter((p) => (p.code !== b.plan.code || !!b.graceUntil) && !p.features.customPricing) ?? [];
  // Start on the next plan up; that is the one most owners want to look at.
  const next = (b?.graceUntil && shown.find((p) => p.code === b.plan.code)) || (shown.find((p) => p.prices.INR > (b?.plan.prices.INR ?? 0)) ?? shown[0]);
  const [pick, setPick] = useState<string | null>(null);
  const [talk, setTalk] = useState(false);
  const loc = lang === 'en' ? 'en-IN' : `${lang}-IN`;
  const bar = <BarHead root title={t('nav.plan')} onBack={back} />;
  if (!b) return <Page className="plan">{bar}{msg ? <p className="u-err" role="alert">{msg}</p> : <div className="u-sk" style={{ height: 320 }} aria-busy="true" />}</Page>;
  const lim = b.plan.limits;
  const m = b.meters;
  const day = (iso: string) => new Date(iso).toLocaleDateString(loc, { day: 'numeric', month: 'short' });
  const when = (iso?: string) => (iso ? t('plan.resets_at', { time: new Date(iso).toLocaleString(loc, { weekday: 'short', hour: 'numeric', minute: '2-digit' }) }) : undefined);
  const price = (p: Plan) => p.billingPrices?.monthly ?? p.prices.INR;
  const sub = b.subscription?.status === 'active' ? b.subscription : null;
  const gains = (p: Plan) => {
    const l = p.limits;
    const crew = p.features.agents.filter((a) => a !== 'orbit');
    const more = crew.filter((a) => !b.plan.features.agents.includes(a));
    const names = (x: string[]) => new Intl.ListFormat(loc, { type: 'conjunction' }).format(x.map((a) => t(`agent.${a}.name`)));
    return [
      l.aiConversationsPerMonth != null ? t('plan.ai_month_n', { n: l.aiConversationsPerMonth.toLocaleString(loc) }) : l.aiConversationsPerDay != null ? t('plan.ai_day_n', { n: l.aiConversationsPerDay }) : t('plan.ai_unlimited'),
      l.callMinutesPerMonth > 0 ? t('plan.calls_n', { n: l.callMinutesPerMonth }) : null,
      l.staffCalendars == null ? t('plan.staff_unlimited') : t('plan.staff_n', { n: l.staffCalendars, count: l.staffCalendars }),
      price(p) > b.plan.prices.INR ? (more.length ? t('plan.adds', { names: names(more) }) : null) : t('plan.crew', { names: names(crew) }),
      p.code === 'business' ? t('plan.brand') : null,
    ].filter((x): x is string => !!x);
  };
  const meter = (key: string, label: string, used: number, cap: number | null, note?: string) => (
    <div className="pl-meter" data-testid={key}>
      <div><span>{label}</span><span>{cap != null ? t('plan.used_of', { used: used.toLocaleString(loc), cap: cap.toLocaleString(loc) }) : t('plan.used', { used: used.toLocaleString(loc) })}</span></div>
      {cap != null && <Meter value={used} max={cap} tone={used >= cap ? 'full' : ''} />}
      {note && cap != null && used >= cap * 0.8 && <small>{note}</small>}
    </div>
  );
  const card = (p: Plan, main: boolean) => (
    <Card key={p.code} className="plan-card" data-plan={p.code}>
      <div className="pl-head"><b className="plan-name">{p.name}</b><span><b>{money(price(p))}</b> {t('plan.a_month')}</span></div>
      <ul className="pl-ticks">{gains(p).map((g) => <li key={g}><Ic n="check" size={20} w={2.3} />{g}</li>)}</ul>
      {owner && p.prices.INR > 0 && <Btn kind={main ? 'main' : 'soft'} disabled={!!busy} onClick={() => choose(p)}>{busy === p.code ? t('common.wait') : t('plan.choose', { plan: p.name })}</Btn>}
    </Card>
  );
  const chosen = shown.find((p) => p.code === pick) ?? next;
  const custom = b.plans.find((p) => p.features.customPricing && p.code !== b.plan.code);
  const rows = [
    custom && owner && <Row key="ent" t={custom.name} sub={t('plan.talk_sub')} onClick={() => setTalk(true)} data-testid="plan-talk" />,
    sub?.url && <Row key="bills" plain t={t('plan.bills')} href={sub.url} />,
    owner && sub && !sub.cancelAtCycleEnd && <Row key="end" plain bad t={t('plan.cancel')} go={false} onClick={() => setEnding('ask')} data-testid="plan-cancel" />,
  ].filter(Boolean);
  return (
    <Page className="plan" data-testid="plan">
      {bar}
      {receipt && <ReceiptPrinter receipt={receipt} onClose={() => setReceipt(null)} />}
      {ending && <HoldDialog title={t('plan.cancel')} body={t('plan.cancel_confirm')} action={t('plan.hold_cancel')} busy={ending === 'busy'} error={endError} onConfirm={cancel} onClose={() => { setEnding(null); setEndError(null); }} />}
      {testOrder && <TestCheckout order={testOrder} onDone={finishTest} />}
      {selected && <BillingPeriodDialog plan={selected} onClose={() => setSelected(null)}
        onCheckout={(period, amount) => { setSelected(null); void upgrade(selected.code, period, amount); }}
        onRequested={() => { setSelected(null); setMsg(null); setOkMsg(t('plan.quote_sent')); }} />}
      {talk && custom && <TalkToUs plan={custom} onClose={() => setTalk(false)} onSent={() => { setTalk(false); setMsg(null); setOkMsg(t('plan.quote_sent')); }} />}
      {msg && <p role="alert" className="u-err">{msg}</p>}
      {okMsg && !msg && <p role="status" className="u-okmsg" data-testid="plan-ok">{okMsg}</p>}
      <Sec title={t('plan.your_plan')} end={b.testMode ? <span className="u-chip attn" data-testid="billing-test-mode">{t('plan.test_mode')}</span> : undefined} className="pl-now">
        <Card className="plan-card current" data-plan={b.plan.code}>
          <div className="pl-head"><b className="plan-name">{b.plan.name}</b>{b.plan.features.customPricing ? <span>{t('plan.custom_price')}</span> : <span><b>{money(price(b.plan))}</b> {t('plan.a_month')}</span>}</div>
          {sub && <p className="u-small">{[sub.billingPeriod && t(`plan.option_${sub.billingPeriod}`), sub.currentEnd && t(sub.cancelAtCycleEnd ? 'plan.ends' : 'plan.renews', { date: day(sub.currentEnd) })].filter(Boolean).join(', ')}</p>}
          {m?.today.cap != null && meter('meter-today', t('plan.m_today'), m.today.used, m.today.cap, when(m.today.resetsAt))}
          {m && meter('meter-month', t('plan.m_month'), m.month.used, m.month.cap, when(m.month.resetsAt))}
          {meter('meter-staff', t('plan.staff'), b.usage.staff, lim.staffCalendars)}
          {m && m.wallet > 0 && <p className="u-small">{t('plan.wallet', { amount: money(m.wallet) })}</p>}
        </Card>
      </Sec>
      {next && chosen && (phone ? (
        <Sec title={t('plan.further')} data-testid="plan-next">
          <Seg label={t('plan.further')} items={shown.map((p) => ({ k: p.code, label: p.name }))} value={chosen.code} onChange={setPick} attr="data-pick" />
          {card(chosen, chosen.prices.INR > b.plan.prices.INR)}
        </Sec>
      ) : (
        <Sec title={t('plan.others')} data-testid="plan-next"><div className="pl-grid">{shown.map((p) => card(p, p === next))}</div></Sec>
      ))}
      {rows.length > 0 && <List className="pl-now">{rows}</List>}
      {!b.billing && <Small>{t('plan.no_billing')}</Small>}
    </Page>
  );
}

/** Many shops: ask the Orbit team for a price. They get a note in their console and write back. */
function TalkToUs({ plan, onClose, onSent }: { plan: Plan; onClose: () => void; onSent: () => void }) {
  const { t } = useI18n();
  const [details, setDetails] = useState('');
  const [requestId] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/billing/contact-sales', { body: { plan: plan.code, requestId, details } });
      onSent();
    } catch (x) {
      setError((x as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <Sheet title={plan.name} onClose={onClose} testId="talk-form">
      <form className="u-stack" onSubmit={send}>
        <Field label={t('plan.bulk_details')}><textarea className="u-input" rows={4} maxLength={800} value={details} onChange={(e) => setDetails(e.target.value)} /></Field>
        {error && <p className="u-err">{error}</p>}
        <Btn type="submit" disabled={busy}>{busy ? t('common.wait') : t('plan.request_quote')}</Btn>
      </form>
    </Sheet>
  );
}

/** Test mode only: stands in for the Razorpay window. The owner picks the outcome; nothing is charged. */
export function TestCheckout({ order, onDone }: { order: TestOrder; onDone: (outcome: 'paid' | 'failed' | 'cancelled') => Promise<void> }) {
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
