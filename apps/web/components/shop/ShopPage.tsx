'use client';

import './shop.css';
import { useCallback, useEffect, useState } from 'react';
import { translate, formatMoney, type WeeklyHours } from '@orbit/shared';
import { Btn, Chip, Ic, List, Quote, Row, Sec, Tile, Two, Val } from '@/components/ui/Ui';
import { OpenPage } from '@/components/ui/Open';
import { Booking, mapsUrl, type Service } from './Booking';
import { ShopChat } from './ShopChat';
import { openLine, weekLines } from './times';

export interface PublicBusiness {
  slug: string; timezone: string; name: string; type: string; currency: string; languages: string[]; live: boolean; openNow: boolean;
  profile: { address: string | null; city: string | null; phone: string | null; whatsapp: string | null; hours: WeeklyHours; description: string | null; photos: string[]; geo_lat: number | null; geo_lng: number | null } | null;
  services: (Service & { description: string | null; category: string | null })[];
  rating: { avg: number; count: number } | null;
  reviews: { author: string; rating: number; text: string }[];
  poweredByOrbit: boolean;
}
type Open = null | { view: 'chat' } | { view: 'book'; service: Service | null };

/** The shop's own page: what it does, what it costs, when it is open; Book and Ask are always in reach. */
export function ShopPage({ b, lang, chat }: { b: PublicBusiness; lang: string; chat: boolean }) {
  const t = (k: string, p: Record<string, string | number> = {}) => translate(lang, k, p);
  const [open, setOpen] = useState<Open>(chat ? { view: 'chat' } : null);
  // Opening adds a step to the browser's history, so the phone's Back button closes it instead of leaving the shop.
  const show = (o: Open) => { window.history.pushState({ orbitOver: true }, ''); setOpen(o); };
  const close = useCallback(() => { if (window.history.state?.orbitOver) window.history.back(); else setOpen(null); }, []);
  useEffect(() => {
    const back = () => setOpen(null);
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, []);
  const p = b.profile;
  const wa = p?.whatsapp?.replace(/\D/g, '');
  const line = p?.hours ? openLine(lang, p.hours, b.timezone, b.openNow) : null;
  const canBook = b.services.some((s) => s.durationMin > 0);
  const price = (s: Service) => (s.price === null ? t('public.ask_price') : s.price === 0 ? t('public.free') : formatMoney(lang, b.currency, s.price));
  const book = canBook && <Btn onClick={() => show({ view: 'book', service: null })} data-testid="shop-book">{t('public.book')}</Btn>;
  const ask = <Btn kind="white" ic="chat" onClick={() => show({ view: 'chat' })} data-testid="shop-ask">{t('public.ask')}</Btn>;
  return (
    <OpenPage customer wide foot={canBook ? <Two>{book}{ask}</Two> : ask}>
      <header className="sh-head">
        <h1>{b.name}</h1>
        {p?.description && <p>{p.description}</p>}
        {(line || b.rating) && (
          <div className="sh-facts">
            {line && <Chip tone={b.openNow ? 'ok' : 'attn'}><span suppressHydrationWarning>{line}</span></Chip>}
            {b.rating && <span><Ic n="star" size={18} /><span><b>{b.rating.avg.toFixed(1)}</b>, {t('public.reviews', { count: b.rating.count })}</span></span>}
          </div>
        )}
      </header>
      {(p?.phone || p?.address) && (
        <Two>
          {p.phone && <Btn kind="white" ic="phone" href={`tel:${p.phone}`}>{t('public.call')}</Btn>}
          {p.address && <Btn kind="white" ic="pin" href={mapsUrl(b.name, p.address)}>{t('public.directions')}</Btn>}
        </Two>
      )}
      <Sec title={t('public.services')}>
        <List>
          {b.services.map((s) => (
            <Row key={s.id} t={s.name} sub={s.durationMin > 0 ? t('public.minutes', { count: s.durationMin }) : undefined} end={<Val>{price(s)}</Val>} onClick={s.durationMin > 0 ? () => show({ view: 'book', service: s }) : undefined} />
          ))}
        </List>
      </Sec>
      {p?.hours && (
        <Sec title={t('public.hours')}>
          <List>{weekLines(lang, p.hours).map((w) => <Row key={w.days} plain t={w.days} end={<span className="u-val" style={{ fontWeight: 500, maxWidth: '70%' }}>{w.text ?? t('common.closed')}</span>} />)}</List>
        </Sec>
      )}
      {b.reviews.length > 0 && (
        <Sec title={t('public.what_people_say')}>
          <List>{b.reviews.map((r, i) => <Row key={i} t={r.author} end={<span className="u-val" style={{ fontSize: 15 }}>{r.rating}/5</span>}><Quote>{r.text}</Quote></Row>)}</List>
        </Sec>
      )}
      {(p?.address || wa) && (
        <Sec title={t('public.find_us')}>
          <List>
            {p?.address && <Row lead={<Tile n="pin" />} t={p.address} sub={p.city && !p.address.includes(p.city) ? p.city : undefined} href={mapsUrl(b.name, p.address)} />}
            {wa && <Row lead={<Tile n="chat" />} t={t('public.whatsapp')} href={`https://wa.me/${wa}`} />}
          </List>
        </Sec>
      )}
      {b.poweredByOrbit && <p className="op-small">{t('public.powered')}</p>}
      {open?.view === 'book' && <Booking slug={b.slug} services={b.services} first={open.service} currency={b.currency} timezone={b.timezone} lang={lang} businessName={b.name} address={p?.address ?? null} onClose={close} />}
      {open?.view === 'chat' && <ShopChat slug={b.slug} businessName={b.name} lang={lang} onClose={close} />}
    </OpenPage>
  );
}
