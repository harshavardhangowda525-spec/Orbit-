'use client';

import '@/components/business/business.css';

import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useBridgeNav } from '@/lib/bridge-nav';
import { useI18n } from '@/lib/i18n';
import { useLoad } from '@/lib/useLoad';
import { BarHead } from '@/components/ui/Head';
import { Btn, Card, Chip, Field, Find, List, Note, Page, Person, Round, Row, Sec, Sheet, Tile, Toggle, Two, Val } from '@/components/ui/Ui';

interface Customer { id: string; name: string | null; phone: string | null; email: string | null; lifetimeSpend: number; visitCount: number }
interface Visit { id: string; startAt: string; status: string; service: string; price: number | null; staff: string | null }
interface Detail { id: string; name: string | null; phone: string | null; lifetime_spend: string; visit_count: number; consent: { marketing?: boolean } | null; visits: Visit[]; conversation: { id: string } | null }

/** Customers: search, who spent the most, and one person's page. A laptop shows both side by side. */
export function CustomersView() {
  const { t, money } = useI18n();
  const { route, go, back, phone } = useBridgeNav();
  const [q, setQ] = useState('');
  const [ask, setAsk] = useState('');
  const [adding, setAdding] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setAsk(q.trim()), 250);
    return () => clearTimeout(id);
  }, [q]);
  const { data: all, reload } = useLoad<Customer[]>('/customers');
  const { data: found, error } = useLoad<Customer[]>(ask ? `/customers?q=${encodeURIComponent(ask)}` : '/customers');
  const rows = useMemo(() => [...(found ?? [])].sort((a, b) => b.lifetimeSpend - a.lifetimeSpend), [found]);
  const current = route.id ?? (phone ? undefined : rows[0]?.id);
  if (phone && route.id) return <Page><BarHead title={t('people.one')} onBack={back} /><Person_ key={route.id} id={route.id} /></Page>;

  const list = (
    <div className="u-col">
      <Find label={t('people.search', { count: all?.length ?? 0 })} value={q} onChange={setQ} />
      {error && <p className="u-err">{error}</p>}
      {!found && !error && <div className="u-sk" style={{ height: 320 }} aria-busy="true" />}
      {found && !rows.length && <Card><div className="u-empty">{ask ? t('inbox.none_found') : t('people.empty')}</div></Card>}
      {rows.length > 0 && (
        <Sec title={ask ? undefined : t('people.top')}>
          <List>
            {rows.map((c) => (
              <Row key={c.id} lead={<Person name={c.name ?? c.phone} />} t={c.name ?? c.phone} sub={t('inbox.visits', { count: c.visitCount })} end={<Val>{money(c.lifetimeSpend)}</Val>} go={phone} on={!phone && c.id === current}
                onClick={() => go({ view: 'people', id: c.id }, phone ? {} : { replace: true })} data-testid="customer-row" />
            ))}
          </List>
        </Sec>
      )}
    </div>
  );
  return (
    <Page data-testid="people">
      <BarHead root title={t('nav.people')} onBack={back} end={<Round n="plus" label={t('people.add')} onClick={() => setAdding(true)} data-testid="add-customer" />} />
      {phone ? list : <div className="u-cols flip" style={{ ['--u-left' as string]: '400px' }}>{list}{current ? <Person_ key={current} id={current} /> : <span />}</div>}
      {adding && <AddCustomer onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); void reload(); go({ view: 'people', id }); }} />}
    </Page>
  );
}

function AddCustomer({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone((await api<{ id: string }>('/customers', { body: { name: name.trim(), phone: phone.trim() || null } })).id);
    } catch (x) {
      setError((x as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <Sheet title={t('people.add')} onClose={onClose} testId="customer-form">
      <form className="u-stack" onSubmit={save}>
        <Field label={t('people.name')}><input className="u-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus required /></Field>
        <Field label={t('people.phone')}><input className="u-input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={20} placeholder="98765 43210" /></Field>
        {error && <p className="u-err">{error}</p>}
        <Btn type="submit" disabled={busy || !name.trim()}>{busy ? t('common.wait') : t('common.save')}</Btn>
      </form>
    </Sheet>
  );
}

function Person_({ id }: { id: string }) {
  const { t, lang, money } = useI18n();
  const { phone, data: bridge } = useBridgeNav();
  const { data: c, error, setData } = useLoad<Detail>(`/customers/${id}`);
  const [problem, setProblem] = useState<string | null>(null);
  if (!c) return error ? <p className="u-err">{error}</p> : <div className="u-sk" style={{ height: 300 }} aria-busy="true" />;
  const name = c.name ?? c.phone ?? t('details.visitor');
  const first = name.split(' ')[0]!;
  const tz = bridge?.business.timezone;
  const day = (iso: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { timeZone: tz, ...o }).format(new Date(iso));
  const now = Date.now();
  const next = c.visits.filter((v) => new Date(v.startAt).getTime() > now && ['pending', 'confirmed'].includes(v.status)).reverse();
  const past = c.visits.filter((v) => !next.includes(v));
  const chat = c.conversation ? `/inbox/${c.conversation.id}` : c.phone ? `https://wa.me/${c.phone.replace(/\D/g, '')}` : null;
  const buttons = (chat || c.phone) && (
    <Two>
      {chat && <Btn ic={phone ? 'chat' : undefined} small={!phone} href={chat}>{t('people.message')}</Btn>}
      {c.phone && <Btn kind={phone ? 'white' : 'soft'} ic={phone ? 'phone' : undefined} small={!phone} href={`tel:${c.phone}`}>{t('people.call')}</Btn>}
    </Two>
  );
  const line = `${t('inbox.visits', { count: c.visit_count })}, ${t('inbox.spent', { amount: money(Number(c.lifetime_spend)) })}`;
  const allow = async (marketing: boolean) => {
    setProblem(null);
    setData({ ...c, consent: { ...c.consent, marketing } });
    try {
      await api(`/customers/${id}`, { method: 'PATCH', body: { marketing } });
    } catch (e) {
      setData(c);
      setProblem((e as ApiError).message);
    }
  };
  return (
    <div className="u-col" data-testid="customer">
      {phone ? (
        <>
          <div className="cr-top"><Person name={name} size={76} /><b>{name}</b><span>{line}</span></div>
          {buttons}
        </>
      ) : (
        <Card><div className="pp-head"><Person name={name} size={64} /><div><b>{name}</b><span>{line}</span></div>{buttons}</div></Card>
      )}
      {next.length > 0 && (
        <Sec title={t('people.next')}>
          <List>{next.map((v) => <Row key={v.id} lead={<Tile n="cal" />} t={`${v.service}, ${day(v.startAt, { weekday: 'long' })} ${day(v.startAt, { hour: 'numeric', minute: '2-digit' })}`} sub={v.status === 'pending' ? t('people.not_confirmed') : [day(v.startAt, { day: 'numeric', month: 'short' }), v.staff].filter(Boolean).join(', ')} />)}</List>
        </Sec>
      )}
      <Sec title={t('people.visits')}>
        {past.length ? (
          <List>{past.map((v) => <Row key={v.id} t={v.service} sub={[day(v.startAt, { day: 'numeric', month: 'short' }), v.staff].filter(Boolean).join(', ')} end={v.status === 'completed' ? v.price != null && <Val>{money(v.price)}</Val> : <Note>{t(['cancelled', 'no_show'].includes(v.status) ? `people.st.${v.status}` : 'people.st.open')}</Note>} />)}</List>
        ) : <Card><p>{t('people.no_visits')}</p></Card>}
      </Sec>
      <List><Row t={t('people.may_message', { name: first })} sub={t('people.may_message_sub')} end={<Toggle on={c.consent?.marketing !== false} label={t('people.may_message', { name: first })} onChange={allow} data-testid="may-message" />} /></List>
      {problem && <p className="u-err">{problem}</p>}
    </div>
  );
}
