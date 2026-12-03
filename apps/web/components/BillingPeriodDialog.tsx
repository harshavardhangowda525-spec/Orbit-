'use client';

import { useEffect, useRef, useState } from 'react';
import type { BillingPeriod } from '@orbit/shared';
import { useI18n } from '@/lib/i18n';
import { api, ApiError } from '@/lib/api';

export interface PeriodPlan {
  code: string;
  name: string;
  billingPrices: Record<BillingPeriod, number>;
}

export function BillingPeriodDialog({ plan, onClose, onCheckout, onRequested }: {
  plan: PeriodPlan;
  onClose: () => void;
  onCheckout: (period: BillingPeriod, amountPaise: number) => void;
  onRequested: () => void;
}) {
  const { t, money } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState<BillingPeriod | 'custom'>('monthly');
  const [details, setDetails] = useState('');
  const [requestId] = useState(() => crypto.randomUUID());
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const submit = async () => {
    if (choice !== 'custom') {
      onCheckout(choice, Math.round(plan.billingPrices[choice] * 100));
      return;
    }
    setSending(true);
    setError('');
    try {
      await api('/billing/contact-sales', { body: { plan: plan.code, requestId, details } });
      onRequested();
    } catch (e) {
      setError((e as ApiError).message);
      setSending(false);
    }
  };
  return (
    <dialog ref={dialog} className="billing-period-dialog" aria-labelledby="billing-period-title"
      onCancel={(e) => { e.preventDefault(); if (!sending) onClose(); }}
      onClick={(e) => { if (e.target === e.currentTarget && !sending) onClose(); }}>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
        <div className="billing-period-head">
          <h2 id="billing-period-title">{t('plan.choose', { plan: plan.name })}</h2>
          <button type="button" className="link-btn" aria-label={t('common.close')} disabled={sending} onClick={onClose}>×</button>
        </div>
        <fieldset disabled={sending}>
          <legend>{t('plan.billing_period')}</legend>
          {(['monthly', 'yearly', 'custom'] as const).map((period) => (
            <label className="billing-period-option" key={period}>
              <input type="radio" name="billing-period" value={period} checked={choice === period} onChange={() => setChoice(period)} />
              <span><strong>{t(`plan.option_${period}`)}</strong><small>{t(`plan.term_${period}`)}</small></span>
              {period !== 'custom' && <b>{money(plan.billingPrices[period])}</b>}
            </label>
          ))}
        </fieldset>
        {choice === 'custom' ? <label className="stack small">{t('plan.bulk_details')}
          <textarea rows={2} maxLength={800} value={details} disabled={sending} onChange={(e) => setDetails(e.target.value)} />
        </label> : <p className="small">{t(`plan.summary_${choice}`, { amount: money(plan.billingPrices[choice]) })}</p>}
        {error && <p role="alert" className="error">{error}</p>}
        <button type="submit" className="btn primary" disabled={sending}>
          {t(sending ? 'common.wait' : choice === 'custom' ? 'plan.request_quote' : 'plan.to_checkout')}
        </button>
      </form>
    </dialog>
  );
}
