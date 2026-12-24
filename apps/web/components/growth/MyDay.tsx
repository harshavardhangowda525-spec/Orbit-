'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useLoad } from '@/lib/useLoad';
import { useLive, ownerLiveQuery } from '@/lib/live';
import { Btn, Card, Chip, List, Page, Person, Row, Sec, Sheet, Small, Two, Val } from '@/components/ui/Ui';
import './myday.css';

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

  if (!data) return <Page aria-busy><div className="u-sk" style={{ height: 52 }} /><div className="u-sk" style={{ height: 280 }} /></Page>;
  const today = new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${data.date}T12:00:00Z`));
  return (
    <Page data-testid="my-day">
      <div className="md-head">
        <div><p>{today}</p><h1>{t('day.hi', { name: data.me.name ?? '' }).trim()}</h1></div>
        <div><p>{t('day.collected')}</p><b data-testid="day-collected">{money(data.collected, cur$)}</b></div>
      </div>
      {!!data.bookings.length && (
        <div className="md-bar" role="img" aria-label={t('day.progress', { done: doneCount, total: data.bookings.length })}>
          {data.bookings.map((b) => <i key={b.id} className={!['pending', 'confirmed'].includes(b.status) ? 'done' : b.id === cur?.id ? 'now' : ''} />)}
        </div>
      )}
      {error && !pay && <p className="u-err" role="alert">{error}</p>}

      {cur ? (
        <Sec title={cur.arrivedAt ? t('day.in_chair') : t('day.up_next')} end={time(cur.start)}>
          <Card key={cur.id} data-testid="day-now">
            <div className="md-now">
              <Person name={cur.customer ?? t('day.walk_in')} size={64} />
              <div>
                <b>{cur.customer ?? t('day.walk_in')}</b>
                <p>{[cur.service, cur.price ? money(cur.price, cur$) : null].filter(Boolean).join(', ')}</p>
                {(cur.firstVisit || cur.confirmed || cur.lateMinutes > 0) && (
                  <div className="md-chips">
                    {cur.lateMinutes > 0 && <Chip tone="attn">{t('day.late', { minutes: cur.lateMinutes })}</Chip>}
                    {cur.firstVisit && <Chip tone="blue">{t('day.first_visit')}</Chip>}
                    {cur.confirmed && <Chip tone="ok">{t('day.confirmed')}</Chip>}
                  </div>
                )}
              </div>
            </div>
            {!cur.arrivedAt ? (
              <>
                <Btn disabled={busy} onClick={() => act(() => api(`/team/bookings/${cur.id}/arrived`, { method: 'POST' }))} data-testid="day-arrived">{t('day.arrived')}</Btn>
                <Two>
                  {cur.phone && <Btn kind="soft" small ic="phone" href={`tel:${cur.phone}`}>{t('public.call')}</Btn>}
                  <Btn kind="soft" small disabled={busy} onClick={() => act(() => api(`/team/bookings/${cur.id}/no-show`, { method: 'POST' }))}>{t('day.no_show')}</Btn>
                </Two>
              </>
            ) : <Btn disabled={busy} onClick={() => collect(cur)} data-testid="day-done">{cur.price ? t('day.done_collect', { amount: money(cur.price, cur$) }) : t('day.done')}</Btn>}
          </Card>
        </Sec>
      ) : (
        <Card data-testid="day-clear"><div className="u-empty"><b>{data.bookings.length ? t('day.all_done') : t('day.nothing')}</b><br />{data.bookings.length ? t('day.all_done_sub') : t('day.nothing_sub')}</div></Card>
      )}

      {!!later.length && (
        <Sec title={t('day.later')}>
          <List>{later.map((b) => <Row key={b.id} lead={<Person name={b.customer ?? t('day.walk_in')} />} t={b.customer ?? t('day.walk_in')} sub={[b.service, b.firstVisit && t('day.first_visit')].filter(Boolean).join(', ')} end={<Val>{time(b.start)}</Val>} />)}</List>
        </Sec>
      )}
      {!data.me.linked && <Small>{t('day.not_linked')}</Small>}

      {pay && (
        <Sheet title={t('day.collect_title')} onClose={() => setPay(null)} testId="day-pay">
          <div className="md-pay">
            <b>{money(pay.booking.price ?? 0, cur$)}</b>
            {pay.qr?.ready ? (
              <>
                <p>{t('day.scan_any_upi', { name: (pay.booking.customer ?? t('day.walk_in')).split(' ')[0]! })}</p>
                <div className="md-qr" role="img" aria-label={t('day.upi_qr')} dangerouslySetInnerHTML={{ __html: pay.qr.qrSvg ?? '' }} />
              </>
            ) : pay.qr ? <p>{t('day.no_upi')}</p> : <div className="u-sk md-qr" />}
          </div>
          {error && <p className="u-err" role="alert">{error}</p>}
          {pay.qr?.ready && <Btn disabled={busy} onClick={() => finish('upi')} data-testid="day-paid-upi">{t('day.got_it')}</Btn>}
          <Two>
            <Btn kind="white" disabled={busy} onClick={() => finish('cash')} data-testid="day-paid-cash">{t('day.paid_cash')}</Btn>
            <Btn kind="white" disabled={busy} onClick={() => finish('later')}>{t('day.pay_later')}</Btn>
          </Two>
        </Sheet>
      )}
    </Page>
  );
}
