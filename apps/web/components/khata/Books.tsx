'use client';

import { Odometer } from '@/components/motion/Kit';
import { useCallback, useEffect, useState } from 'react';
import { CATEGORY_COLORS, EXPENSE_CATEGORIES, type Sentence } from '@orbit/shared';
import { api, apiBlobUrl, apiDownload, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useCountUp } from '@/lib/motion';
import { openWhy } from '@/components/trust/WhySheet';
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

function Big({ value, currency, tone, animate }: { value: number; currency: string; tone: string; animate: boolean }) {
  const { money } = useI18n();
  return <div className="lq-profit-big" data-testid={`books-${tone}`}><Odometer value={value} from0={animate} format={(v) => money(Math.round(v), currency)} /></div>;
}

const DONUT = ['#0A64FF', '#F26B1D', '#1E9E5A'];
/** Where the money went, as a ring (largest first). */
function Donut({ slices }: { slices: { key: string; amount: number; color: string }[] }) {
  const C = 2 * Math.PI * 52;
  const total = slices.reduce((n, x) => n + x.amount, 0) || 1;
  let at = 0;
  return (
    <svg width="112" height="112" viewBox="0 0 120 120" aria-hidden className="lq-donut">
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

function Bars({ rows, currency }: { rows: { key: string; label: string; amount: number; color: string }[]; currency: string }) {
  const { money } = useI18n();
  const max = Math.max(1, ...rows.map((r) => r.amount));
  return (
    <ul className="books-bars">
      {rows.map((r) => (
        <li key={r.key}>
          <span className="books-bar-label">{r.label}</span>
          <span className="books-bar-track"><i style={{ width: `${(r.amount / max) * 100}%`, background: r.color }} /></span>
          <b>{money(r.amount, currency)}</b>
        </li>
      ))}
    </ul>
  );
}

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
  const [bills, setBills] = useState<Expense[]>([]);
  const [hidden, setHidden] = useState(false);
  const [panel, setPanel] = useState<'none' | 'scan' | 'type' | 'sale'>('none');
  const [error, setError] = useState<string | null>(null);
  const [photo, setPhoto] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const sum = await api<Summary>(`/khata/summary${month ? `?month=${month}` : ''}`);
      setS(sum);
      if (!month) setMonth(sum.month);
      setBills(await api<Expense[]>(`/khata/expenses?month=${sum.month}`));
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

  const actions = (
    <div className="lq-money-actions rv">
      <button className="lq-big primary" onClick={() => setPanel('scan')} data-testid="books-scan">{t('khata.scan.button')}</button>
      <button className="lq-big" onClick={() => setPanel('sale')} data-testid="books-sale">{t('khata.sale.button')}</button>
    </div>
  );
  const cats = s ? [...s.expenses.byCategory].sort((a, b) => b.amount - a.amount) : [];
  const top = cats.slice(0, 3);
  const rest = cats.slice(3).reduce((n, c) => n + c.amount, 0);
  const slices = [...top.map((c, i) => ({ key: c.category, label: t(`khata.cat.${c.category}`), amount: c.amount, color: DONUT[i] })), ...(rest > 0 ? [{ key: 'other', label: t('khata.other'), amount: rest, color: '#B5B6BE' }] : [])];

  return (
    <section className="stack books" data-testid="books">
      {hidden && <p className="note small">{t('khata.staff_note')}</p>}
      {error && <p className="error small">{error}</p>}
      {s && (
        <div className="lq-profit rv">
          <div className="lq-profit-top">
            <span>{t('khata.profit')} · {monthName(s.month)}</span>
            <span className="lq-month-nav">
              <button aria-label={t('khata.prev')} onClick={() => setMonth(shift(s.month, -1))}>‹</button>
              <button aria-label={t('khata.next')} onClick={() => setMonth(shift(s.month, 1))} disabled={s.month >= new Date().toISOString().slice(0, 7)}>›</button>
            </span>
          </div>
          <Big value={s.profit} currency={cur} tone="profit" animate />
          <div className="lq-inout">
            <span><span className="lq-muted">{t('khata.in')}</span> <b data-testid="books-revenue">{money(s.revenue.total, cur)}</b></span>
            <span><span className="lq-muted">{t('khata.out')}</span> <b data-testid="books-expenses">{money(s.expenses.total, cur)}</b></span>
          </div>
        </div>
      )}
      {s && (
        <div className="lq-donut-card rv">
          {s.locked.includes('breakdown') ? (
            <p className="lq-muted" style={{ margin: 0 }}>{t('khata.locked.breakdown')}</p>
          ) : slices.length === 0 ? (
            <p className="lq-muted" style={{ margin: 0 }}>{t('khata.no_bills')}</p>
          ) : (
            <>
              <Donut slices={slices} />
              <div className="lq-legend">
                {slices.map((x) => (
                  <span key={x.key}><span><i style={{ background: x.color }} />{x.label}</span><b>{money(x.amount, cur)}</b></span>
                ))}
              </div>
            </>
          )}
        </div>
      )}
      {actions}
      <button className="lq-type-bill" onClick={() => setPanel('type')}>{t('khata.scan.type')}</button>
      {panel === 'scan' && <ScanBill onDone={close} currency={cur} month={s?.month} />}
      {panel === 'type' && <ScanBill onDone={close} manual currency={cur} month={s?.month} />}
      {panel === 'sale' && <AddSale onDone={() => close()} currency={cur} />}

      {s && (
        <>
          {s.compare && <p className="books-compare">{ts(s.compare)}</p>}
          <p className="small muted" style={{ margin: 0 }}>{ts(s.note)}</p>

          <div className="books-cols">
            <div className="card stack">
              <b>{t('khata.revenue_by')}</b>
              <Bars currency={cur} rows={[
                { key: 'online', label: t('khata.src.online'), amount: s.revenue.online, color: '#a99bff' },
                { key: 'counter', label: t('khata.src.counter'), amount: s.revenue.counter, color: '#5ee0b5' },
                { key: 'cash', label: t('khata.src.cash'), amount: s.revenue.cash, color: '#ffc857' },
              ]} />
            </div>
            <div className="card stack">
              <b>{t('khata.expenses_by')}</b>
              {s.locked.includes('breakdown') ? (
                <p className="small muted">{t('khata.locked.breakdown')}</p>
              ) : s.expenses.byCategory.length === 0 ? (
                <p className="small muted">{t('khata.no_bills')}</p>
              ) : (
                <Bars currency={cur} rows={s.expenses.byCategory.map((c) => ({ key: c.category, label: t(`khata.cat.${c.category}`), amount: c.amount, color: CATEGORY_COLORS[c.category] ?? '#9aa0b4' }))} />
              )}
            </div>
          </div>

          {s.insights.length > 0 && (
            <div className="card stack" data-testid="books-insights">
              <b>{t('khata.insights')}</b>
              <ul className="books-list">{s.insights.map((x, i) => <li key={i}>{ts(x)}</li>)}</ul>
            </div>
          )}
          {s.upcoming.length > 0 && (
            <div className="card stack">
              <b>{t('khata.upcoming')}</b>
              <ul className="books-list">
                {s.upcoming.map((u) => <li key={u.id}>{t('khata.upcoming_line', { vendor: u.vendor, amount: money(u.amount, cur), date: new Date(`${u.due}T12:00:00Z`).toLocaleDateString(lang === 'en' ? 'en-IN' : `${lang}-IN`, { day: 'numeric', month: 'short' }) })}</li>)}
              </ul>
            </div>
          )}
          {s.gst && (
            <div className="card stack" data-testid="books-gst">
              <b>{t('khata.gst.title')}</b>
              <div className="books-gst">
                <span>{t('khata.gst.paid')}</span><b>{money(s.gst.paidOnBills, cur)}</b>
                <span>{t('khata.gst.collected')}</span><b>{money(s.gst.collected, cur)}</b>
              </div>
              <small className="muted">{ts(s.gst.label)}</small>
            </div>
          )}

          <div className="card stack">
            <div className="row between">
              <b>{t('khata.bills', { count: bills.length })}</b>
              {s.bills.limit != null && <span className="small muted">{t('khata.bills_used', { used: s.bills.used, limit: s.bills.limit })}</span>}
            </div>
            {bills.length === 0 && <p className="small muted">{t('khata.no_bills')}</p>}
            {bills.map((b) => (
              <div key={b.id} className="list-item bill-item">
                <span className="cat-dot" style={{ background: CATEGORY_COLORS[b.category] ?? '#9aa0b4' }} aria-hidden />
                <div className="grow">
                  <b>{b.vendor}</b>
                  <div className="small muted">
                    <select className="cat-select" value={b.category} aria-label={t('khata.bill.category')}
                      onChange={async (e) => { await api(`/khata/expenses/${b.id}`, { method: 'PATCH', body: { category: e.target.value } }); load(); }}>
                      {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{t(`khata.cat.${c}`)}</option>)}
                    </select>
                    {' · '}
                    {t('khata.bill.printed', { date: `~d:${b.billDate}T12:00:00Z` })}
                    {b.billNumber ? ` · ${b.billNumber}` : ''}
                  </div>
                </div>
                <b>{money(b.total, cur)}</b>
                {/* Every bill belongs to a month of the books; move it if it belongs to another month. */}
                {moving === b.id ? (
                  <input type="month" className="input bill-move" value={b.booksMonth} autoFocus aria-label={t('khata.bill.month')} data-testid="bill-month-edit"
                    onBlur={() => setMoving(null)}
                    onChange={async (e) => { if (!e.target.value) return; await api(`/khata/expenses/${b.id}`, { method: 'PATCH', body: { booksMonth: e.target.value } }); setMoving(null); load(); }} />
                ) : (
                  <button className="link-btn small" onClick={() => setMoving(b.id)} data-testid="bill-move">{t('khata.bill.move')}</button>
                )}
                {b.fileIds.length > 0 && <button className="link-btn small" onClick={async () => setPhoto(await apiBlobUrl(`/files/${b.fileIds[0]}`))}>{t('khata.view_bill')}</button>}
                <button className="why-link" onClick={() => openWhy(b.traceId)}>{t('why.link')}</button>
              </div>
            ))}
          </div>

          <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
            {s.locked.includes('monthlyReport') ? <span className="small muted">{t('khata.locked.report')}</span> : <a className="btn small" href={`/books/report?month=${s.month}`} target="_blank" rel="noopener">{t('khata.report')}</a>}
            {!s.locked.includes('excelExport') && <button className="btn small" onClick={() => apiDownload(`/khata/report.xlsx?month=${s.month}`, `orbit-books-${s.month}.xlsx`, true).catch((e) => setError(e.message))}>{t('khata.excel')}</button>}
          </div>
          <p className="small muted">{t('khata.not_advice')}</p>
        </>
      )}
      {photo && (
        <div className="why-sheet" role="dialog" aria-modal="true" onClick={() => { URL.revokeObjectURL(photo); setPhoto(null); }}>
          <div className="why-card" style={{ textAlign: 'center' }}><img src={photo} alt={t('khata.view_bill')} style={{ maxWidth: '100%', maxHeight: '75vh', borderRadius: 12 }} /></div>
        </div>
      )}
    </section>
  );
}
