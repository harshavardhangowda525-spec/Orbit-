'use client';

import { useMemo, useRef, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { Odometer, useToast } from '@/components/motion/Kit';
import { Icon, ICON, inrShort, monthName, plural, Ring, Seg, todayLine, useLoad, type OnError } from './lib';

/** The shape GET /admin/insight returns (see apps/api/src/admin/insight.ts). */
interface Cohort { month: string; size: number; paying: (number | null)[]; active: (number | null)[]; revenue: (number | null)[]; revenueInr: number[]; facts: { waDay1: number; upgraded: number; coupon: number; topType: string | null; topTypePct: number } }
interface Driver { key: string; did: { n: number; rate: number | null }; didnt: { n: number; rate: number | null }; share: number; lift: number | null; weak: boolean }
export interface InsightData {
  generatedAt: string;
  months: { current: string; last: string; prev: string };
  truths: { retention: { value: number | null; month: number; delta: number | null; vanity: number }; nrr: { value: number | null; vanity: number }; noWhatsapp: { value: number | null; count: number; vanity: number } };
  cohorts: Cohort[];
  drivers: { outcome: string; outcomeMonth: number; eligible: number; items: Driver[] };
  funnel: { since: string; steps: { key: string; n: number }[]; leak: string | null };
  bridge: { from: string; to: string; start: number; end: number; newBiz: number; upgrades: number; downgrades: number; cancelled: number; nrr: number | null; counts: { new: number; upgraded: number; downgraded: number; cancelled: number } };
  stuck: { count: number; ids: string[] };
}

const DRIVER: Record<string, { label: string; phrase: string }> = {
  aria_week1: { label: 'First Aria booking in week one', phrase: 'get a first Aria booking in week one' },
  whatsapp_day1: { label: 'WhatsApp connected on day one', phrase: 'connect WhatsApp on day one' },
  replies_week1: { label: 'Aria replied 5+ times in week one', phrase: 'have Aria reply 5+ times in week one' },
  second_staff: { label: 'Added a second staff member', phrase: 'add a second staff member' },
  coupon: { label: 'Signed up with a coupon', phrase: 'sign up with a coupon' },
};
const STEP: Record<string, string> = { signed_up: 'Signed up', set_up: 'Set up', whatsapp: 'WhatsApp on', first_booking: 'First Aria booking', paid: 'Paid' };
const LEAK_WHY: Record<string, string> = {
  set_up: 'finishing set-up',
  whatsapp: 'connecting WhatsApp, so Aria can’t book for them',
  first_booking: 'getting a first booking from Aria',
  paid: 'paying after the trial',
};
const METRIC_NOTE = {
  paying: 'Paying: share of that month’s sign-ups on a paid plan in each month after.',
  active: 'Active: used Orbit on at least 3 days that month, paid or not.',
  revenue: 'Revenue: that cohort’s revenue against its first paid month. Over 100% means upgrades beat cancellations.',
} as const;
type Metric = keyof typeof METRIC_NOTE;

const NUDGE = {
  subject: 'Connect WhatsApp so Aria can book for you',
  body: 'Hi {{owner}}, Aria can answer your customers and book them in on WhatsApp as soon as it is connected. It takes about two minutes: open Orbit, go to Powers and tap WhatsApp.',
};

export function Insight({ onError, role, openBusinesses }: { onError: OnError; role: string; openBusinesses: (month?: string) => void }) {
  const [fresh, setFresh] = useState(0);
  const { data, loading } = useLoad<InsightData>(`/admin/insight${fresh ? `?fresh=${fresh}` : ''}`, onError, [fresh]);
  const proof = useRef<HTMLDivElement>(null);
  const [nudging, setNudging] = useState(false);

  return (
    <>
      <header className="la-head la-rv">
        <div>
          <div className="la-kicker">{todayLine()} · All businesses</div>
          <h1>Insight</h1>
        </div>
        <div className="la-head-tools">
          {data && <span className="la-sub">Worked out {new Date(data.generatedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</span>}
          <button className="la-btn small" onClick={() => setFresh(Date.now())} disabled={loading} aria-label="Work it out again"><Icon d={ICON.refresh} size={16} />{loading ? 'Working…' : 'Refresh'}</button>
        </div>
      </header>
      {!data ? <div className="la-glass la-hero"><p className="la-sub">Working out the numbers…</p></div> : (
        <>
          <Hero d={data} role={role} onNudge={() => setNudging(true)} onProof={() => proof.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })} />
          {nudging && <NudgeSheet ids={data.stuck.ids} count={data.stuck.count} onError={onError} onClose={() => setNudging(false)} />}
          <Cohorts d={data} openBusinesses={openBusinesses} />
          <div className="la-grid2 why" ref={proof}>
            <Drivers d={data} />
            <Funnel d={data} />
          </div>
          <Money d={data} />
        </>
      )}
    </>
  );
}

/** The strongest honest driver: enough businesses on both sides, and the biggest positive lift. */
function topDriver(d: InsightData) {
  const ok = d.drivers.items.filter((x) => x.lift != null && x.lift > 0 && x.key !== 'coupon');
  return ok.filter((x) => !x.weak).sort((a, b) => b.lift! - a.lift!)[0] ?? null;
}
function leakOf(d: InsightData) {
  const s = d.funnel.steps, i = s.findIndex((x) => x.key === d.funnel.leak);
  if (i < 1 || !s[0].n) return null;
  return { key: s[i].key, lost: s[i - 1].n - s[i].n, pctOfAll: Math.round(((s[i - 1].n - s[i].n) / s[0].n) * 100) };
}

function Hero({ d, role, onNudge, onProof }: { d: InsightData; role: string; onNudge: () => void; onProof: () => void }) {
  const top = topDriver(d), leak = leakOf(d), t = d.truths;
  const m = d.drivers.outcomeMonth;
  let headline: React.ReactNode;
  if (top) {
    const ratio = top.didnt.rate ? top.did.rate! / top.didnt.rate : null;
    headline = (
      <>Businesses that {DRIVER[top.key]?.phrase ?? top.key} are {ratio && ratio >= 1.2 ? <em>{ratio.toFixed(1)}× as likely</em> : <em>{top.lift} points more likely</em>} to still be paying at month {m}.</>
    );
  } else if (d.drivers.eligible === 0) {
    headline = <>Too early to tell what makes businesses stay. No one has been here {m} months yet.</>;
  } else {
    headline = <>Nothing clearly separates the businesses that stay from those that leave yet.</>;
  }
  const story = [
    leak && leak.lost > 0 ? `${leak.pctOfAll}% of recent sign-ups stop at ${LEAK_WHY[leak.key] ?? STEP[leak.key]}. That's the leak.` : null,
    top ? `${Math.round(top.did.rate!)}% of those who did it are still paying, against ${Math.round(top.didnt.rate!)}% of those who didn't (${top.did.n + top.didnt.n} businesses).` : `Each side needs at least 20 businesses before Orbit calls a difference real (${d.drivers.eligible} are old enough now).`,
  ].filter(Boolean).join(' ');
  const can = role !== 'viewer';

  const truths = [
    {
      label: `Still paying at month ${t.retention.month}`, v: t.retention.value, fmt: (n: number) => `${Math.round(n)}%`,
      delta: t.retention.delta == null ? 'Not enough history to compare' : `${t.retention.delta > 0 ? '+' : ''}${t.retention.delta} pts vs the cohorts before`,
      tone: t.retention.delta == null ? '#6C6C74' : t.retention.delta >= 0 ? '#1E9E5A' : '#D9480F', color: '#0B0B0F',
      vanity: `${t.retention.vanity.toLocaleString('en-IN')} total sign-ups`, why: 'Sign-ups only go up. This one can fall.',
    },
    {
      label: 'Revenue kept & grown', v: t.nrr.value, fmt: (n: number) => `${n.toFixed(1)}%`,
      delta: `from businesses paying in ${monthName(d.bridge.from, false)}`, tone: t.nrr.value != null && t.nrr.value >= 100 ? '#1E9E5A' : '#D9480F', color: '#0B0B0F',
      vanity: `${inrShort(t.nrr.vanity)} monthly revenue`, why: 'Leaves out new money that hides churn.',
    },
    {
      label: 'Never connect WhatsApp', v: t.noWhatsapp.value, fmt: (n: number) => `${Math.round(n)}%`,
      delta: plural(t.noWhatsapp.count, 'business', 'businesses'), tone: '#D9480F', color: (t.noWhatsapp.value ?? 0) >= 25 ? '#D9480F' : '#0B0B0F',
      vanity: `${t.noWhatsapp.vanity.toLocaleString('en-IN')} “set up”`, why: 'Set-up done ≠ Orbit working for them.',
    },
  ];
  return (
    <section className="la-hero la-glass la-rv" aria-label="This month" data-testid="admin-insight">
      <div>
        <div className="la-hero-top"><span>The one thing that matters this month</span><span className="live"><span className="la-live" />Live</span></div>
        <h2>{headline}</h2>
        <p>{story}</p>
        <div className="la-hero-actions">
          {can && d.stuck.count > 0 && <button className="la-btn primary" onClick={onNudge}>Nudge the {d.stuck.count.toLocaleString('en-IN')} stuck</button>}
          <button className="la-btn" onClick={onProof}>See the proof</button>
        </div>
      </div>
      <div className="la-truths">
        {truths.map((x) => (
          <div key={x.label} className="la-truth">
            <div className="la-truth-label">{x.label}</div>
            <div className="la-truth-v" style={{ color: x.color }}>{x.v == null ? '—' : <Odometer value={x.v} format={x.fmt} from0 />}</div>
            <div className="la-truth-d" style={{ color: x.tone }}>{x.v == null ? 'Not enough data yet' : x.delta}</div>
            <div className="la-truth-vanity">Instead of <s>{x.vanity}</s></div>
            <div className="la-truth-why">{x.why}</div>
          </div>
        ))}
      </div>
    </section>
  );
}

function NudgeSheet({ ids, count, onError, onClose }: { ids: string[]; count: number; onError: OnError; onClose: () => void }) {
  const [subject, setSubject] = useState(NUDGE.subject);
  const [body, setBody] = useState(NUDGE.body);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const send = async () => {
    setBusy(true);
    onError(null);
    try {
      const b = await api<{ id: string }>('/admin/messaging/broadcasts', {
        business: false,
        body: { title: `Nudge: connect WhatsApp (${ids.length})`, content: { en: { subject, body } }, segment: { businessIds: ids }, channels: ['inapp', 'email'], category: 'transactional', link: '/bridge?view=powers' },
      });
      const r = await api<{ queued: number }>(`/admin/messaging/broadcasts/${b.id}/send`, { business: false, body: {} });
      toast.show({ title: `Nudge sent to ${plural(r?.queued ?? ids.length, 'business', 'businesses')}`, sub: 'In the app and by email · logged in the audit log', color: '#1E9E5A' });
      onClose();
    } catch (e) {
      onError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="la-sheet" role="dialog" aria-label="Nudge the stuck businesses" style={{ marginTop: 16 }}>
      <div className="la-sheet-head"><b>Nudge {plural(count, 'business', 'businesses')} with no WhatsApp</b><button className="la-x" onClick={onClose} aria-label="Close"><Icon d={ICON.close} size={14} /></button></div>
      <p className="la-sub" style={{ margin: '6px 0 0' }}>Signed up in the last 30 days and never connected WhatsApp.{count > ids.length ? ` The first ${ids.length} get it now.` : ''} Sent in the app and by email.</p>
      <label className="la-field">Subject<input value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={120} /></label>
      <label className="la-field">Message ({'{{owner}}'} becomes their name)<textarea rows={3} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      <div className="la-sheet-foot"><span>Goes out now. It can't be taken back once sent.</span><button className="la-btn primary small" disabled={busy || !subject.trim() || !body.trim()} onClick={send}>{busy ? 'Sending…' : `Send to ${count.toLocaleString('en-IN')}`}</button></div>
    </div>
  );
}

function cellStyle(metric: Metric, v: number, k: number) {
  if (k === 0) return { background: 'rgba(118,118,128,.1)', color: '#6C6C74' };
  if (metric === 'revenue') {
    const a = Math.min(1, (Math.abs(v - 100) / 14) * 0.85 + 0.1);
    return { background: v >= 100 ? `rgba(30,158,90,${a.toFixed(2)})` : `rgba(242,107,29,${a.toFixed(2)})`, color: a > 0.55 ? '#fff' : '#0B0B0F' };
  }
  const a = Math.min(1, Math.max(0.08, (v - 10) / 70));
  return { background: `rgba(10,100,255,${a.toFixed(2)})`, color: a > 0.5 ? '#fff' : '#0B0B0F' };
}

function Cohorts({ d, openBusinesses }: { d: InsightData; openBusinesses: (month?: string) => void }) {
  const [metric, setMetric] = useState<Metric>('paying');
  const rows = d.cohorts;
  const cols = Math.min(10, Math.max(1, ...rows.map((r) => r[metric].length)));
  const defaultPick = useMemo(() => {
    for (let i = rows.length - 1; i >= 0; i--) if (rows[i].paying.length > Math.min(3, d.drivers.outcomeMonth) && rows[i].size > 0) return i;
    return rows.length - 1;
  }, [rows, d.drivers.outcomeMonth]);
  const [pick, setPick] = useState(defaultPick);
  const sel = rows[pick] ?? rows[rows.length - 1];

  if (!rows.length) {
    return (
      <section className="la-card la-white la-rv" style={{ marginTop: 16 }} aria-label="Cohorts">
        <h2>Cohorts</h2>
        <div className="la-empty"><b>No finished months yet</b>A cohort appears once its first month is over, so this month’s sign-ups show from {monthName(d.months.current)} onwards.</div>
      </section>
    );
  }
  return (
    <div className="la-grid2 cohort">
      <section className="la-card la-white la-rv" aria-label="Cohorts">
        <div className="la-card-head">
          <div><h2>Cohorts</h2><div className="la-sub">Each row is the businesses that signed up that month. Read across to see who stayed.</div></div>
          <Seg className="solid" label="Measure" value={metric} onChange={setMetric} options={[['paying', 'Paying'], ['active', 'Active'], ['revenue', 'Revenue']]} />
        </div>
        <div className="la-cohort-scroll">
          <div className="la-cohort-grid" style={{ ['--cols' as any]: cols }}>
            <div className="la-cohort-heads"><span>Signed up</span><span style={{ textAlign: 'right', paddingRight: 6 }}>Size</span>{Array.from({ length: cols }, (_, k) => <span key={k}>{k === 0 ? 'Start' : `M${k}`}</span>)}</div>
            {rows.map((r, n) => (
              <button key={r.month} className="la-cohort-row" aria-pressed={n === pick} onClick={() => setPick(n)}>
                <span className="lbl">{monthName(r.month)}{r.facts.coupon >= 40 && <span className="la-tag">Coupon-heavy</span>}</span>
                <span className="size">{r.size}</span>
                {Array.from({ length: cols }, (_, k) => {
                  const v = r[metric][k];
                  if (v == null) return <span key={k} />;
                  return <span key={`${metric}${k}`} className="la-cell" style={{ ...cellStyle(metric, v, k), animationDelay: `${n * 40 + k * 30}ms` }}>{Math.round(v)}%</span>;
                })}
              </button>
            ))}
          </div>
        </div>
        <div className="la-legend">
          <span>{METRIC_NOTE[metric]}</span>
          <span>{metric === 'revenue' ? <>Shrank<i className="money" />Grew</> : <>Lower<i />Higher</>}</span>
        </div>
      </section>
      {sel && <Story key={sel.month} c={sel} all={rows} m={d.drivers.outcomeMonth} openBusinesses={openBusinesses} />}
    </div>
  );
}

function Story({ c, all, m, openBusinesses }: { c: Cohort; all: Cohort[]; m: number; openBusinesses: (month?: string) => void }) {
  const lastK = c.paying.length - 1;
  const now = c.paying[lastK] ?? 0;
  const atM = (r: Cohort) => r.paying[m];
  const peers = all.filter((r) => r !== c && atM(r) != null && r.size > 0);
  const avg = peers.length ? peers.reduce((s, r) => s + atM(r)! * r.size, 0) / peers.reduce((s, r) => s + r.size, 0) : null;
  const mine = atM(c);
  const diff = mine != null && avg != null ? Math.round(mine - avg) : null;
  const title = c.size === 0 ? 'No sign-ups' : lastK < Math.min(2, m) ? 'Too young to judge' : diff == null ? 'Early days' : diff >= 5 ? 'One of the strong ones' : diff <= -5 ? 'Leaving faster than most' : 'About average';
  const bits = [
    c.facts.topType ? `The biggest group was ${c.facts.topType} businesses, ${Math.round(c.facts.topTypePct)}% of them.` : null,
    `${Math.round(c.facts.waDay1)}% connected WhatsApp on day one.`,
    c.facts.coupon ? `${Math.round(c.facts.coupon)}% came in on a coupon.` : null,
    diff != null ? (diff === 0 ? `At month ${m}, right on the average of the other cohorts.` : `At month ${m}, ${Math.abs(diff)} points ${diff > 0 ? 'above' : 'below'} the other cohorts.`) : lastK < m ? `Read this row again in ${monthName(addMonthsKey(c.month, m + 1), false)}.` : null,
  ].filter(Boolean).join(' ');
  return (
    <section className="la-story la-glass la-rv la-swap" aria-label="Selected cohort">
      <div className="k">Signed up {monthName(c.month)} · {plural(c.size, 'business', 'businesses')}</div>
      <h3>{title}</h3>
      <div className="la-story-ring">
        <Ring value={now}><span style={{ fontSize: 22 }}>{Math.round(now)}%</span></Ring>
        <p>still paying {lastK === 0 ? 'in their first month' : `after ${plural(lastK, 'month')}`}</p>
      </div>
      <p>{bits}</p>
      <div className="la-facts">
        <div><span>WhatsApp on day one</span><b>{Math.round(c.facts.waDay1)}%</b></div>
        <div><span>Upgraded since</span><b style={{ color: c.facts.upgraded ? '#1E9E5A' : undefined }}>{Math.round(c.facts.upgraded)}%</b></div>
        <div><span>Came on a coupon</span><b style={{ color: c.facts.coupon >= 30 ? '#D9480F' : undefined }}>{Math.round(c.facts.coupon)}%</b></div>
        <div><span>Revenue this month</span><b>{inrShort(c.revenueInr[c.revenueInr.length - 1] ?? 0)}</b></div>
      </div>
      <div className="grow" />
      <button className="la-btn primary block" onClick={() => openBusinesses(c.month)} disabled={!c.size}>Open these {c.size.toLocaleString('en-IN')} businesses</button>
      <div className="la-cta-note">See each one’s health and why</div>
    </section>
  );
}
const addMonthsKey = (m: string, k: number) => {
  const [y, mm] = m.split('-').map(Number);
  const t = y * 12 + (mm - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

function Drivers({ d }: { d: InsightData }) {
  const items = [...d.drivers.items].sort((a, b) => Number(a.weak) - Number(b.weak) || (b.lift ?? -999) - (a.lift ?? -999));
  return (
    <section className="la-card la-white la-rv" aria-label="Why they stay">
      <div className="la-card-head">
        <div><h2>Why they stay</h2><div className="la-sub">Still paying at month {d.drivers.outcomeMonth}: businesses that did this vs those that didn't · {plural(d.drivers.eligible, 'business', 'businesses')} old enough</div></div>
        <span className="la-key"><span><i />Did</span><span><i className="off" />Didn't</span></span>
      </div>
      <div style={{ marginTop: 10 }}>
        {items.map((x, i) => {
          const lift = x.lift;
          const chip = x.weak || lift == null ? { bg: '#E4E5EB', ink: '#6C6C74', t: 'Too few' } : lift >= 0 ? { bg: '#DDF5E8', ink: '#1E9E5A', t: `+${lift} pts` } : { bg: '#FFE8DA', ink: '#D9480F', t: `${lift} pts` };
          return (
            <div key={x.key} className="la-driver">
              <div>
                <div className="la-driver-top"><b>{DRIVER[x.key]?.label ?? x.key}</b><span>{x.did.n === 0 ? 'no one did this yet' : x.didnt.n === 0 ? 'everyone did this' : x.weak ? `only ${Math.min(x.did.n, x.didnt.n)} on one side` : `${Math.round(x.share)}% did this`}</span></div>
                <div className="la-bars">
                  <div><div className="la-track"><i className="la-bar" style={{ width: `${x.did.rate ?? 0}%`, background: x.weak ? '#9DB9F0' : '#0A64FF', animationDelay: `${i * 80}ms` }} /></div><em>{x.did.rate == null ? '—' : `${Math.round(x.did.rate)}%`}</em></div>
                  <div><div className="la-track"><i className="la-bar" style={{ width: `${x.didnt.rate ?? 0}%`, background: '#D1D1D6', animationDelay: `${i * 80}ms` }} /></div><em>{x.didnt.rate == null ? '—' : `${Math.round(x.didnt.rate)}%`}</em></div>
                </div>
              </div>
              <span className="la-lift" style={{ background: chip.bg, color: chip.ink }}>{chip.t}</span>
            </div>
          );
        })}
      </div>
      <div className="la-callout"><span className="bang">!</span><span>These are links, not proof. Busy businesses may simply book sooner. “Too few” means under 20 businesses on one side, so the gap could be chance.</span></div>
    </section>
  );
}

function Funnel({ d }: { d: InsightData }) {
  const s = d.funnel.steps, top = Math.max(1, s[0]?.n ?? 1);
  const leakI = s.findIndex((x) => x.key === d.funnel.leak);
  const after = leakI >= 0 && leakI < s.length - 1 && s[leakI].n ? Math.round((s[leakI + 1].n / s[leakI].n) * 100) : null;
  return (
    <section className="la-card la-white la-rv" aria-label="Where new businesses stop">
      <h2>Where new businesses stop</h2>
      <div className="la-sub">Sign-ups since {monthName(d.funnel.since.slice(0, 7))} that are at least a week old, step by step</div>
      {!s[0]?.n ? <div className="la-empty"><b>No sign-ups in this window</b>Businesses show here a week after they sign up.</div> : (
        <>
          <div className="la-funnel">
            {s.map((x, i) => {
              const isLeak = i === leakI;
              return (
                <div key={x.key}>
                  {isLeak && <span className="la-leak">The leak · −{(s[i - 1].n - x.n).toLocaleString('en-IN')}</span>}
                  <div className="n">{x.n.toLocaleString('en-IN')}</div>
                  <div className="la-col" style={{ height: `${Math.max(2, (x.n / top) * 78)}%`, background: isLeak ? '#F26B1D' : i === 0 ? '#0B0B0F' : '#0A64FF', opacity: isLeak || i === 0 ? 1 : 0.55 + (0.45 * x.n) / top, animationDelay: `${i * 90}ms` }} />
                </div>
              );
            })}
          </div>
          <div className="la-funnel-labels">
            {s.map((x, i) => {
              const prev = s[i - 1]?.n;
              const drop = i && prev ? Math.round(((prev - x.n) / prev) * 100) : null;
              return <div key={x.key}><b>{STEP[x.key] ?? x.key}</b><span style={{ color: i === leakI ? '#D9480F' : '#6C6C74' }}>{drop == null ? 'everyone' : `−${drop}%`}</span></div>;
            })}
          </div>
          {leakI > 0 && <div className="la-callout" style={{ display: 'block' }}>Most drop-off is one step: {STEP[s[leakI].key]?.toLowerCase()}.{after != null ? ` Of those who get past it, ${after}% go on to the next step.` : ''}</div>}
        </>
      )}
    </section>
  );
}

function Money({ d }: { d: InsightData }) {
  const b = d.bridge;
  const rows = [
    { label: 'New businesses', v: b.newBiz, n: b.counts.new, sign: 1, color: '#1E9E5A' },
    { label: 'Upgrades', v: b.upgrades, n: b.counts.upgraded, sign: 1, color: '#0A64FF' },
    { label: 'Downgrades', v: b.downgrades, n: b.counts.downgraded, sign: -1, color: '#F26B1D' },
    { label: 'Cancelled', v: b.cancelled, n: b.counts.cancelled, sign: -1, color: '#F26B1D' },
  ];
  const max = Math.max(1, ...rows.map((r) => r.v));
  const net = b.end - b.start;
  return (
    <section className="la-money la-glass la-rv" aria-label="Where the money moved">
      <div>
        <div className="la-sub" style={{ fontWeight: 600 }}>Where the money moved · {monthName(b.from, false)} → {monthName(b.to, false)}</div>
        <div className="big">{b.nrr == null ? '—' : <Odometer value={b.nrr} format={(n) => `${n.toFixed(1)}%`} from0 />}</div>
        <div style={{ fontSize: 15, fontWeight: 600 }}>{b.nrr == null ? 'No paying businesses last month to compare' : 'kept and grown from existing businesses'}</div>
        <p style={{ margin: '8px 0 0', fontSize: 13, color: '#3C3C43' }}>
          Monthly revenue went from {inrShort(b.start)} to {inrShort(b.end)} ({net >= 0 ? '+' : ''}{inrShort(net)}). {inrShort(b.newBiz)} of that is new sign-ups{b.upgrades ? `, ${inrShort(b.upgrades)} is existing businesses upgrading` : ''}. {b.upgrades >= b.newBiz && b.upgrades > 0 ? 'Upgrades leading is the healthy sign.' : b.cancelled > b.upgrades ? 'Cancellations outran upgrades; new sign-ups are covering for them.' : ''}
        </p>
      </div>
      <div className="la-bridge">
        {rows.map((r, i) => (
          <div key={r.label}>
            <span style={{ fontWeight: 500 }}>{r.label} <span className="la-sub">· {r.n}</span></span>
            <div className="neg">{r.sign < 0 && <i className="la-barr" style={{ width: `${(r.v / max) * 100}%`, animationDelay: `${i * 90}ms` }} />}</div>
            <div className="pos">{r.sign > 0 && <i className="la-bar" style={{ width: `${(r.v / max) * 100}%`, background: r.color, animationDelay: `${i * 90}ms` }} />}</div>
            <b style={{ color: r.v ? (r.sign > 0 ? '#1E9E5A' : '#D9480F') : '#8A8A93' }}>{r.v ? `${r.sign > 0 ? '+' : '−'}${inrShort(r.v)}` : '₹0'}</b>
          </div>
        ))}
      </div>
    </section>
  );
}
