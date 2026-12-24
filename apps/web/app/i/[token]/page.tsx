'use client';

import '@/components/shop/shop.css';
import './invoice.css';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiUrl } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Btn, Card, List, Row, Val } from '@/components/ui/Ui';
import { OpenPage } from '@/components/ui/Open';

/** The customer's invoice: what it is for, a Pay button while unpaid, and the full tax invoice as a printed page or PDF. */
export default function PublicInvoice() {
  const { token } = useParams<{ token: string }>();
  const { t, money, lang } = useI18n();
  const [inv, setInv] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch(`${apiUrl()}/public/invoices/${encodeURIComponent(token)}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error?.message ?? t('chat.error'));
        setInv(d);
      })
      .catch((e) => setError(e.message));
  }, [token, t]);

  if (error) return <OpenPage customer><Card><div className="u-empty" role="alert">{error}</div></Card></OpenPage>;
  if (!inv) return <OpenPage customer busy><div className="u-sk" style={{ height: 110 }} /><div className="u-sk" style={{ height: 200 }} /></OpenPage>;
  const date = (iso: string | null) => (iso ? new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso)) : '');
  const m = (n: number) => money(n, inv.currency);
  const registered = !!inv.seller?.gstin;
  const seller = inv.seller?.legalName || inv.seller?.name;
  const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(iso));
  const due: { text: string; tone: string } = inv.status === 'paid' ? { text: inv.paidAt ? t('inv.paid_on', { date: date(inv.paidAt) }) : t('money.status.paid'), tone: 'ok' }
    : inv.status === 'cancelled' ? { text: t('money.status.cancelled'), tone: '' }
      : !inv.dueAt ? { text: '', tone: '' }
        : day(inv.dueAt) === day(new Date().toISOString()) ? { text: t('inv.due_today'), tone: 'attn' }
          : new Date(inv.dueAt) < new Date() ? { text: t('inv.was_due', { date: date(inv.dueAt) }), tone: 'attn' } : { text: t('inv.due_on', { date: date(inv.dueAt) }), tone: '' };
  const taxes: [string, number][] = !registered ? [] : inv.tax?.interState ? [['IGST', inv.tax.igst]] : [['CGST', inv.tax?.cgst ?? 0], ['SGST', inv.tax?.sgst ?? 0]];
  return (
    <>
      <OpenPage customer testId="invoice" className="iv" foot={inv.payUrl ? <><Btn here href={inv.payUrl} data-testid="invoice-pay">{t('inv.pay', { amount: m(inv.total) })}</Btn><p className="op-foot-text">{t('inv.pay_ways')}</p></> : undefined}>
        <header className="iv-top"><div>{inv.seller?.name ?? seller}</div><h1>{m(inv.total)}</h1>{due.text && <p className={due.tone}>{due.text}</p>}</header>
        <List className="iv-total">
          {inv.lines.map((l: any, i: number) => <Row key={i} t={l.description} sub={l.qty > 1 ? `${l.qty} × ${m(l.unitPrice)}` : undefined} end={<Val>{m(registered ? l.taxable : l.amount)}</Val>} />)}
          {taxes.map(([k, v]) => <Row key={k} plain t={k} end={<Val mut>{m(v)}</Val>} />)}
          <Row t={t('money.total')} end={<Val>{m(inv.total)}</Val>} />
        </List>
        <List>
          {inv.customer?.name && <Row plain t={t('inv.for')} end={<Val mut>{inv.customer.name}</Val>} />}
          <Row plain t={registered ? t('inv.tax_invoice') : t('inv.invoice')} end={<Val mut>{inv.number}</Val>} />
          <Row plain t={t('inv.download')} onClick={() => window.print()} data-testid="invoice-print" />
          {inv.slug && <Row plain t={t('public.ask')} href={`/${inv.slug}?chat=1`} />}
        </List>
        {inv.seller?.notes && <p className="u-small" style={{ whiteSpace: 'pre-line' }}>{inv.seller.notes}</p>}
        <p className="op-small">{t('inv.powered')}</p>
      </OpenPage>
      <div className="inv-page" aria-hidden>
      <article className="inv-sheet" data-testid="invoice-paper">
        <header className="inv-head">
          <div>
            <h1>{inv.seller?.legalName || inv.seller?.name}</h1>
            {inv.seller?.legalName && inv.seller?.legalName !== inv.seller?.name && <div className="muted">{inv.seller.name}</div>}
            {inv.seller?.address && <div>{inv.seller.address}</div>}
            {inv.seller?.gstin && <div>GSTIN: <b>{inv.seller.gstin}</b></div>}
            {(inv.seller?.phone || inv.seller?.email) && <div className="muted">{[inv.seller.phone, inv.seller.email].filter(Boolean).join(' · ')}</div>}
          </div>
          <div className="inv-title">
            <h2>{registered ? t('inv.tax_invoice') : t('inv.invoice')}</h2>
            <div>{inv.number}</div>
            {inv.status === 'paid' && <span className="stamp paid">{t('money.status.paid')}</span>}
            {inv.status === 'cancelled' && <span className="stamp cancelled">{t('money.status.cancelled')}</span>}
          </div>
        </header>
        <section className="inv-meta">
          <div><span className="muted">{t('inv.bill_to')}</span><b>{inv.customer?.name ?? ''}</b>{inv.customer?.gstin && <div>GSTIN: {inv.customer.gstin}</div>}</div>
          <div><span className="muted">{t('inv.date')}</span><b>{date(inv.issuedAt)}</b></div>
          <div><span className="muted">{t('inv.due')}</span><b>{date(inv.dueAt)}</b></div>
          {registered && inv.placeOfSupplyName && <div><span className="muted">{t('inv.place')}</span><b>{inv.placeOfSupplyName} ({inv.placeOfSupply})</b></div>}
        </section>
        <table className="inv-table">
          <thead>
            <tr><th>{t('inv.item')}</th><th className="num">{t('inv.qty')}</th><th className="num">{t('inv.rate')}</th>{registered && <th className="num">{t('money.taxable')}</th>}{registered && <th className="num">GST</th>}<th className="num">{t('inv.amount')}</th></tr>
          </thead>
          <tbody>
            {inv.lines.map((l: any, i: number) => (
              <tr key={i}><td>{l.description}</td><td className="num">{l.qty}</td><td className="num">{m(l.unitPrice)}</td>{registered && <td className="num">{m(l.taxable)}</td>}{registered && <td className="num">{l.taxRate}%</td>}<td className="num">{m(l.amount)}</td></tr>
            ))}
          </tbody>
        </table>
        <section className="inv-totals">
          {registered && <div><span>{t('money.taxable')}</span><span>{m(inv.subtotal)}</span></div>}
          {registered && (inv.tax?.interState ? <div><span>IGST</span><span>{m(inv.tax.igst)}</span></div> : (
            <><div><span>CGST</span><span>{m(inv.tax?.cgst ?? 0)}</span></div><div><span>SGST</span><span>{m(inv.tax?.sgst ?? 0)}</span></div></>
          ))}
          <div className="grand"><span>{t('money.total')}</span><span>{m(inv.total)}</span></div>
        </section>
        {inv.seller?.notes && <p className="inv-notes">{inv.seller.notes}</p>}
      </article>
      </div>
    </>
  );
}
