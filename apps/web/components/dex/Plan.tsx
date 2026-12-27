'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { openRazorpayCheckout } from '@/lib/razorpay';
import { TestCheckout, type TestOrder } from '@/components/PlanCrew';
import { Btn, Card, Ic } from '@/components/ui/Ui';
import type { DexView } from './data';
import { Cursor, DexPage } from './parts';

/** What Dex does and costs: try it free first, then add it. */
export function DexPlan({ data, reload, back = '/dex' }: { data: DexView; reload: () => Promise<void>; back?: string }) {
  const { t, money } = useI18n();
  const { me, business } = useSession();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [test, setTest] = useState<TestOrder | null>(null);
  const a = data.access;
  const on = a.paid && !a.ending;
  // Free jobs first; they need a laptop.
  const free = !a.paid && a.freeLeft > 0 && !data.laptop;

  const added = async () => {
    await reload();
    router.replace(data.laptop ? '/dex' : '/dex/pair');
  };
  const buy = async () => {
    setBusy(true);
    setProblem(null);
    setNote(null);
    try {
      const r = await api<any>('/dex/plan', { method: 'POST' });
      if (r.test) return setTest({ orderId: r.orderId, name: 'Dex', amount: r.amount });
      const out = await openRazorpayCheckout({ keyId: r.keyId, subscriptionId: r.subscriptionId, amount: r.amount, currency: r.currency, name: 'Orbit', description: 'Dex', prefill: { name: me?.user.name ?? undefined, email: me?.user.email ?? undefined, contact: me?.user.phone ?? undefined } });
      if (out.status === 'paid') {
        const v = await api<{ pending?: boolean }>('/dex/plan/verify', { body: { razorpay_payment_id: out.razorpay_payment_id, razorpay_subscription_id: out.razorpay_subscription_id, razorpay_signature: out.razorpay_signature } });
        if (v.pending) setNote(t('dex.p.pending'));
        else await added();
      } else if (out.status === 'cancelled') setNote(t('plan.cancelled_checkout'));
      else setProblem(out.status === 'failed' ? out.message : t('dex.p.soon'));
    } catch (e) {
      setProblem((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  const finish = async (outcome: 'paid' | 'failed' | 'cancelled') => {
    const o = test!;
    try {
      if (outcome === 'cancelled') setNote(t('plan.cancelled_checkout'));
      else {
        await api('/dex/plan/test-pay', { body: { orderId: o.orderId, outcome } });
        if (outcome === 'paid') await added();
        else setProblem(t('plan.test_failed'));
      }
    } catch (e) {
      setProblem((e as ApiError).message);
    }
    setTest(null);
  };

  const owner = business?.role === 'owner';
  const foot = on ? <Btn href={data.laptop ? '/dex' : '/dex/pair'}>{t(data.laptop ? 'dex.r.go' : 'dex.r.title')}</Btn>
    : free ? <Btn href="/dex/pair" data-testid="dex-try">{t('dex.p.try', { count: a.freeLeft })}</Btn>
    : <Btn disabled={busy || !owner || !a.canBuy || a.ending} onClick={buy} data-testid="dex-buy">{busy ? t('common.wait') : t('dex.p.buy')}</Btn>;
  const under = on ? t('dex.p.on') : free ? t('dex.p.then', { price: money(a.price) }) : !owner ? t('dex.p.owner') : !a.canBuy ? t('dex.p.soon') : t('dex.p.plus');
  return (
    <DexPage title={t('dex.p.title')} back={back} testid="dex-plan" foot={<>{foot}<p className="dx-under">{under}</p></>}>
      <div className="dx-hero" aria-hidden><i className="dx-wall" /><div>{[80, 64, 72, 40].map((w, i) => <i key={w} style={{ width: `${w}%`, background: i === 2 ? '#f7bfd3' : undefined }} />)}</div><Cursor /></div>
      <div className="dx-title"><h2>{t('dex.p.head')}</h2><p>{t('dex.p.sub')}</p></div>
      <Card>
        <div className="dx-price"><b>{money(a.price)}</b><span>{t('dex.p.month')}</span></div>
        <ul className="dx-ticks">{[t('dex.p.g1', { count: a.cap }), t('dex.p.g2'), t('dex.p.g3')].map((g) => <li key={g}><Ic n="check" size={21} w={2.3} />{g}</li>)}</ul>
      </Card>
      {note && <p className="u-okmsg" role="status">{note}</p>}
      {problem && <p className="u-err" role="alert">{problem}</p>}
      {test && <TestCheckout order={test} onDone={finish} />}
    </DexPage>
  );
}
