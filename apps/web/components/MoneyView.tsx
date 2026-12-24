'use client';

import { HoldDialog } from '@/components/premium/HoldButton';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BillPage, Books } from './khata/Books';
import { computeInvoice, GST_RATES, gstinState } from '@orbit/shared';
import { api, ApiError } from '@/lib/api';
import { useBridgeNav } from '@/lib/bridge-nav';
import { useI18n } from '@/lib/i18n';
import { BarHead, TopHead } from '@/components/ui/Head';
import { Btn, Card, Field, Glass, List, Page, Person, Row, Sec, Seg, Small, Stack, Tile, Toggle, Two, Val } from '@/components/ui/Ui';

interface Invoice {
  id: string; number: string | null; status: 'draft' | 'sent' | 'overdue' | 'paid' | 'cancelled'; currency: string;
  customerName: string | null; customerPhone: string | null; lines: { description: string; qty: number; unitPrice: number; taxRate: number; taxable: number; tax: number; amount: number }[];
  tax: { cgst: number; sgst: number; igst: number; interState: boolean }; subtotal: number; taxTotal: number; total: number; amountPaid: number;
  dueAt: string | null; issuedAt: string | null; paidAt: string | null; payUrl: string | null; reminders: number;
}
interface Profile { legalName: string | null; gstin: string | null; state: string | null; stateName: string | null; defaultTaxRate: number; pricesIncludeTax: boolean; invoicePrefix: string; invoiceNotes: string | null; paymentTermsDays: number; currency: string; razorpay: boolean }
interface Summary { today: number; month: number; outstanding: number; overdue: number; drafts: number; currency: string }

/** Money: Khata's books (earned, spent, kept) and Ledger's invoices. */
export function MoneyView({ owner }: { owner?: string | null }) {
  const { t } = useI18n();
  const { route, go, phone } = useBridgeNav();
  const tab = route.section === 'invoices' ? 'invoices' : 'books';
  return (
    <Page>
      <TopHead title={t('view.money')} owner={owner} />
      <div style={phone ? undefined : { maxWidth: 320 }}>
        <Seg label={t('view.money')} value={tab} onChange={(k) => go({ view: 'money', section: k === 'invoices' ? k : undefined }, { replace: true })}
          items={[{ k: 'books', label: t('khata.tab.books'), testId: 'tab-books' }, { k: 'invoices', label: t('khata.tab.invoices'), testId: 'tab-invoices' }]} />
      </div>
      {tab === 'books' ? <Books /> : <Invoices />}
    </Page>
  );
}

/** The pages inside Money: one bill, one invoice, a new invoice, and the two settings. */
export function MoneyPage() {
  const { route } = useBridgeNav();
  if (route.section === 'bill') return <BillPage id={route.id ?? ''} />;
  if (route.section === 'invoice') return <InvoicePage id={route.id ?? ''} />;
  if (route.section === 'new-invoice') return <NewInvoicePage />;
  if (route.section === 'deposits') return <DepositsPage />;
  return <GstPage />;
}

function useDay() {
  const { lang } = useI18n();
  return (d: string) => new Date(d).toLocaleDateString(lang === 'en' ? 'en-IN' : `${lang}-IN`, { day: 'numeric', month: 'short' });
}

function Invoices() {
  const { t, money } = useI18n();
  const { go, phone } = useBridgeNav();
  const day = useDay();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [rows, setRows] = useState<Invoice[] | null>(null);
  const [all, setAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const fail = (e: unknown) => setError((e as ApiError).message);
    api<Summary>('/ledger/summary').then(setSummary).catch(fail);
    api<Profile>('/ledger/profile').then(setProfile).catch(() => undefined);
    api<Invoice[]>('/ledger/invoices').then(setRows).catch(fail);
  }, []);

  const cur = summary?.currency ?? 'INR';
  const line = (i: Invoice) => {
    const what = i.lines[0]?.description ?? i.number ?? t('money.draft');
    const when = i.status === 'paid' && i.paidAt ? day(i.paidAt) : i.dueAt && i.status !== 'draft' && i.status !== 'cancelled' ? t('money.due', { date: day(i.dueAt) }) : null;
    const name = i.customerName ?? t('money.no_customer');
    return (
      <Row key={i.id} lead={<Person name={name} />} t={name} sub={[what, when].filter(Boolean).join(', ')} go={false} onClick={() => go({ view: 'money', section: 'invoice', id: i.id })} data-invoice={i.id}
        end={<span className="u-end2"><Val>{money(i.total, i.currency)}</Val><b className={`st-${i.status}`}>{t(`money.status.${i.status}`)}</b></span>} />
    );
  };
  const group = (title: string, list: Invoice[]) => list.length > 0 && <Sec key={title} title={title}><List>{list.map(line)}</List></Sec>;
  const by = (...s: Invoice['status'][]) => (rows ?? []).filter((r) => s.includes(r.status));
  const paid = by('paid');
  const lists = (
    <>
      {rows?.length === 0 && <Card><div className="u-empty">{t('money.empty')}</div></Card>}
      {group(t('money.filter.unpaid'), by('overdue', 'sent'))}
      {group(t('money.filter.draft'), by('draft'))}
      {group(t('money.filter.paid'), all ? paid : paid.slice(0, 8))}
      {!all && paid.length > 8 && <Btn kind="text" onClick={() => setAll(true)}>{t('money.show_all', { count: paid.length })}</Btn>}
      {group(t('money.status.cancelled'), by('cancelled'))}
    </>
  );
  const hero = summary && (
    <Glass>
      <div className="mn-label">{t('money.still')}</div>
      <div className="mn-big">{money(summary.outstanding, cur)}</div>
      <div className="mn-foot"><span>{t('money.today_short')} <b>{money(summary.today, cur)}</b></span><span>{t('today.month')} <b>{money(summary.month, cur)}</b></span></div>
    </Glass>
  );
  const create = <Btn ic="plus" onClick={() => go({ view: 'money', section: 'new-invoice' })}>{t('money.new')}</Btn>;
  const setup = profile && (
    <Sec title={t('money.setup')}>
      <List>
        <Row lead={<Tile n="shield" />} t={profile.gstin ? t('money.gst_settings') : t('money.add_gstin')} sub={profile.gstin ?? t('money.add_gstin_sub')} onClick={() => go({ view: 'money', section: 'gst' })} />
        {!profile.razorpay && <Row lead={<Tile n="bolt" />} t={t('money.go_online')} sub={t('money.go_online_sub')} onClick={() => go({ view: 'powers' })} />}
        <Row lead={<Tile n="cal" />} t={t('money.deposit_row')} sub={t('money.deposit_row_sub')} onClick={() => go({ view: 'money', section: 'deposits' })} />
      </List>
    </Sec>
  );
  const err = error && <p className="u-err">{error}</p>;
  if (phone) return <div className="u-col" data-testid="money">{err}<Stack>{hero}{create}</Stack>{lists}{setup}</div>;
  return (
    <div className="u-cols" style={{ ['--u-right' as string]: '360px' }} data-testid="money">
      <div className="u-col">{err}{lists}</div>
      <div className="u-col">{hero}{create}{setup}</div>
    </div>
  );
}

interface SentResult { url: string; delivered: boolean; channel?: string }
/** "Save and send" opens the invoice's own page: how the sending went is shown there. */
let justSent: (SentResult & { id: string }) | null = null;

function InvoicePage({ id }: { id: string }) {
  const { t, money, lang } = useI18n();
  const { back } = useBridgeNav();
  const day = useDay();
  const [inv, setInv] = useState<Invoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [voiding, setVoiding] = useState(false);
  useEffect(() => {
    api<Invoice>(`/ledger/invoices/${id}`).then(setInv).catch((e) => setMsg({ ok: false, text: (e as ApiError).message }));
  }, [id]);
  const sent = (r: SentResult) => {
    setLink(r.url);
    setMsg(r.delivered ? { ok: true, text: t('money.sent_on', { channel: t(`channel.${r.channel}`) }) } : { ok: false, text: t('money.not_sent') });
  };
  useEffect(() => {
    if (justSent?.id === id) sent(justSent);
    justSent = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const act = async (path: string, body?: object) => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await api<any>(`/ledger/invoices/${id}/${path}`, { body: body ?? {} });
      setInv(r);
      if (path === 'send') sent(r);
    } catch (e) {
      setMsg({ ok: false, text: (e as ApiError).message });
    } finally {
      setBusy(false);
    }
  };
  const final = !inv || inv.status === 'paid' || inv.status === 'cancelled';
  const sum = (l: string, v: number, strong = false) => <Row key={l} plain={!strong} t={l} end={<Val mut={!strong}>{money(v, inv!.currency)}</Val>} />;
  return (
    <Page className="u-narrow">
      <BarHead title={inv?.number ?? t('money.invoice')} onBack={back} />
      {msg && <p className={msg.ok ? 'u-okmsg' : 'u-err'} role="status">{msg.text}</p>}
      {inv && (
        <>
          <div className="mn-top">
            <div>{money(inv.total, inv.currency)}</div>
            <p>{inv.customerName ?? t('money.no_customer')}, <b className={`st-${inv.status}`}>{t(`money.status.${inv.status}`)}</b></p>
          </div>
          {link && (
            <Card>
              <div className="u-stack tight">
                <input className="u-input" readOnly value={link} aria-label={t('money.invoice')} onFocus={(e) => e.target.select()} />
                <Btn small kind="soft" onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true))}>{copied ? t('common.copied') : t('common.copy')}</Btn>
              </div>
            </Card>
          )}
          <List>
            {inv.lines.map((l, k) => <Row key={k} plain t={`${l.description}${l.qty !== 1 ? ` × ${l.qty}` : ''}`} end={<Val>{money(l.amount, inv.currency)}</Val>} />)}
            {inv.taxTotal > 0 && sum(t('money.taxable'), inv.subtotal)}
            {inv.tax.interState ? sum('IGST', inv.tax.igst) : inv.taxTotal > 0 && [sum('CGST', inv.tax.cgst), sum('SGST', inv.tax.sgst)]}
            {sum(t('money.total'), inv.total, true)}
          </List>
          {inv.status === 'paid' && inv.paidAt && <Small>{t('money.paid_on', { date: new Date(inv.paidAt).toLocaleString(lang === 'en' ? 'en-IN' : `${lang}-IN`, { dateStyle: 'medium', timeStyle: 'short' }) })}</Small>}
          {inv.dueAt && !final && inv.status !== 'draft' && <Small>{t('money.due', { date: day(inv.dueAt) })}{inv.reminders > 0 ? `, ${t('money.reminders', { n: inv.reminders })}` : ''}</Small>}
          {!final && (
            <Stack>
              <Btn disabled={busy} onClick={() => act('send')}>{inv.status === 'draft' ? t('money.send') : t('money.resend')}</Btn>
              <Two>
                <Btn kind="white" disabled={busy} onClick={() => act('paid', { method: 'cash' })}>{t('money.paid_cash')}</Btn>
                <Btn kind="white" disabled={busy} onClick={() => act('paid', { method: 'upi' })}>{t('money.paid_upi')}</Btn>
              </Two>
              {inv.payUrl && <Btn kind="text" disabled={busy} onClick={() => act('refresh')}>{t('money.check')}</Btn>}
              <Btn kind="bad" disabled={busy} onClick={() => setVoiding(true)}>{t('money.cancel')}</Btn>
            </Stack>
          )}
        </>
      )}
      {voiding && <HoldDialog title={t('money.cancel')} body={t('money.cancel_confirm')} action={t('money.hold_cancel')} onConfirm={() => { setVoiding(false); void act('cancel'); }} onClose={() => setVoiding(false)} />}
    </Page>
  );
}

function useProfile() {
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => {
    api<Profile>('/ledger/profile').then(setProfile).catch(() => undefined);
  }, []);
  return profile;
}
function NewInvoicePage() {
  const { t } = useI18n();
  const { go, back } = useBridgeNav();
  const profile = useProfile();
  return (
    <Page className="u-narrow">
      <BarHead title={t('money.new')} onBack={back} />
      {profile && <InvoiceForm profile={profile} onDone={(id) => go({ view: 'money', section: 'invoice', id }, { replace: true })} />}
    </Page>
  );
}
function GstPage() {
  const { t } = useI18n();
  const { back } = useBridgeNav();
  const profile = useProfile();
  return (
    <Page className="u-narrow">
      <BarHead title={t('money.gst_title')} onBack={back} />
      {profile && <GstSettings profile={profile} onDone={back} />}
    </Page>
  );
}

type LineDraft = { description: string; qty: string; unitPrice: string; taxRate: number };

function InvoiceForm({ profile, onDone }: { profile: Profile; onDone: (id: string) => void }) {
  const { t, money } = useI18n();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [gstin, setGstin] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([{ description: '', qty: '1', unitPrice: '', taxRate: profile.defaultTaxRate }]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const totals = useMemo(
    () => computeInvoice(lines.map((l) => ({ description: l.description, qty: Number(l.qty) || 0, unitPrice: Number(l.unitPrice) || 0, taxRate: l.taxRate })), {
      inclusive: profile.pricesIncludeTax, registered: !!profile.gstin, sellerState: profile.state, buyerState: gstinState(gstin) ?? profile.state,
    }),
    [lines, gstin, profile],
  );
  const set = (i: number, patch: Partial<LineDraft>) => setLines(lines.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const save = async (send: boolean) => {
    setBusy(true);
    setErr(null);
    try {
      const inv = await api<{ id: string }>('/ledger/invoices', {
        body: {
          customer: { name: name || undefined, phone: phone || undefined, gstin: gstin || undefined },
          lines: lines.filter((l) => l.description.trim()).map((l) => ({ description: l.description, qty: Number(l.qty) || 1, unitPrice: Number(l.unitPrice) || 0, taxRate: profile.gstin ? l.taxRate : 0 })),
        },
      });
      if (send) justSent = { ...(await api<SentResult>(`/ledger/invoices/${inv.id}/send`, { body: {} })), id: inv.id };
      onDone(inv.id);
    } catch (e) {
      setErr((e as ApiError).message);
      setBusy(false);
    }
  };
  const total = (l: string, v: number, strong = false) => <Row plain={!strong} t={l} end={<Val mut={!strong}>{money(v)}</Val>} />;
  return (
    <div className="u-col" data-testid="invoice-form">
      <Card>
        <div className="u-stack">
          <Field label={t('money.f.name')}><input className="u-input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label={t('money.f.phone')}><input className="u-input" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
          {profile.gstin && <Field label={`${t('money.f.gstin')} (${t('common.optional')})`}><input className="u-input" value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} /></Field>}
        </div>
      </Card>
      <Sec title={t('money.items')} end={<button type="button" className="u-link tap" style={{ margin: '-10px 0' }} onClick={() => setLines([...lines, { description: '', qty: '1', unitPrice: '', taxRate: profile.defaultTaxRate }])}>{t('money.add_line')}</button>}>
        {lines.map((l, i) => (
          <Card key={i}>
            <div className="u-stack">
              <input className="u-input" aria-label={t('money.f.item')} placeholder={t('money.f.item')} value={l.description} onChange={(e) => set(i, { description: e.target.value })} />
              <div className="u-two">
                <Field label={t('money.f.price')}><input className="u-input" placeholder="₹" inputMode="decimal" value={l.unitPrice} onChange={(e) => set(i, { unitPrice: e.target.value })} /></Field>
                <Field label={t('money.f.qty')}><input className="u-input" inputMode="decimal" value={l.qty} onChange={(e) => set(i, { qty: e.target.value })} /></Field>
                {profile.gstin && (
                  <Field label="GST"><select className="u-input" value={l.taxRate} onChange={(e) => set(i, { taxRate: Number(e.target.value) })}>{GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</select></Field>
                )}
              </div>
            </div>
          </Card>
        ))}
      </Sec>
      <List>
        {profile.gstin && total(t('money.taxable'), totals.subtotal)}
        {profile.gstin && (totals.interState ? total('IGST', totals.igst) : <>{total('CGST', totals.cgst)}{total('SGST', totals.sgst)}</>)}
        {total(t('money.total'), totals.total, true)}
      </List>
      {profile.gstin && <Small>{profile.pricesIncludeTax ? t('money.incl') : t('money.excl')}</Small>}
      {err && <p className="u-err">{err}</p>}
      <Stack>
        <Btn disabled={busy || totals.total <= 0} onClick={() => save(true)}>{t('money.save_send')}</Btn>
        <Btn kind="text" disabled={busy || totals.total <= 0} onClick={() => save(false)}>{t('money.save_draft')}</Btn>
      </Stack>
    </div>
  );
}

function GstSettings({ profile, onDone }: { profile: Profile; onDone: () => void }) {
  const { t } = useI18n();
  const [v, setV] = useState({ legalName: profile.legalName ?? '', gstin: profile.gstin ?? '', defaultTaxRate: profile.defaultTaxRate, pricesIncludeTax: profile.pricesIncludeTax, invoicePrefix: profile.invoicePrefix, paymentTermsDays: profile.paymentTermsDays, invoiceNotes: profile.invoiceNotes ?? '' });
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/ledger/profile', { method: 'PATCH', body: v });
      onDone();
    } catch (x) {
      setErr((x as ApiError).message);
    }
  };
  return (
    <form className="u-col" onSubmit={save} data-testid="gst-settings">
      <Card>
        <div className="u-stack">
          <Field label={t('money.f.legal_name')}><input className="u-input" value={v.legalName} onChange={(e) => setV({ ...v, legalName: e.target.value })} /></Field>
          <Field label={`GSTIN (${t('common.optional')})`} hint={t('money.h.gstin')}><input className="u-input" value={v.gstin} onChange={(e) => setV({ ...v, gstin: e.target.value.toUpperCase() })} placeholder="29ABCDE1234F1Z5" /></Field>
          <div className="u-two">
            <Field label={t('money.f.default_rate')}><select className="u-input" value={v.defaultTaxRate} onChange={(e) => setV({ ...v, defaultTaxRate: Number(e.target.value) })}>{GST_RATES.map((r) => <option key={r} value={r}>{r}%</option>)}</select></Field>
            <Field label={t('money.f.terms')}><input className="u-input" inputMode="numeric" value={v.paymentTermsDays} onChange={(e) => setV({ ...v, paymentTermsDays: Number(e.target.value) || 0 })} /></Field>
          </div>
          <Field label={t('money.f.prefix')}><input className="u-input" value={v.invoicePrefix} maxLength={4} onChange={(e) => setV({ ...v, invoicePrefix: e.target.value.toUpperCase() })} /></Field>
          <Field label={t('money.f.notes')}><textarea className="u-input" rows={2} value={v.invoiceNotes} onChange={(e) => setV({ ...v, invoiceNotes: e.target.value })} /></Field>
        </div>
      </Card>
      <List><Row plain t={t('money.f.inclusive')} end={<Toggle on={v.pricesIncludeTax} label={t('money.f.inclusive')} onChange={(on) => setV({ ...v, pricesIncludeTax: on })} />} /></List>
      {err && <p className="u-err">{err}</p>}
      <Btn type="submit">{t('meta.save')}</Btn>
    </form>
  );
}

/** Pay to confirm: services that need a deposit before the booking is confirmed. */
function DepositsPage() {
  const { t, money } = useI18n();
  const { back, go } = useBridgeNav();
  const razorpay = !!useProfile()?.razorpay;
  const [rows, setRows] = useState<{ id: string; name: string; price: number | null; depositRequired: boolean; depositAmount: number | null }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    api<any[]>('/ledger/services').then(setRows).catch((e) => setErr((e as ApiError).message));
  }, []);
  const save = useCallback(async (id: string, required: boolean, amount: number | null) => {
    try {
      const r = await api<any>(`/ledger/services/${id}/deposit`, { method: 'PATCH', body: { required, amount } });
      setRows((xs) => (xs ?? []).map((x) => (x.id === id ? { ...x, ...r } : x)));
    } catch (e) {
      setErr((e as ApiError).message);
    }
  }, []);
  return (
    <Page className="u-narrow" data-testid="deposits">
      <BarHead title={t('money.deposit_row')} onBack={back} />
      <Small>{razorpay ? t('money.deposits_sub') : t('money.deposits_need_razorpay')}</Small>
      {!razorpay && <Btn onClick={() => go({ view: 'powers' })}>{t('money.go_online_sub')}</Btn>}
      {err && <p className="u-err">{err}</p>}
      {rows && rows.length > 0 && (
        <List>
          {rows.map((r) => (
            <Row key={r.id} plain t={r.name} sub={r.price ? money(r.price) : undefined}
              end={<>
                {r.depositRequired && <input className="u-input" style={{ width: 96, minHeight: 44 }} inputMode="decimal" aria-label={t('money.deposit_amount')} placeholder={r.price ? money(Math.round(r.price * 0.25)) : '₹'} defaultValue={r.depositAmount ?? ''} onBlur={(e) => save(r.id, true, e.target.value ? Number(e.target.value) : null)} />}
                <Toggle on={r.depositRequired} label={r.name} disabled={!razorpay} onChange={(on) => save(r.id, on, r.depositAmount)} />
              </>} />
          ))}
        </List>
      )}
    </Page>
  );
}
