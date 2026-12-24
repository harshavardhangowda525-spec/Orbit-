'use client';

import '@/components/shop/shop.css';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiUrl } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Btn, Card, Chip, List, Row, Sheet, Tile, Two } from '@/components/ui/Ui';
import { OpenPage, Title } from '@/components/ui/Open';
import { Over } from '@/components/shop/Over';
import { BarHead } from '@/components/ui/Head';
import { SlotPicker, type Slot } from '@/components/shop/SlotPicker';
import { mapsUrl } from '@/components/shop/Booking';
import { when } from '@/components/shop/times';

/** A customer's own booking: see it, move it or cancel it within the shop's rules. */
export default function ManageBooking() {
  const { token } = useParams<{ token: string }>();
  const { t, lang, money } = useI18n();
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const [moving, setMoving] = useState(false);
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [asking, setAsking] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const call = useCallback(async (path: string, body?: object) => {
    const res = await fetch(`${apiUrl()}/public/manage/${encodeURIComponent(token)}${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : undefined);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d?.error?.message ?? t('chat.error'));
    return d;
  }, [token, t]);
  const load = useCallback(() => call('').then((d) => { setData(d); return d; }), [call]);
  useEffect(() => {
    load().then((d) => {
      // "Cancel this booking" right after booking comes here with the question already open.
      if (d.canChange && new URLSearchParams(window.location.search).get('cancel')) setAsking(true);
    }).catch((e) => setError(e.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg({ ok: true, text: done });
      await load();
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
    } finally {
      setBusy(false);
      setAsking(false);
      setMoving(false);
    }
  };
  const move = () => {
    setMoving(true);
    setSlot(null);
    setSlots(null);
    call('/slots').then(setSlots).catch((e) => { setMoving(false); setMsg({ ok: false, text: e.message }); });
  };

  if (error) return <OpenPage customer><Card><div className="u-empty" role="alert">{error}</div></Card></OpenPage>;
  if (!data) return <OpenPage customer busy><div className="u-sk" style={{ height: 70 }} /><div className="u-sk" style={{ height: 190 }} /></OpenPage>;
  const { booking: bk, business: biz } = data;
  const live = ['pending', 'confirmed'].includes(bk.status);
  const tone = bk.status === 'confirmed' || bk.status === 'completed' ? 'ok' : bk.status === 'pending' ? 'attn' : '';
  return (
    <OpenPage customer testId="manage" foot={data.canChange ? <Btn kind="bad" disabled={busy} onClick={() => setAsking(true)}>{t('manage.cancel_this')}</Btn> : undefined}>
      <div className="sh-head">
        <h1>{bk.service}</h1>
        <div className="sh-facts"><Chip tone={tone}>{t(`manage.status.${bk.status}`)}</Chip></div>
      </div>
      {msg && <p className={msg.ok ? 'u-okmsg' : 'u-err'} role="status">{msg.text}</p>}
      <List>
        <Row lead={<Tile n="cal" />} t={when(lang, bk.start, biz.timezone)} sub={[bk.durationMin && t('public.minutes', { count: bk.durationMin }), bk.staff && t('manage.with', { name: bk.staff })].filter(Boolean).join(', ') || undefined} />
        {biz.address ? <Row lead={<Tile n="pin" />} t={biz.name} sub={biz.address} href={mapsUrl(biz.name, biz.address)} /> : <Row lead={<Tile n="pin" />} t={biz.name} />}
        {!!bk.price && <Row lead={<Tile n="money" />} t={money(bk.price, biz.currency)} />}
      </List>
      <Two>
        {data.canChange && <Btn kind="white" disabled={busy} onClick={move}>{t('manage.reschedule')}</Btn>}
        <Btn kind="white" href={`/${biz.slug}${live ? '?chat=1' : ''}`}>{live ? t('public.ask') : t('manage.again')}</Btn>
      </Two>
      {!data.canChange && live && <p className="u-small">{t('manage.too_late', { hours: data.policyHours })}</p>}

      {moving && (
        <Over label={t('manage.reschedule')} testId="move" onClose={() => setMoving(false)} top={<BarHead title={t('manage.reschedule')} onBack={() => setMoving(false)} />} foot={slots?.length ? (
          <>
            <div className="sh-pick"><span>{slot ? when(lang, slot.start, biz.timezone) : t('book.pick_time')}</span></div>
            <Btn disabled={!slot || busy} onClick={() => act(() => call('/reschedule', { start: slot!.start }), t('manage.moved'))}>{busy ? t('common.wait') : t('manage.move_here')}</Btn>
          </>
        ) : undefined}>
          <div className="u-page">
            {!slots ? <div className="u-sk" style={{ height: 280 }} /> : slots.length ? <SlotPicker slots={slots} tz={biz.timezone} lang={lang} value={slot?.start ?? null} onPick={setSlot} /> : <Card><div className="u-empty">{t('book.no_slots')}</div></Card>}
          </div>
        </Over>
      )}
      {asking && (
        <Sheet title={t('manage.confirm_cancel')} onClose={() => setAsking(false)} testId="cancel-sheet">
          <List><Row t={when(lang, bk.start, biz.timezone)} sub={bk.service} /></List>
          <Btn disabled={busy} onClick={() => act(() => call('/cancel', {}), t('manage.cancelled'))}>{busy ? t('common.wait') : t('manage.cancel')}</Btn>
          <Btn kind="text" onClick={() => setAsking(false)}>{t('manage.keep')}</Btn>
        </Sheet>
      )}
    </OpenPage>
  );
}
