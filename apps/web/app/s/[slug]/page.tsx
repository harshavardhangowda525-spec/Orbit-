'use client';

import '@/components/shop/shop.css';
import './scan.css';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiUrl } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Btn, Card, Chip, Field, Ic } from '@/components/ui/Ui';
import { Done, OpenPage, Title } from '@/components/ui/Open';
import { openRazorpayCheckout } from '@/lib/razorpay';

interface Scan {
  name: string; slug: string; timezone: string; currency: string; address: string | null; photo: string | null;
  open: { now: boolean; until: string | null }; nextFree: string | null; bookUrl: string; chatUrl: string; reviewUrl: string | null;
  pay: { ready: boolean; razorpay?: boolean; upi?: boolean }; rating: { average: number; count: number } | null; orbitBranding: boolean;
}

/** What a customer sees after scanning the counter QR: Book, Pay (Razorpay Checkout or UPI), Review, Chat. */
export default function ScanPage() {
  const { slug } = useParams<{ slug: string }>();
  const { t, lang, money } = useI18n();
  const [s, setS] = useState<Scan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [amount, setAmount] = useState('');
  const [upi, setUpi] = useState<{ link: string; qrSvg: string } | null>(null);
  const [paidAmount, setPaidAmount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch(`${apiUrl()}/public/businesses/${encodeURIComponent(slug)}/scan`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error?.message ?? t('chat.error'));
        setS(d);
      })
      .catch((e) => setError(e.message));
  }, [slug, t]);
  const time = (iso: string) => new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: s?.timezone }).format(new Date(iso));
  const hhmm = (v: string) => new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' }).format(new Date(`2026-01-01T${v === '24:00' ? '23:59' : v}:00Z`));
  const makeUpi = async (n: number) => {
    const r = await fetch(`${apiUrl()}/public/businesses/${encodeURIComponent(slug)}/scan/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ amount: n }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d?.error?.message ?? t('chat.error'));
    setUpi(d);
    if (/android|iphone|ipad/i.test(navigator.userAgent)) window.location.href = d.link;
  };
  const submitPay = async () => {
    const n = Number(amount.replace(/[^\d.]/g, ''));
    if (!(n > 0)) return;
    setBusy(true);
    setError(null);
    try {
      if (s?.pay.razorpay) {
        const r = await fetch(`${apiUrl()}/public/businesses/${encodeURIComponent(slug)}/scan/create-order`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ amount: n }),
        });
        const ord = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(ord?.error?.message ?? t('chat.error'));
        const out = await openRazorpayCheckout({
          keyId: ord.keyId,
          orderId: ord.order_id,
          amount: ord.amount,
          currency: ord.currency ?? s.currency,
          name: ord.name ?? s.name,
        });
        if (out.status === 'paid') {
          const vr = await fetch(`${apiUrl()}/public/businesses/${encodeURIComponent(slug)}/scan/verify-payment`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              razorpay_order_id: out.razorpay_order_id,
              razorpay_payment_id: out.razorpay_payment_id,
              razorpay_signature: out.razorpay_signature,
            }),
          });
          const vd = await vr.json().catch(() => ({}));
          if (!vr.ok) throw new Error(vd?.error?.message ?? t('chat.error'));
          setPaidAmount(vd.amount ?? n);
          return;
        }
        if (out.status === 'cancelled') return;
        if (out.status === 'failed') {
          setError(out.message);
          return;
        }
        if (s.pay.upi) {
          await makeUpi(n);
          return;
        }
        throw new Error(t('chat.error'));
      }
      await makeUpi(n);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (error && !s) return <OpenPage customer><Card><div className="u-empty" role="alert">{error}</div></Card></OpenPage>;
  if (!s) return <OpenPage customer busy><div className="u-sk" style={{ height: 70 }} /><div className="u-sk" style={{ height: 216 }} /></OpenPage>;
  const reset = () => { setPaidAmount(null); setUpi(null); setPaying(false); setAmount(''); setError(null); };
  const value = Number(amount.replace(/[^\d.]/g, ''));

  if (paidAmount != null) {
    return (
      <OpenPage customer testId="scan-page" foot={<Btn onClick={reset}>{t('common.done')}</Btn>}>
        <div className="op-hero" data-testid="scan-paid"><Done /><Title center sub={t('scan.paid_sub', { business: s.name })}>{t('scan.paid_amount', { amount: money(paidAmount, s.currency) })}</Title></div>
      </OpenPage>
    );
  }
  if (upi) {
    return (
      <OpenPage customer testId="scan-page">
        <div className="sc-upi" data-testid="scan-upi">
          <Title center sub={t('scan.upi_open')}>{money(value, s.currency)}</Title>
          <Card><div className="sc-qr" dangerouslySetInnerHTML={{ __html: upi.qrSvg }} role="img" aria-label={t('day.upi_qr')} /></Card>
          <a className="u-btn main" href={upi.link}>{t('scan.open_upi')}</a>
          <Btn kind="text" onClick={reset}>{t('common.back')}</Btn>
        </div>
      </OpenPage>
    );
  }
  if (paying) {
    return (
      <OpenPage customer testId="scan-page" foot={<><Btn type="submit" form="scan-pay" disabled={busy || !(value > 0)}>{s.pay.razorpay ? t('scan.pay_online') : t('scan.pay_now')}</Btn><Btn kind="text" onClick={reset}>{t('common.back')}</Btn></>}>
        <form id="scan-pay" className="u-page" onSubmit={(e) => { e.preventDefault(); if (value > 0 && !busy) void submitPay(); }}>
          <Title sub={s.name}>{t('scan.how_much')}</Title>
          <Field label={t('inv.amount')}><input className="u-input sc-amount" inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="₹500" data-testid="scan-amount" /></Field>
          {error && <p className="u-err" role="alert">{error}</p>}
        </form>
      </OpenPage>
    );
  }
  return (
    <OpenPage customer testId="scan-page">
      <header className="sh-head">
        <h1>{s.name}</h1>
        {s.address && <p>{s.address}</p>}
        <div className="sh-facts">
          <Chip tone={s.open.now ? 'ok' : 'attn'}>{s.open.now ? (s.open.until ? t('public.open_until', { time: hhmm(s.open.until) }) : t('public.open')) : t('public.closed')}</Chip>
          {s.rating && <span><Ic n="star" size={18} /><span><b>{s.rating.average.toFixed(1)}</b>, {t('public.reviews', { count: s.rating.count })}</span></span>}
        </div>
      </header>
      <div className="op-tiles">
        <a className="op-tile" href={s.bookUrl} data-testid="scan-book"><Ic n="cal" size={26} /><span>{t('scan.book')}<small>{s.nextFree ? t('scan.next_free', { time: time(s.nextFree) }) : t('scan.see_times')}</small></span></a>
        <button type="button" className="op-tile" onClick={() => setPaying(true)} disabled={!s.pay.ready} data-testid="scan-pay"><Ic n="money" size={26} /><span>{t('scan.pay')}<small>{s.pay.ready ? t('scan.pay_sub') : t('scan.pay_counter')}</small></span></button>
        <a className="op-tile" href={s.reviewUrl ?? `https://www.google.com/search?q=${encodeURIComponent(`${s.name} ${s.address ?? ''} reviews`)}`} target="_blank" rel="noopener" data-testid="scan-review"><Ic n="star" size={26} /><span>{t('scan.review')}<small>{t('scan.review_sub')}</small></span></a>
        <a className="op-tile" href={s.chatUrl} target="_blank" rel="noopener" data-testid="scan-chat"><Ic n="chat" size={26} /><span>{t('scan.chat')}<small>{t('scan.chat_sub')}</small></span></a>
      </div>
      {s.orbitBranding && <p className="op-small">{t('scan.powered')}</p>}
    </OpenPage>
  );
}
