'use client';

import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import './premium.css';

export interface Receipt { plan: string; period: string | null; amount: number; reference: string; test: boolean; at: Date }

const PRINT_MS = 2300;

/** Shown once a plan payment has gone through: a small printer feeds out the receipt, a line at a time. */
export function ReceiptPrinter({ receipt, onClose }: { receipt: Receipt; onClose: () => void }) {
  const { t, money, lang } = useI18n();
  const ref = useRef<HTMLDialogElement>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (el && !el.open) el.showModal();
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const id = setTimeout(() => {
      setDone(true);
      try { navigator.vibrate?.(12); } catch { /* not on this device */ }
    }, calm ? 0 : PRINT_MS);
    return () => { clearTimeout(id); el?.close(); };
  }, []);
  const total = money(receipt.amount);
  // Bars drawn from the reference, so each receipt looks different. Decoration only: it is not scannable.
  const bars = [...receipt.reference.padEnd(24, '7')].slice(-24).map((c) => 1 + (c.charCodeAt(0) % 3));
  return (
    <dialog ref={ref} className="receipt-dialog" aria-label={t('receipt.title')} data-testid="receipt" onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <div className="rp">
        <div className="rp-machine">
          <div className="rp-screen">
            <div className="rp-line"><b>{receipt.plan}</b><small>{t('receipt.total')}</small></div>
            <div className="rp-line"><span>{receipt.period ?? ''}</span><b>{total}</b></div>
            <div className={`rp-state ${done ? 'ok' : ''}`} role="status">
              <i aria-hidden>{done && <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>}</i>
              {t(done ? 'receipt.done' : 'receipt.printing')}
            </div>
          </div>
          <span className="rp-slot" aria-hidden />
        </div>
        <div className="rp-feed">
          <div className="rp-paper" style={{ animationDuration: `${PRINT_MS}ms` }}>
            <svg className="rp-logo" width="30" height="30" viewBox="0 0 64 64" aria-hidden><circle cx="32" cy="32" r="11" fill="currentColor" /><ellipse cx="32" cy="32" rx="27" ry="10" fill="none" stroke="currentColor" strokeWidth="3.5" transform="rotate(-24 32 32)" /></svg>
            {receipt.test && <p className="rp-test">{t('receipt.test')}</p>}
            <hr />
            <div className="rp-line"><b>{receipt.plan}</b><b>{total}</b></div>
            {receipt.period && <small>{receipt.period}</small>}
            <hr />
            <div className="rp-line rp-total"><b>{t('receipt.paid')}</b><b>{total}</b></div>
            <hr />
            <div className="rp-line"><span>{t('receipt.ref')}</span><span className="rp-ref">{receipt.reference}</span></div>
            <div className="rp-line"><span>{t('receipt.with')}</span><span>{receipt.test ? t('receipt.test_method') : 'Razorpay'}</span></div>
            <div className="rp-line"><span>{t('receipt.date')}</span><span>{new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(receipt.at)}</span></div>
            <div className="rp-bars" aria-hidden>{bars.map((w, i) => <i key={i} style={{ width: w, marginRight: 1 + ((w * i) % 3) }} />)}</div>
          </div>
        </div>
        <button type="button" className={`rp-close ${done ? 'show' : ''}`} onClick={onClose} data-testid="receipt-close">{t('receipt.close')}</button>
      </div>
    </dialog>
  );
}
