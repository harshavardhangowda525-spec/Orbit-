'use client';

import '@/components/growth/growth.css';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiUrl } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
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

  if (error && !s) return <div className="g-public"><main><p className="error">{error}</p></main></div>;
  if (!s) return <div className="g-public"><main><p className="muted">{t('common.loading')}</p></main></div>;
  return (
    <div className="g-public" data-testid="scan-page">
      <main>
        <div className="g-scan-head">
          <div className="logo" aria-hidden>{s.photo ? <img src={s.photo} alt="" /> : s.name[0]?.toUpperCase()}</div>
          <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <b style={{ fontSize: 22 }}>{s.name}</b>
            <span style={{ fontSize: 14, fontWeight: 700 }}>{s.open.now ? t('scan.open_until', { time: s.open.until ? hhmm(s.open.until) : '' }) : t('scan.closed_now')}</span>
          </div>
        </div>
        {!paying ? (
          <>
            <div className="g-scan-grid">
              <a href={s.bookUrl} style={{ background: '#E9E6FF', animationDelay: '.05s' }} data-testid="scan-book">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#5B4CE0" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="4" width="18" height="17" rx="3" /><path d="M8 2v4M16 2v4M3 10h18" /></svg>
                <span><b>{t('scan.book')}</b><span>{s.nextFree ? t('scan.next_free', { time: time(s.nextFree) }) : t('scan.see_times')}</span></span>
              </a>
              <button onClick={() => setPaying(true)} style={{ background: '#D7F7EA', animationDelay: '.12s' }} disabled={!s.pay.ready} data-testid="scan-pay">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#1E7A57" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="2" y="6" width="20" height="13" rx="3" /><path d="M2 10h20M6 15h4" /></svg>
                <span><b>{t('scan.pay')}</b><span>{s.pay.ready ? t('scan.pay_sub') : t('scan.pay_counter')}</span></span>
              </button>
              <a href={s.reviewUrl ?? `https://www.google.com/search?q=${encodeURIComponent(`${s.name} ${s.address ?? ''} reviews`)}`} target="_blank" rel="noopener" style={{ background: '#FFF1D1', animationDelay: '.19s' }} data-testid="scan-review">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#A36A00" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" /></svg>
                <span><b>{t('scan.review')}</b><span>{t('scan.review_sub')}</span></span>
              </a>
              <a href={s.chatUrl} target="_blank" rel="noopener" style={{ background: '#FFE3EF', animationDelay: '.26s' }} data-testid="scan-chat">
                <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#B0306B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M21 12a9 9 0 0 1-13.5 7.8L3 21l1.2-4.4A9 9 0 1 1 21 12z" /></svg>
                <span><b>{t('scan.chat')}</b><span>{t('scan.chat_sub')}</span></span>
              </a>
            </div>
            {s.rating && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 16, borderRadius: 20, background: '#fff', border: '1px solid #DCD8EE' }}>
                <b style={{ fontSize: 26, color: '#A36A00' }}>{s.rating.average}★</b>
                <span style={{ fontSize: 14, color: '#4C4870' }}>{t('scan.rating', { count: s.rating.count })}</span>
              </div>
            )}
            {s.address && <p style={{ margin: 0, fontSize: 13, color: '#4C4870', textAlign: 'center' }}>{s.address}</p>}
          </>
        ) : paidAmount != null ? (
          <div className="g-paid" data-testid="scan-paid">
            <b style={{ fontSize: 30, color: '#1E7A57' }}>{money(paidAmount, s.currency)} ✓</b>
            <b>{t('scan.paid_title')}</b>
            <span style={{ color: '#4C4870', textAlign: 'center' }}>{t('scan.paid_sub', { business: s.name })}</span>
            <button className="btn primary g-big" onClick={() => { setPaidAmount(null); setPaying(false); setAmount(''); }}>{t('common.back')}</button>
          </div>
        ) : upi ? (
          <div className="g-paid" data-testid="scan-upi">
            <b style={{ fontSize: 30 }}>{money(Number(amount.replace(/[^\d.]/g, '')), s.currency)}</b>
            <span style={{ color: '#4C4870' }}>{t('scan.upi_open')}</span>
            <div className="g-qr" dangerouslySetInnerHTML={{ __html: upi.qrSvg }} role="img" aria-label={t('day.upi_qr')} />
            <a className="btn primary g-big block" href={upi.link}>{t('scan.open_upi')}</a>
            <button className="link-btn" onClick={() => { setUpi(null); setPaying(false); setAmount(''); }}>{t('common.back')}</button>
          </div>
        ) : (
          <form className="stack" onSubmit={(e) => { e.preventDefault(); submitPay(); }} style={{ padding: '10px 0' }}>
            <label htmlFor="amt" style={{ fontWeight: 800, fontSize: 20 }}>{t('scan.how_much')}</label>
            <input id="amt" className="input" inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="₹ 500" style={{ fontSize: 28, fontWeight: 800, minHeight: 64 }} data-testid="scan-amount" />
            <button className="btn primary g-big" disabled={busy || !(Number(amount.replace(/[^\d.]/g, '')) > 0)}>{s.pay.razorpay ? t('scan.pay_online') : t('scan.pay_now')}</button>
            <button type="button" className="link-btn" onClick={() => { setError(null); setPaying(false); }}>{t('common.back')}</button>
            {error && <p className="error small">{error}</p>}
          </form>
        )}
        {s.orbitBranding && <p style={{ margin: '8px 0 0', fontSize: 12, color: '#625E80', textAlign: 'center' }}>{t('scan.powered')}</p>}
      </main>
    </div>
  );
}
