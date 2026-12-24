'use client';

import { useCallback, useEffect, useState } from 'react';
import { translate, formatMoney } from '@orbit/shared';
import { apiUrl } from '@/lib/api';
import { Btn, Card, Field, List, Pill, Row, Tile, Two, Val } from '@/components/ui/Ui';
import { BarHead } from '@/components/ui/Head';
import { Done, Title } from '@/components/ui/Open';
import { Over } from './Over';
import { SlotPicker, type Slot } from './SlotPicker';
import { localeOf, when } from './times';

export interface Service { id: string; name: string; durationMin: number; price: number | null }
interface Booked { start: string; end: string; service: string; staff: string | null; manageUrl: string; status?: string; deposit?: { url: string; amount: number; payBy: string } | null }

/** Service, a free time (with anyone, or someone they like), name and phone, booked. */
export function Booking({ slug, services, first, currency, timezone, lang, businessName, address, onClose }: {
  slug: string; services: Service[]; first: Service | null; currency: string; timezone: string; lang: string; businessName: string; address: string | null; onClose: () => void;
}) {
  const t = useCallback((k: string, p: Record<string, string | number> = {}) => translate(lang, k, p), [lang]);
  // The page may be cached: load today's services when the customer starts booking.
  const [live, setLive] = useState(services);
  useEffect(() => {
    fetch(`${apiUrl()}/public/businesses/${slug}`).then((r) => r.json()).then((b) => Array.isArray(b?.services) && setLive(b.services)).catch(() => undefined);
  }, [slug]);
  const bookable = live.filter((s) => s.durationMin > 0);
  const [svc, setSvc] = useState<Service | null>(first);
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const [staffId, setStaffId] = useState<string | null>(null);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [details, setDetails] = useState(false);
  const [reload, setReload] = useState(0);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Booked | null>(null);
  const price = (s: Service) => (s.price === null ? t('public.ask_price') : s.price === 0 ? t('public.free') : formatMoney(lang, currency, s.price));
  const short = (iso: string) => new Intl.DateTimeFormat(localeOf(lang), { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: timezone }).format(new Date(iso));

  useEffect(() => {
    if (!svc) return;
    setStaff([]);
    setStaffId(null);
    fetch(`${apiUrl()}/public/businesses/${slug}/staff?serviceId=${svc.id}`).then((r) => r.json()).then((s) => Array.isArray(s) && setStaff(s)).catch(() => undefined);
  }, [svc, slug]);
  useEffect(() => {
    if (!svc) return;
    let gone = false;
    setSlots(null);
    setSlot(null);
    const q = new URLSearchParams({ serviceId: svc.id, days: '7', ...(staffId ? { staffId } : {}) });
    fetch(`${apiUrl()}/public/businesses/${slug}/slots?${q}`)
      .then(async (r) => {
        const s = await r.json().catch(() => null);
        if (gone) return;
        if (!r.ok || !Array.isArray(s)) {
          // e.g. the service just changed: say so instead of pretending there are no free times.
          setError(s?.error?.message ?? t('chat.error'));
          setSvc(null);
          return;
        }
        setSlots(s);
      })
      .catch(() => { if (!gone) { setError(t('chat.error')); setSlots([]); } });
    return () => { gone = true; };
  }, [svc, staffId, slug, reload, t]);

  async function confirm() {
    if (!svc || !slot) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${apiUrl()}/public/businesses/${slug}/bookings`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ serviceId: svc.id, staffId: slot.staffId, start: slot.start, name, phone, ref: new URLSearchParams(location.search).get('p') ?? undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) return setDone(data);
      setError(data?.error?.message ?? t('chat.error'));
      if (data?.error?.code === 'slot_taken') {
        setDetails(false);
        setReload((n) => n + 1);
      }
    } catch {
      setError(t('chat.error'));
    } finally {
      setBusy(false);
    }
  }

  const ics = (d: Booked) => {
    const f = (iso: string) => iso.replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const body = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'BEGIN:VEVENT', `DTSTART:${f(d.start)}`, `DTEND:${f(d.end)}`, `SUMMARY:${d.service}, ${businessName}`, ...(address ? [`LOCATION:${address.replace(/([,;])/g, '\\$1')}`] : []), `DESCRIPTION:${d.manageUrl}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    return `data:text/calendar;charset=utf-8,${encodeURIComponent(body)}`;
  };
  const err = error && <p className="u-err" role="alert">{error}</p>;
  const over = { label: t('public.book'), testId: 'booking', onClose };

  if (done && svc) {
    return (
      <Over {...over} top={<BarHead title="" onBack={onClose} backLabel={t('common.close')} />} foot={<Btn kind="bad" here href={`${done.manageUrl}?cancel=1`}>{t('manage.cancel_this')}</Btn>}>
        <div className="u-page sh-booked">
          <div className="op-hero"><Done /><Title center sub={done.deposit ? t('book.pay_by', { time: short(done.deposit.payBy) }) : undefined}>{done.deposit ? t('book.held_title') : t('book.done_name', { name: name.trim().split(/\s+/)[0]! })}</Title></div>
          {done.deposit && <Btn here href={done.deposit.url} data-testid="pay-deposit">{t('book.pay_deposit', { amount: formatMoney(lang, currency, done.deposit.amount) })}</Btn>}
          <List>
            <Row lead={<Tile n="cal" />} t={when(lang, done.start, timezone)} sub={[done.service, t('public.minutes', { count: svc.durationMin }), done.staff && t('manage.with', { name: done.staff })].filter(Boolean).join(', ')} />
            {address ? <Row lead={<Tile n="pin" />} t={businessName} sub={address} href={mapsUrl(businessName, address)} /> : <Row lead={<Tile n="pin" />} t={businessName} />}
            {!!svc.price && <Row lead={<Tile n="money" />} t={formatMoney(lang, currency, svc.price)} sub={t('book.pay_there')} />}
          </List>
          <Two>
            <a className="u-btn white" href={ics(done)} download="booking.ics">{t('book.add_calendar')}</a>
            <Btn kind="white" here href={done.manageUrl}>{t('book.change')}</Btn>
          </Two>
        </div>
      </Over>
    );
  }

  if (!svc) {
    return (
      <Over {...over} top={<BarHead title={t('book.pick_service')} onBack={onClose} />}>
        <div className="u-page">
          {err}
          <List>{bookable.map((s) => <Row key={s.id} t={s.name} sub={t('public.minutes', { count: s.durationMin })} end={<Val>{price(s)}</Val>} onClick={() => { setError(null); setSvc(s); }} />)}</List>
        </div>
      </Over>
    );
  }

  if (details && slot) {
    return (
      <Over {...over} top={<BarHead title={t('book.details')} onBack={() => setDetails(false)} />} foot={<Btn type="submit" form="book-form" disabled={busy || !name.trim() || phone.trim().length < 6}>{busy ? t('common.wait') : t('book.confirm')}</Btn>}>
        <form id="book-form" className="u-page" onSubmit={(e) => { e.preventDefault(); void confirm(); }}>
          <List><Row lead={<Tile n="cal" />} t={when(lang, slot.start, timezone)} sub={`${svc.name}, ${price(svc)}`} /></List>
          <Field label={t('book.name')}><input className="u-input" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" /></Field>
          <Field label={t('book.phone')} hint={t('book.phone_why')}><input className="u-input" type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} required autoComplete="tel" /></Field>
          {err}
        </form>
      </Over>
    );
  }

  return (
    <Over {...over} top={<BarHead title={svc.name} onBack={() => (first ? onClose() : setSvc(null))} />} foot={slots?.length ? (
      <>
        <div className="sh-pick"><span>{slot ? short(slot.start) : t('book.pick_time')}</span><b>{price(svc)}</b></div>
        <Btn disabled={!slot} onClick={() => { setError(null); setDetails(true); }}>{t('common.continue')}</Btn>
      </>
    ) : undefined}>
      <div className="u-page">
        {err}
        {staff.length > 1 && (
          <div className="sh-people" role="group" aria-label={t('book.pick_person')}>
            <Pill aria-pressed={!staffId} onClick={() => setStaffId(null)}>{t('book.any')}</Pill>
            {staff.map((s) => <Pill key={s.id} aria-pressed={staffId === s.id} onClick={() => setStaffId(s.id)}>{s.name}</Pill>)}
          </div>
        )}
        {!slots ? <><div className="u-sk" style={{ height: 66 }} /><div className="u-sk" style={{ height: 220 }} /></>
          : slots.length ? <SlotPicker slots={slots} tz={timezone} lang={lang} value={slot?.start ?? null} onPick={(s) => setSlot(s)} />
            : <Card><div className="u-empty">{t('book.no_slots')}</div></Card>}
      </div>
    </Over>
  );
}

export const mapsUrl = (name: string, address: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${name} ${address}`)}`;
