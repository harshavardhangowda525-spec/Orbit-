'use client';

import './business.css';
import { useState } from 'react';
import { WEEKDAYS, type WeeklyHours } from '@orbit/shared';
import { api, ApiError } from '@/lib/api';
import { useBridgeNav, type Route } from '@/lib/bridge-nav';
import { useI18n } from '@/lib/i18n';
import { useLoad } from '@/lib/useLoad';
import { BarHead, MoreLink } from '@/components/ui/Head';
import { Btn, Card, Field, List, Page, Person, Round, Row, Sec, Sheet, Small, Tile, Val } from '@/components/ui/Ui';
import { TeachPanel } from '@/components/teach/TeachPanel';
import { SnapDetails } from '@/components/snap/SnapDetails';
import { SnapPriceList } from '@/components/snap/SnapPriceList';
import { HoursList, useClock } from './Hours';
import { ServiceSheet, ServicesList, type Service } from './Services';

interface Shop { name: string; slug: string; timezone: string; phone: string | null; address: string | null; description: string | null; hours: WeeklyHours; holidays: { date: string; reason: string | null }[]; publicUrl: string }
interface Fact { id: string; title: string; content: string }

/**
 * Business info. A phone shows a short list of places to go (services, hours, answers, address);
 * a laptop shows them together. Upcoming bookings are a page of their own.
 */
export function BusinessView() {
  const { route, phone } = useBridgeNav();
  if (route.section === 'bookings') return <Bookings />;
  if (route.section === 'info') return <Info />;
  if (!phone) return <Together />;
  if (route.section === 'services') return <ServicesPage />;
  if (route.section === 'hours') return <HoursPage />;
  if (route.section === 'knows') return <KnowsPage />;
  return <Hub />;
}

const useShop = () => useLoad<Shop>('/shop');
const at = (section: string): Route => ({ view: 'details', section });

function useHoursLine() {
  const { t } = useI18n();
  const clock = useClock();
  return (h: WeeklyHours) => {
    const open = WEEKDAYS.filter((d) => h[d].open);
    if (!open.length) return t('common.closed');
    const r = h[open[0]!].ranges;
    const time = `${clock(r[0]!.from)} – ${clock(r[r.length - 1]!.to)}`;
    if (open.length === 7) return t('biz.every', { time });
    const shut = WEEKDAYS.filter((d) => !h[d].open);
    return shut.length <= 2 ? t('biz.shut_on', { time, days: shut.map((d) => t(`weekday.${d}`)).join(', ') }) : t('biz.days_open', { count: open.length });
  };
}

function InfoRows({ shop }: { shop: Shop | null }) {
  const { t } = useI18n();
  const { go } = useBridgeNav();
  return (
    <>
      <Row lead={<Tile n="pin" />} t={t('biz.info')} sub={shop ? shop.address ?? t('biz.no_address') : ' '} clip onClick={() => go(at('info'))} data-testid="open-info" />
      <Row lead={<Tile n="shop" />} t={t('biz.page')} sub={t('biz.page_sub')} href={shop?.publicUrl ?? '#'} data-testid="open-page" />
    </>
  );
}

function Hub() {
  const { t } = useI18n();
  const { go, back } = useBridgeNav();
  const { data: shop, reload } = useShop();
  const { data: services, reload: again } = useLoad<Service[]>('/snap/services');
  const { data: facts, reload: facts2 } = useLoad<Fact[]>('/knowledge');
  const line = useHoursLine();
  return (
    <Page data-testid="business">
      <BarHead root title={t('nav.details')} onBack={back} />
      <TeachPanel onSaved={() => { void reload(); void again(); void facts2(); }} />
      <List>
        <Row lead={<Tile n="tag" />} t={t('biz.services')} sub={services ? t('biz.services_n', { count: services.length }) : ' '} onClick={() => go(at('services'))} data-testid="open-services" />
        <Row lead={<Tile n="clock" />} t={t('biz.hours')} sub={shop ? line(shop.hours) : ' '} onClick={() => go(at('hours'))} data-testid="open-hours" />
        <Row lead={<Tile n="bulb" />} t={t('knowledge.title')} sub={facts ? t('biz.answers_n', { count: facts.length }) : ' '} onClick={() => go(at('knows'))} data-testid="open-knows" />
        <InfoRows shop={shop} />
      </List>
      <List><Row lead={<Tile n="cal" />} t={t('details.bookings')} onClick={() => go(at('bookings'))} /></List>
    </Page>
  );
}

/** Laptop: teach, address and hours on the left; prices and answers on the right. */
function Together() {
  const { t } = useI18n();
  const { go, back } = useBridgeNav();
  const { data: shop, reload, setData } = useShop();
  const services = useLoad<Service[]>('/snap/services');
  const facts = useLoad<Fact[]>('/knowledge');
  const [open, setOpen] = useState<Service | 'new' | null>(null);
  const [fact, setFact] = useState<Fact | 'new' | null>(null);
  const [photo, setPhoto] = useState(false);
  return (
    <Page data-testid="business">
      <BarHead root title={t('nav.details')} onBack={back} />
      <div className="u-cols half">
        <div className="u-col">
          <TeachPanel onSaved={() => { void reload(); void services.reload(); void facts.reload(); }} />
          <List><InfoRows shop={shop} /><Row lead={<Tile n="cal" />} t={t('details.bookings')} onClick={() => go(at('bookings'))} /></List>
          {shop && <Sec title={t('biz.hours')}><HoursEdit shop={shop} setShop={setData} /></Sec>}
        </div>
        <div className="u-col">
          <Sec title={t('snap.services')} end={<MoreLink onClick={() => setOpen('new')}>{t('biz.add_service')}</MoreLink>}>
            <ServicesList list={services.data} setList={services.setData} onOpen={setOpen} onPhoto={() => setPhoto(true)} />
          </Sec>
          <Sec title={t('knowledge.title')} end={<MoreLink onClick={() => setFact('new')}>{t('biz.add_answer')}</MoreLink>}><Facts list={facts.data} onOpen={setFact} /></Sec>
        </div>
      </div>
      {open && <ServiceSheet service={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); void services.reload(); }} />}
      {photo && <PhotoSheet onClose={() => { setPhoto(false); void services.reload(); }} />}
      {fact && <FactSheet fact={fact} onClose={() => setFact(null)} onDone={() => { setFact(null); void facts.reload(); }} />}
    </Page>
  );
}

/* ---------------------------------------------------------------- services */
function PhotoSheet({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return <Sheet title={t('biz.photo')} onClose={onClose}><SnapPriceList onDone={onClose} onCancel={onClose} /></Sheet>;
}

function ServicesPage() {
  const { t } = useI18n();
  const { back } = useBridgeNav();
  const { data, reload, setData } = useLoad<Service[]>('/snap/services');
  const [open, setOpen] = useState<Service | 'new' | null>(null);
  const [photo, setPhoto] = useState(false);
  return (
    <Page>
      <BarHead title={t('snap.services')} onBack={back} end={<Round n="plus" label={t('biz.add_service')} onClick={() => setOpen('new')} data-testid="add-service" />} />
      <ServicesList list={data} setList={setData} onOpen={setOpen} onPhoto={() => setPhoto(true)} />
      {open && <ServiceSheet service={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); void reload(); }} />}
      {photo && <PhotoSheet onClose={() => { setPhoto(false); void reload(); }} />}
    </Page>
  );
}

/* ---------------------------------------------------------------- hours and holidays */
function HoursEdit({ shop, setShop }: { shop: Shop; setShop: (s: Shop) => void }) {
  const { t, lang } = useI18n();
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (next: Shop, work: () => Promise<Shop>) => {
    setShop(next);
    setError(null);
    try {
      setShop(await work());
    } catch (e) {
      setShop(shop);
      setError((e as ApiError).message);
    }
  };
  const label = (d: string) => new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${d}T00:00:00Z`));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="u-stack">
      <HoursList hours={shop.hours} onChange={(hours) => save({ ...shop, hours }, () => api<Shop>('/shop', { method: 'PATCH', body: { hours } }))} />
      <List data-testid="holidays">
        {shop.holidays.filter((h) => h.date >= today).map((h) => (
          <Row key={h.date} lead={<Tile n="cal" />} t={label(h.date)} sub={h.reason ?? t('common.closed')} end={<button type="button" className="u-link tap" onClick={() => save({ ...shop, holidays: shop.holidays.filter((x) => x !== h) }, () => api<Shop>(`/shop/holidays/${h.date}`, { method: 'DELETE' }))}>{t('common.remove')}</button>} />
        ))}
        <Row lead={<Tile n="plus" />} t={t('biz.add_holiday')} sub={t('biz.add_holiday_sub')} onClick={() => setAdding(true)} data-testid="add-holiday" />
      </List>
      {error && <p className="u-err">{error}</p>}
      {adding && <HolidaySheet onClose={() => setAdding(false)} onDone={(s) => { setAdding(false); setShop(s); }} />}
    </div>
  );
}

function HolidaySheet({ onClose, onDone }: { onClose: () => void; onDone: (s: Shop) => void }) {
  const { t } = useI18n();
  const [date, setDate] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    api<Shop>('/shop/holidays', { body: { date, reason: reason.trim() || null } }).then(onDone).catch((x) => setError((x as ApiError).message));
  };
  return (
    <Sheet title={t('biz.add_holiday')} onClose={onClose} testId="holiday-form">
      <form className="u-stack" onSubmit={save}>
        <Field label={t('biz.date')}><input className="u-input" type="date" min={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => setDate(e.target.value)} required /></Field>
        <Field label={`${t('biz.reason')} (${t('common.optional')})`}><input className="u-input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={120} placeholder={t('biz.reason_eg')} /></Field>
        {error && <p className="u-err">{error}</p>}
        <Btn type="submit" disabled={!date}>{t('common.save')}</Btn>
      </form>
    </Sheet>
  );
}

function HoursPage() {
  const { t } = useI18n();
  const { back } = useBridgeNav();
  const { data, error, setData } = useShop();
  return <Page><BarHead title={t('biz.hours')} onBack={back} />{error && <p className="u-err">{error}</p>}{data ? <HoursEdit shop={data} setShop={setData} /> : <div className="u-sk" style={{ height: 360 }} aria-busy="true" />}</Page>;
}

/* ---------------------------------------------------------------- what Orbit knows */
function Facts({ list, onOpen }: { list: Fact[] | null; onOpen: (f: Fact) => void }) {
  const { t } = useI18n();
  if (!list) return <div className="u-sk" style={{ height: 240 }} aria-busy="true" />;
  if (!list.length) return <Card><p>{t('biz.no_answers')}</p></Card>;
  return <List data-testid="facts">{list.map((f) => <Row key={f.id} t={f.title} sub={f.content} clip onClick={() => onOpen(f)} />)}</List>;
}

function FactSheet({ fact, onClose, onDone }: { fact: Fact | 'new'; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const old = fact === 'new' ? null : fact;
  const [title, setTitle] = useState(old?.title ?? '');
  const [content, setContent] = useState(old?.content ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onDone();
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };
  const body = { title: title.trim(), content: content.trim() };
  return (
    <Sheet title={t(old ? 'biz.edit_answer' : 'biz.add_answer')} onClose={onClose} testId="fact-form">
      <form className="u-stack" onSubmit={(e) => { e.preventDefault(); void run(() => (old ? api(`/knowledge/${old.id}`, { method: 'PATCH', body }) : api('/knowledge', { body: { type: 'faq', ...body } }))); }}>
        <Field label={t('biz.question')}><input className="u-input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('biz.question_eg')} maxLength={200} required autoFocus={!old} /></Field>
        <Field label={t('knowledge.answer')}><textarea className="u-input" rows={4} value={content} onChange={(e) => setContent(e.target.value)} maxLength={4000} required /></Field>
        {error && <p className="u-err">{error}</p>}
        <Btn type="submit" disabled={busy || !body.title || !body.content}>{t('common.save')}</Btn>
        {old && <Btn kind="bad" disabled={busy} onClick={() => run(() => api(`/knowledge/${old.id}`, { method: 'DELETE' }))}>{t('common.remove')}</Btn>}
      </form>
    </Sheet>
  );
}

function KnowsPage() {
  const { t } = useI18n();
  const { back } = useBridgeNav();
  const { data, reload } = useLoad<Fact[]>('/knowledge');
  const [open, setOpen] = useState<Fact | 'new' | null>(null);
  return (
    <Page>
      <BarHead title={t('knowledge.title')} onBack={back} />
      <div className="u-stack"><Small>{t('biz.knows_sub')}</Small><Facts list={data} onOpen={setOpen} /></div>
      <div className="u-foot"><Btn ic="plus" onClick={() => setOpen('new')}>{t('biz.add_answer')}</Btn></div>
      {open && <FactSheet fact={open} onClose={() => setOpen(null)} onDone={() => { setOpen(null); void reload(); }} />}
    </Page>
  );
}

/* ---------------------------------------------------------------- name, address, phone */
function Info() {
  const { t } = useI18n();
  const { back, reload: refresh } = useBridgeNav();
  const { data, error, reload } = useShop();
  const [photo, setPhoto] = useState(false);
  return (
    <Page className="u-narrow">
      <BarHead title={t('biz.info')} onBack={back} />
      {error && <p className="u-err">{error}</p>}
      {data && <InfoForm key={JSON.stringify(data)} shop={data} onSaved={() => { refresh(); back(); }} />}
      <List><Row lead={<Tile n="cam" />} t={t('biz.info_photo')} sub={t('biz.info_photo_sub')} onClick={() => setPhoto(true)} /></List>
      {photo && <Sheet title={t('biz.info_photo')} onClose={() => setPhoto(false)}><SnapDetails onDone={() => { setPhoto(false); void reload(); }} /></Sheet>}
    </Page>
  );
}

function InfoForm({ shop, onSaved }: { shop: Shop; onSaved: () => void }) {
  const { t } = useI18n();
  const [v, setV] = useState({ name: shop.name, phone: shop.phone ?? '', address: shop.address ?? '', description: shop.description ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const put = (k: keyof typeof v) => (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value });
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/shop', { method: 'PATCH', body: { name: v.name.trim(), phone: v.phone.trim() || null, address: v.address.trim() || null, description: v.description.trim() || null } });
      onSaved();
    } catch (x) {
      setError((x as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <form className="u-stack" onSubmit={save} data-testid="info-form">
      <Field label={t('snap.field.name')}><input className="u-input" value={v.name} onChange={put('name')} minLength={2} maxLength={80} required /></Field>
      <Field label={t('snap.field.phone')}><input className="u-input" type="tel" value={v.phone} onChange={put('phone')} maxLength={20} /></Field>
      <Field label={t('snap.field.address')}><textarea className="u-input" rows={2} value={v.address} onChange={put('address')} maxLength={300} /></Field>
      <Field label={t('biz.about')} hint={t('biz.about_hint')}><textarea className="u-input" rows={3} value={v.description} onChange={put('description')} maxLength={600} /></Field>
      {error && <p className="u-err">{error}</p>}
      <Btn type="submit" disabled={busy}>{busy ? t('common.wait') : t('common.save')}</Btn>
    </form>
  );
}

/* ---------------------------------------------------------------- upcoming bookings */
function Bookings() {
  const { t, lang } = useI18n();
  const { back, go, data: bridge } = useBridgeNav();
  const { data, error } = useLoad<{ staff: { id: string; name: string }[]; bookings: { id: string; startAt: string; endAt: string; status: string; staffId: string; customerId: string | null; customer: string | null; service: string }[] }>('/calendar');
  const f = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { timeZone: bridge?.business.timezone, ...o }).format(new Date(iso));
  const rows = (data?.bookings ?? []).filter((b) => new Date(b.endAt) > new Date() && ['pending', 'confirmed'].includes(b.status));
  const days = [...new Set(rows.map((b) => f(b.startAt, { weekday: 'long', day: 'numeric', month: 'long' })))];
  return (
    <Page className="u-narrow" data-testid="bookings">
      <BarHead title={t('details.bookings')} onBack={back} />
      {error && <p className="u-err">{error}</p>}
      {!data && !error && <div className="u-sk" style={{ height: 300 }} aria-busy="true" />}
      {data && !rows.length && <Card><div className="u-empty">{t('details.no_bookings')}</div></Card>}
      {days.map((d) => (
        <Sec key={d} title={d}>
          <List>
            {rows.filter((b) => f(b.startAt, { weekday: 'long', day: 'numeric', month: 'long' }) === d).map((b) => (
              <Row key={b.id} lead={<Person name={b.customer} />} t={b.customer ?? t('details.visitor')} sub={[b.service, data!.staff.find((s) => s.id === b.staffId)?.name].filter(Boolean).join(', ')} end={<Val>{f(b.startAt, { hour: 'numeric', minute: '2-digit' })}</Val>} go={false}
                onClick={b.customerId ? () => go({ view: 'people', id: b.customerId! }) : undefined} />
            ))}
          </List>
        </Sec>
      ))}
    </Page>
  );
}
