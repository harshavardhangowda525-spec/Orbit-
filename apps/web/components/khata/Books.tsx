'use client';

import { Odometer } from '@/components/motion/Kit';
import { useCallback, useEffect, useState } from 'react';
import { EXPENSE_CATEGORIES, type Sentence } from '@orbit/shared';
import { api, apiBlobUrl, apiDownload, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useBridgeNav } from '@/lib/bridge-nav';
import { openWhy } from '@/components/trust/WhySheet';
import { HoldDialog } from '@/components/premium/HoldButton';
import { BarHead } from '@/components/ui/Head';
import { Agent, Btn, Card, Glass, Ic, List, Meter, Page, Row, Sec, Sheet, Small, Stack, Tile, Two, Val, type IconName } from '@/components/ui/Ui';
import { AddSale, ScanBill } from './ScanBill';
import './khata.css';

interface Summary {
  month: string; level: string; currency: string; note: Sentence;
  revenue: { online: number; counter: number; cash: number; total: number };
  expenses: { total: number; byCategory: { category: string; amount: number; count: number }[] };
  profit: number; last: { month: string; revenue: number; expenses: number; profit: number };
  compare: Sentence | null; insights: Sentence[]; upcoming: { id: string; vendor: string; category: string; amount: number; due: string }[];
  gst: { paidOnBills: number; collected: number; bills: number; label: Sentence } | null;
  today: { sales: number; spent: number }; bills: { used: number; limit: number | null }; locked: string[];
}
interface Expense { id: string; vendor: string; billNumber: string | null; billDate: string; booksMonth: string; category: string; total: number; fileIds: string[]; traceId: string | null }

const shift = (m: string, by: number) => {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + by, 15));
  return d.toISOString().slice(0, 7);
};

const DONUT = ['var(--u-main)', '#f26a1b', '#1e9e5a'];
/** Where the money went, as a ring (largest first). */
function Donut({ slices }: { slices: { key: string; amount: number; color: string }[] }) {
  const C = 2 * Math.PI * 52;
  const total = slices.reduce((n, x) => n + x.amount, 0) || 1;
  let at = 0;
  return (
    <svg width="112" height="112" viewBox="0 0 120 120" aria-hidden style={{ flex: 'none' }}>
      <g transform="rotate(-90 60 60)" fill="none" strokeWidth="14">
        {slices.map((x) => {
          const len = Math.max(0, (x.amount / total) * C - 2);
          const el = <circle key={x.key} cx="60" cy="60" r="52" stroke={x.color} strokeDasharray={`${len} ${C - len}`} strokeDashoffset={-at} />;
          at += (x.amount / total) * C;
          return el;
        })}
      </g>
    </svg>
  );
}

const ICON: Record<string, IconName> = { rent: 'shop', electricity: 'bolt', utilities: 'drop', supplies: 'tag', internet: 'pc', salaries: 'people', marketing: 'bulb', transport: 'pin', food: 'gift', equipment: 'card', repairs: 'shield', professional_fees: 'doc' };
interface Bill extends Expense { paymentMode: string | null; source: string }

/**
 * Khata's books: this month's revenue, expenses and profit (with last month for
 * comparison), where the money came from and went, and the bills behind it.
 * Owners and managers see totals; staff can still add bills and sales.
 */
export function Books() {
  const { t, ts, money, lang } = useI18n();
  // ?month=YYYY-MM opens that month (e.g. right after saving a bill dated in another month).
  const [month, setMonth] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const m = new URLSearchParams(window.location.search).get('month');
    return m && /^\d{4}-\d{2}$/.test(m) ? m : null;
  });
  const [s, setS] = useState<Summary | null>(null);
  const [bills, setBills] = useState<Bill[]>([]);
  const [hidden, setHidden] = useState(false);
  const [panel, setPanel] = useState<'none' | 'scan' | 'type' | 'sale'>('none');
  const [error, setError] = useState<string | null>(null);
  const { go, phone } = useBridgeNav();

  const load = useCallback(async () => {
    try {
      const sum = await api<Summary>(`/khata/summary${month ? `?month=${month}` : ''}`);
      setS(sum);
      if (!month) setMonth(sum.month);
      setBills(await api<Bill[]>(`/khata/expenses?month=${sum.month}`));
      setHidden(false);
    } catch (e) {
      if ((e as ApiError).status === 403) setHidden(true);
      else setError((e as ApiError).message);
    }
  }, [month]);
  useEffect(() => void load(), [load]);

  const cur = s?.currency ?? 'INR';
  const monthName = (m: string) => new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${m}-15T00:00:00Z`));
  // After saving a bill, show the month it was filed under (it may not be this month).
  const close = (savedMonth?: string) => { setPanel('none'); if (savedMonth && savedMonth !== month) setMonth(savedMonth); else load(); };

  const cats = s ? [...s.expenses.byCategory].sort((a, b) => b.amount - a.amount) : [];
  const top = cats.slice(0, 3);
  const rest = cats.slice(3).reduce((n, c) => n + c.amount, 0);
  const slices = [...top.map((c, i) => ({ key: c.category, label: t(`khata.cat.${c.category}`), amount: c.amount, color: DONUT[i] })), ...(rest > 0 ? [{ key: 'other', label: t('khata.other'), amount: rest, color: '#a5a5ae' }] : [])];

  const loc = lang === 'en' ? 'en-IN' : `${lang}-IN`;
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(loc, { day: 'numeric', month: 'short' });
  const from = s ? [
    { key: 'cash', label: t('khata.src.cash'), amount: s.revenue.cash }, { key: 'counter', label: t('khata.src.counter'), amount: s.revenue.counter }, { key: 'online', label: t('khata.src.online'), amount: s.revenue.online },
  ].filter((r) => r.amount > 0 || r.key === 'cash') : [];

  const hero = s && (
    <Glass>
      <div className="mn-month">
        <button type="button" aria-label={t('khata.prev')} onClick={() => setMonth(shift(s.month, -1))}><Ic n="back" size={20} w={2.2} /></button>
        <span>{monthName(s.month)}</span>
        {s.month < new Date().toISOString().slice(0, 7) ? <button type="button" aria-label={t('khata.next')} onClick={() => setMonth(shift(s.month, 1))}><Ic n="chev" size={20} w={2.2} /></button> : <i />}
      </div>
      <div className="mn-mid">
        <div className="mn-big" data-testid="books-profit"><Odometer value={s.profit} from0 format={(v) => money(Math.round(v), cur)} /></div>
        <p className={s.profit < 0 ? 'neg' : ''}>{s.compare ? ts(s.compare) : t('khata.profit')}</p>
      </div>
      <div className="mn-foot"><span>{t('khata.in')} <b data-testid="books-revenue">{money(s.revenue.total, cur)}</b></span><span>{t('khata.out')} <b data-testid="books-expenses">{money(s.expenses.total, cur)}</b></span></div>
    </Glass>
  );
  const actions = (
    <Two>
      <Btn ic="cam" onClick={() => setPanel('scan')} data-testid="books-scan">{t('khata.scan.title')}</Btn>
      <Btn kind="white" ic="plus" onClick={() => setPanel('sale')} data-testid="books-sale">{t('khata.sale.title')}</Btn>
    </Two>
  );
  const went = s && (
    <Sec title={t('khata.expenses_by')}>
      <Card>
        {s.locked.includes('breakdown') ? <p>{t('khata.locked.breakdown')}</p> : slices.length === 0 ? <p>{t('khata.no_bills')}</p> : (
          <div className="mn-went">
            <Donut slices={slices} />
            <div>{slices.map((x) => <div key={x.key}><i style={{ background: x.color }} /><span>{x.label}</span><b>{money(x.amount, cur)}</b></div>)}</div>
          </div>
        )}
      </Card>
    </Sec>
  );
  const came = s && (
    <Sec title={t('khata.came_from')}>
      <Card>
        <ul className="mn-came">{from.map((r) => <li key={r.key}><div><span>{r.label}</span><b>{money(r.amount, cur)}</b></div><Meter tone="ok" value={r.amount} max={s.revenue.total} /></li>)}</ul>
      </Card>
    </Sec>
  );
  const billList = s && (
    <Sec title={t('khata.bills_title')} end={s.bills.limit != null && s.bills.used > 0 ? t('khata.bills_used', { used: s.bills.used, limit: s.bills.limit }) : t('khata.bills_month', { count: bills.length })}>
      <List>
        {bills.length === 0 && <div className="u-empty">{t('khata.no_bills')}</div>}
        {bills.map((b) => <Row key={b.id} className="bill-item" lead={<Tile n={ICON[b.category] ?? 'doc'} />} t={b.vendor} sub={`${t(`khata.cat.${b.category}`)}, ${day(b.billDate)}`} end={<Val>{money(b.total, cur)}</Val>} onClick={() => go({ view: 'money', section: 'bill', id: b.id })} />)}
      </List>
    </Sec>
  );
  const extra = s && (
    <>
      {s.insights.length > 0 && <Sec title={t('khata.insights')} data-testid="books-insights"><List>{s.insights.map((x, i) => <Row key={i} plain t={ts(x)} />)}</List></Sec>}
      {s.upcoming.length > 0 && <Sec title={t('khata.upcoming')}><List>{s.upcoming.map((u) => <Row key={u.id} plain t={u.vendor} sub={day(u.due)} end={<Val mut>{money(u.amount, cur)}</Val>} />)}</List></Sec>}
      {s.gst && (
        <Sec title={t('khata.gst.title')} data-testid="books-gst">
          <List>
            <Row plain t={t('khata.gst.paid')} end={<Val>{money(s.gst.paidOnBills, cur)}</Val>} />
            <Row plain t={t('khata.gst.collected')} end={<Val>{money(s.gst.collected, cur)}</Val>} />
          </List>
          <Small>{ts(s.gst.label)}</Small>
        </Sec>
      )}
      <List>
        {s.locked.includes('monthlyReport')
          ? <Row lead={<Tile n="doc" />} t={t('khata.report')} sub={t('khata.locked.report')} onClick={() => go({ view: 'plan' })} />
          : <Row lead={<Tile n="doc" />} t={t('khata.report')} sub={t('khata.report_sub')} onClick={() => window.open(`/books/report?month=${s.month}`, '_blank', 'noopener')} />}
        {!s.locked.includes('excelExport') && <Row lead={<Tile n="down" />} t={t('khata.excel')} go={false} onClick={() => apiDownload(`/khata/report.xlsx?month=${s.month}`, `orbit-books-${s.month}.xlsx`, true).catch((e) => setError(e.message))} />}
      </List>
      <Small>{ts(s.note)} {t('khata.not_advice')}</Small>
    </>
  );
  const notes = <>{hidden && <p className="u-okmsg">{t('khata.staff_note')}</p>}{error && <p className="u-err">{error}</p>}</>;
  return (
    <div data-testid="books">
      {phone ? (
        <div className="u-col">{notes}<Stack>{hero}{actions}</Stack>{went}{came}{billList}{extra}</div>
      ) : (
        <div className="u-cols" style={{ ['--u-right' as string]: '400px' }}>
          <div className="u-col">{notes}{hero}{actions}{billList}</div>
          <div className="u-col">{went}{came}{extra}</div>
        </div>
      )}
      {(panel === 'scan' || panel === 'type') && <Sheet title={t('khata.scan.title')} onClose={() => close()}><ScanBill key={panel} manual={panel === 'type'} onDone={close} currency={cur} month={s?.month} /></Sheet>}
      {panel === 'sale' && <Sheet title={t('khata.sale.title')} onClose={() => close()}>{s?.locked.includes('cashLogging') ? <div className="u-stack"><p className="u-small">{t('khata.locked.cash')}</p><Btn onClick={() => { setPanel('none'); go({ view: 'plan' }); }}>{t('khata.see_plans')}</Btn></div> : <AddSale onDone={() => close()} currency={cur} />}</Sheet>}
    </div>
  );
}

/** One bill: what it is, which month it counts in, its photo, and why Khata filed it there. */
export function BillPage({ id }: { id: string }) {
  const { t, money, lang } = useI18n();
  const { back } = useBridgeNav();
  const [b, setB] = useState<(Bill & { gstin: string | null }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const load = useCallback(() => api<Bill & { gstin: string | null }>(`/khata/expenses/${id}`).then(setB).catch((e) => setErr((e as ApiError).message)), [id]);
  useEffect(() => void load(), [load]);
  const save = (body: object) => {
    setErr(null);
    setB((x) => (x ? { ...x, ...body } : x));
    return api(`/khata/expenses/${id}`, { method: 'PATCH', body }).catch((e) => { setErr((e as ApiError).message); void load(); });
  };
  const remove = async () => {
    setRemoving(false);
    try {
      await api(`/khata/expenses/${id}`, { method: 'DELETE' });
      back();
    } catch (e) {
      setErr((e as ApiError).message);
    }
  };
  const date = b && new Date(`${b.billDate}T12:00:00Z`).toLocaleDateString(lang === 'en' ? 'en-IN' : `${lang}-IN`, { day: 'numeric', month: 'long' });
  return (
    <Page className="u-narrow" data-testid="bill">
      <BarHead title={t('khata.bill.title')} onBack={back} />
      {err && <p className="u-err">{err}</p>}
      {b && (
        <>
          <div className="mn-top"><div>{money(b.total)}</div><p>{b.vendor}, {date}</p></div>
          <List>
            <Row plain as="label" t={t('khata.bill.category')} end={<select value={b.category} onChange={(e) => save({ category: e.target.value })}>{EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`khata.cat.${c}`)}</option>)}</select>} />
            <Row plain as="label" t={t('khata.bill.books')} end={<input className="mn-monthpick" type="month" value={b.booksMonth} onChange={(e) => e.target.value && save({ booksMonth: e.target.value })} data-testid="bill-month-edit" />} />
            {b.billNumber && <Row plain t={t('khata.bill.number')} end={<Val mut>{b.billNumber}</Val>} />}
            {b.paymentMode && <Row plain t={t('khata.bill.paid_by')} end={<Val mut>{t(`khata.mode.${b.paymentMode}`)}</Val>} />}
            {b.gstin && <Row plain t="GSTIN" end={<Val mut>{b.gstin}</Val>} />}
            {b.fileIds.length > 0 && <Row plain t={t('khata.bill.photo')} onClick={async () => setPhoto(await apiBlobUrl(`/files/${b.fileIds[0]}`))} />}
          </List>
          <Sec title={t('khata.bill.why')}>
            <Card>
              <div className="mn-why"><Agent agent="khata" size={32} /><span>{t('khata.bill.why_text', { vendor: b.vendor, category: t(`khata.cat.${b.category}`) })}{' '}<button type="button" className="u-link" onClick={() => openWhy(b.traceId)}>{t('why.link')}</button></span></div>
            </Card>
          </Sec>
          <Btn kind="bad" onClick={() => setRemoving(true)}>{t('khata.bill.delete')}</Btn>
        </>
      )}
      {photo && <Sheet title={t('khata.bill.photo')} onClose={() => { URL.revokeObjectURL(photo); setPhoto(null); }}><img src={photo} alt={t('khata.view_bill')} style={{ width: '100%', borderRadius: 14 }} /></Sheet>}
      {removing && <HoldDialog title={t('khata.bill.delete')} body={t('khata.bill.delete_sub')} action={t('hold.confirm')} onConfirm={remove} onClose={() => setRemoving(false)} />}
    </Page>
  );
}
