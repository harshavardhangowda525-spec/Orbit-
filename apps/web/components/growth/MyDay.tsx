'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useLoad } from '@/lib/useLoad';
import { useLive, ownerLiveQuery } from '@/lib/live';
import './growth.css';

interface Booking { id: string; start: string; end: string; status: string; price: number | null; arrivedAt: string | null; lateMinutes: number; confirmed: boolean; service: string; staff: string | null; customer: string | null; phone: string | null; firstVisit: boolean; paidBy: string | null }
interface Day { date: string; timezone: string; currency: string; business: string; me: { name: string | null; linked: boolean }; upiReady: boolean; collected: number; bookings: Booking[] }

/**
 * "My day" for a team member: one big card for who's next, Arrived → Done & collect
 * (UPI QR, cash or later), the rest of the day below, and what they collected.
 */
export function MyDay() {
  const { t, money, lang } = useI18n();
  const { data, reload } = useLoad<Day>('/team/day');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pay, setPay] = useState<{ booking: Booking; qr: { ready: boolean; qrSvg?: string; link?: string; amount?: number } | null } | null>(null);
  useLive(ownerLiveQuery(), (e) => (e.type === 'booking.changed' || e.type === 'stats.changed') && reload());

  const open = useMemo(() => (data?.bookings ?? []).filter((b) => ['pending', 'confirmed'].includes(b.status)), [data]);
  const cur = open[0] ?? null;
  const later = open.slice(1);
  const doneCount = (data?.bookings ?? []).length - open.length;
  const time = (iso: string) => new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { hour: 'numeric', minute: '2-digit', timeZone: data?.timezone }).format(new Date(iso));
  const cur$ = data?.currency ?? 'INR';

  const act = useCallback(async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await reload();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  }, [reload]);

  const collect = async (b: Booking) => {
    setPay({ booking: b, qr: null });
    try {
      setPay({ booking: b, qr: await api(`/team/bookings/${b.id}/upi`) });
    } catch {
      setPay({ booking: b, qr: { ready: false } });
    }
  };
  const finish = (paid: 'upi' | 'cash' | 'later') => pay && act(async () => {
    await api(`/team/bookings/${pay.booking.id}/done`, { body: { paid } });
    setPay(null);
  });
  useEffect(() => {
    if (!pay) return;
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setPay(null);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [pay]);

  if (!data) return <section className="stack"><div className="card muted">{t('common.loading')}</div></section>;
  const arc = 2 * Math.PI * 46;
  return (
    <section className="g-day" data-testid="my-day">
      <div className="row between">
        <div>
          <div className="small muted">{new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${data.date}T12:00:00Z`))}</div>
          <h2 style={{ margin: 0 }}>{t('day.hi', { name: data.me.name ?? '' })}</h2>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="small muted">{t('day.collected')}</div>
          <b key={data.collected} className="g-collected" style={{ fontSize: 24, display: 'inline-block' }} data-testid="day-collected">{money(data.collected, cur$)}</b>
        </div>
      </div>
      {!!data.bookings.length && (
        <div className="g-day-dots" aria-label={t('day.progress', { done: doneCount, total: data.bookings.length })}>
          {data.bookings.map((b) => <i key={b.id} className={!['pending', 'confirmed'].includes(b.status) ? 'done' : b.id === cur?.id ? 'now' : ''} />)}
        </div>
      )}

      {cur ? (
        <div key={cur.id} className="g-now" data-testid="day-now">
          <span className="lbl">{cur.arrivedAt ? t('day.in_chair') : t('day.up_next', { time: time(cur.start) })}</span>
          <div className="g-ring">
            <svg width="112" height="112" viewBox="0 0 110 110" aria-hidden>
              <circle cx="55" cy="55" r="46" fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="8" />
              <circle className="arc" cx="55" cy="55" r="46" fill="none" stroke="#FF8FC0" strokeWidth="8" strokeLinecap="round" strokeDasharray={arc} strokeDashoffset={cur.arrivedAt ? arc * 0.25 : arc} />
            </svg>
            <span className="ini">{(cur.customer ?? '?')[0]?.toUpperCase()}</span>
          </div>
          <span className="who">{cur.customer ?? t('day.walk_in')}</span>
          <span className="small">{cur.service} · {time(cur.start)}{cur.price ? ` · ${money(cur.price, cur$)}` : ''}</span>
          <div className="g-chip-row">
            {cur.firstVisit && <span className="chip small">{t('day.first_visit')}</span>}
            {cur.confirmed && <span className="chip small">{t('day.confirmed')}</span>}
            {cur.lateMinutes > 0 && <span className="chip small">{t('day.late', { minutes: cur.lateMinutes })}</span>}
          </div>
        </div>
      ) : (
        <div className="card g-hero g-rise" data-testid="day-clear">
          <h2>{data.bookings.length ? t('day.all_done') : t('day.nothing')}</h2>
          <p>{data.bookings.length ? t('day.all_done_sub') : t('day.nothing_sub')}</p>
        </div>
      )}

      {cur && (
        <div className="stack" style={{ gap: 10 }}>
          {!cur.arrivedAt ? (
            <>
              <button className="btn primary g-big g-pulse-btn" disabled={busy} onClick={() => act(() => api(`/team/bookings/${cur.id}/arrived`, { method: 'POST' }))} data-testid="day-arrived">{t('day.arrived')}</button>
              <button className="link-btn" disabled={busy} onClick={() => act(() => api(`/team/bookings/${cur.id}/no-show`, { method: 'POST' }))}>{t('day.no_show')}</button>
            </>
          ) : (
            <button className="btn g-big" style={{ background: '#5ee0b5', borderColor: '#5ee0b5', color: '#10332a' }} disabled={busy} onClick={() => collect(cur)} data-testid="day-done">
              {cur.price ? t('day.done_collect', { amount: money(cur.price, cur$) }) : t('day.done')}
            </button>
          )}
        </div>
      )}
      {error && <p className="error small">{error}</p>}

      {!!later.length && (
        <div className="stack" style={{ gap: 8 }}>
          <b>{t('day.later')}</b>
          {later.map((b) => (
            <div key={b.id} className="g-later">
              <b>{time(b.start)}</b>
              <div className="grow" style={{ minWidth: 0 }}><div style={{ fontWeight: 700 }}>{b.customer ?? t('day.walk_in')} · {b.service}</div><div className="small muted">{b.confirmed ? t('day.confirmed') : b.firstVisit ? t('day.first_visit') : ' '}</div></div>
            </div>
          ))}
        </div>
      )}
      {!data.me.linked && <p className="small muted">{t('day.not_linked')}</p>}

      {pay && (
        <div className="g-sheet-wrap" role="dialog" aria-modal="true" aria-label={t('day.collect_title')} onClick={(e) => e.target === e.currentTarget && setPay(null)}>
          <div className="g-sheet" data-testid="day-pay">
            <span className="grab" aria-hidden />
            <b style={{ fontSize: 30 }}>{money(pay.booking.price ?? 0, cur$)}</b>
            {pay.qr?.ready ? (
              <>
                <span className="small" style={{ color: '#4c4870' }}>{t('day.scan_any_upi', { name: (pay.booking.customer ?? '').split(' ')[0] })}</span>
                <div className="g-qr" role="img" aria-label={t('day.upi_qr')} dangerouslySetInnerHTML={{ __html: pay.qr.qrSvg ?? '' }} />
                <button className="btn g-big block" style={{ background: '#1c1a3a', borderColor: '#1c1a3a', color: '#fff' }} disabled={busy} onClick={() => finish('upi')} data-testid="day-paid-upi">{t('day.got_it')}</button>
              </>
            ) : pay.qr ? (
              <p className="small" style={{ color: '#4c4870', textAlign: 'center' }}>{t('day.no_upi')}</p>
            ) : (
              <p className="small" style={{ color: '#4c4870' }}>{t('common.loading')}</p>
            )}
            <div className="row" style={{ gap: 8, width: '100%' }}>
              <button className="btn block" style={{ color: '#1c1a3a' }} disabled={busy} onClick={() => finish('cash')} data-testid="day-paid-cash">{t('day.paid_cash')}</button>
              <button className="btn block ghost" style={{ color: '#1c1a3a' }} disabled={busy} onClick={() => finish('later')}>{t('day.pay_later')}</button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
