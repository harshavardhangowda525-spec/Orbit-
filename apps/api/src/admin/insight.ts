/**
 * Insight for the admin panel: cohort retention, what separates businesses that
 * stay from those that leave, where new businesses stop, and where the money moved.
 *
 * Deliberately not vanity numbers: every rate has a denominator that can shrink,
 * months that have not finished are left out, and small groups are flagged.
 * `buildInsight` is pure (facts in, numbers out) so it can be tested without a database.
 */

/** One business, as the queries in InsightService load it. Times are ISO strings or Dates. */
export interface BizFact {
  id: string;
  createdAt: Date;
  launchedAt: Date | null;
  type: string;
  waConnectedAt: Date | null;
  firstAriaBookingAt: Date | null;
  repliesWeek1: number;     // replies the Crew sent customers in the first 7 days
  staff: number;
  coupon: boolean;
}
/** One subscription charge: gross amount and whether it pays for a year. */
export interface Charge { businessId: string; chargedAt: Date; amount: number; yearly: boolean }
/** Days with activity (messages or bookings) per business per month, keyed 'YYYY-MM'. */
export interface Activity { businessId: string; month: string; days: number }

export type Metric = 'paying' | 'active' | 'revenue';
export interface CohortRow {
  month: string;            // 'YYYY-MM'
  size: number;
  paying: (number | null)[]; // % of the cohort paying in month k (k = 0 is the signup month)
  active: (number | null)[]; // % with 3+ active days in month k
  revenue: (number | null)[]; // revenue in month k as % of the cohort's first paid month
  revenueInr: number[];       // monthly revenue in month k (₹, yearly plans spread over 12 months)
  facts: { waDay1: number; upgraded: number; coupon: number; topType: string | null; topTypePct: number };
}
export interface Driver { key: string; did: { n: number; rate: number | null }; didnt: { n: number; rate: number | null }; share: number; lift: number | null; weak: boolean }
export interface Insight {
  generatedAt: string;
  months: { current: string; last: string; prev: string };
  truths: {
    retention: { value: number | null; month: number; delta: number | null; vanity: number };
    nrr: { value: number | null; vanity: number };
    noWhatsapp: { value: number | null; count: number; vanity: number };
  };
  cohorts: CohortRow[];
  drivers: { outcome: string; outcomeMonth: number; eligible: number; items: Driver[] };
  funnel: { since: string; steps: { key: string; n: number }[]; leak: string | null };
  bridge: { from: string; to: string; start: number; end: number; newBiz: number; upgrades: number; downgrades: number; cancelled: number; nrr: number | null; counts: { new: number; upgraded: number; downgraded: number; cancelled: number } };
  stuck: { count: number; ids: string[] };
}

const DAY = 86_400_000;
/** 'YYYY-MM' in India time, which is how owners and the team think about months. */
export const monthKey = (d: Date) => new Date(d.getTime() + 330 * 60_000).toISOString().slice(0, 7);
export const addMonths = (m: string, k: number) => {
  const [y, mo] = m.split('-').map(Number);
  const t = y * 12 + (mo - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};
const monthsBetween = (a: string, b: string) => {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (yb - ya) * 12 + (mb - ma);
};
const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);
const MIN_GROUP = 20;

/** Revenue per business per month, with yearly charges spread across the 12 months they pay for. */
export function revenueByMonth(charges: Charge[]) {
  const rev = new Map<string, Map<string, number>>();
  for (const c of charges) {
    const span = c.yearly ? 12 : 1;
    const start = monthKey(new Date(c.chargedAt));
    let m = rev.get(c.businessId);
    if (!m) rev.set(c.businessId, (m = new Map()));
    for (let k = 0; k < span; k++) {
      const key = addMonths(start, k);
      m.set(key, (m.get(key) ?? 0) + c.amount / span);
    }
  }
  return rev;
}

export function buildInsight(facts: BizFact[], charges: Charge[], activity: Activity[], now = new Date(), cohortCount = 12): Insight {
  const current = monthKey(now);
  const last = addMonths(current, -1);
  const prev = addMonths(current, -2);
  const rev = revenueByMonth(charges);
  const act = new Map<string, number>();
  for (const a of activity) act.set(`${a.businessId}|${a.month}`, a.days);
  const paidIn = (id: string, m: string) => (rev.get(id)?.get(m) ?? 0) > 0;
  const firstPaid = new Map<string, string>();
  for (const [id, m] of rev) firstPaid.set(id, [...m.keys()].sort()[0]);

  // ---- cohorts: signup month, then each finished month after it
  const byMonth = new Map<string, BizFact[]>();
  for (const f of facts) {
    const m = monthKey(new Date(f.createdAt));
    if (monthsBetween(m, current) > cohortCount - 1) continue;
    if (!byMonth.has(m)) byMonth.set(m, []);
    byMonth.get(m)!.push(f);
  }
  const cohorts: CohortRow[] = [];
  for (let i = cohortCount - 1; i >= 0; i--) {
    const m = addMonths(current, -i);
    const group = byMonth.get(m) ?? [];
    if (!group.length) continue;
    const done = monthsBetween(m, current); // finished months since signup, counting the signup month
    const paying: (number | null)[] = [], active: (number | null)[] = [], revenue: (number | null)[] = [], revenueInr: number[] = [];
    let base: number | null = null;
    for (let k = 0; k < done; k++) {
      const mk = addMonths(m, k);
      paying.push(pct(group.filter((b) => paidIn(b.id, mk)).length, group.length));
      active.push(pct(group.filter((b) => (act.get(`${b.id}|${mk}`) ?? 0) >= 3).length, group.length));
      const r = group.reduce((s, b) => s + (rev.get(b.id)?.get(mk) ?? 0), 0);
      revenueInr.push(Math.round(r));
      if (base == null && r > 0) base = r;
      revenue.push(base ? Math.round((r / base) * 1000) / 10 : null);
    }
    const types = new Map<string, number>();
    for (const b of group) types.set(b.type, (types.get(b.type) ?? 0) + 1);
    const top = [...types.entries()].sort((a, b) => b[1] - a[1])[0];
    cohorts.push({
      month: m, size: group.length, paying, active, revenue, revenueInr,
      facts: {
        waDay1: pct(group.filter((b) => b.waConnectedAt && +new Date(b.waConnectedAt) - +new Date(b.createdAt) <= DAY).length, group.length) ?? 0,
        upgraded: pct(group.filter((b) => { const ms = rev.get(b.id); if (!ms) return false; const v = [...ms.entries()].sort(); return v.some(([, x], j) => j > 0 && x > v[j - 1][1] + 1); }).length, group.length) ?? 0,
        coupon: pct(group.filter((b) => b.coupon).length, group.length) ?? 0,
        topType: top?.[0] ?? null, topTypePct: top ? pct(top[1], group.length) ?? 0 : 0,
      },
    });
  }

  // ---- what separates businesses that stay: paying at month 3 (month 1 while there is too little history)
  const eligibleAt = (k: number) => facts.filter((b) => monthsBetween(monthKey(new Date(b.createdAt)), current) > k);
  let outcomeMonth = 3;
  let eligible = eligibleAt(3);
  if (eligible.length < MIN_GROUP * 2) { outcomeMonth = 1; eligible = eligibleAt(1); }
  const stayed = (b: BizFact) => paidIn(b.id, addMonths(monthKey(new Date(b.createdAt)), outcomeMonth));
  const within = (at: Date | null, from: Date, days: number) => !!at && +new Date(at) - +new Date(from) <= days * DAY;
  const DRIVERS: [string, (b: BizFact) => boolean][] = [
    ['aria_week1', (b) => within(b.firstAriaBookingAt, b.createdAt, 7)],
    ['whatsapp_day1', (b) => within(b.waConnectedAt, b.createdAt, 1)],
    ['replies_week1', (b) => b.repliesWeek1 >= 5],
    ['second_staff', (b) => b.staff >= 2],
    ['coupon', (b) => b.coupon],
  ];
  const items: Driver[] = DRIVERS.map(([key, test]) => {
    const did = eligible.filter(test), didnt = eligible.filter((b) => !test(b));
    const r1 = pct(did.filter(stayed).length, did.length), r0 = pct(didnt.filter(stayed).length, didnt.length);
    return {
      key, did: { n: did.length, rate: r1 }, didnt: { n: didnt.length, rate: r0 }, share: pct(did.length, eligible.length) ?? 0,
      lift: r1 != null && r0 != null ? Math.round((r1 - r0) * 10) / 10 : null, weak: did.length < MIN_GROUP || didnt.length < MIN_GROUP,
    };
  });

  // ---- where new businesses stop: sign-ups in the last 6 months that are at least a week old
  const sinceDate = new Date(now.getTime() - 182 * DAY);
  const recent = facts.filter((b) => +new Date(b.createdAt) >= +sinceDate && +new Date(b.createdAt) <= now.getTime() - 7 * DAY);
  const steps = [
    { key: 'signed_up', n: recent.length },
    { key: 'set_up', n: recent.filter((b) => b.launchedAt).length },
    { key: 'whatsapp', n: recent.filter((b) => b.waConnectedAt).length },
    { key: 'first_booking', n: recent.filter((b) => b.firstAriaBookingAt).length },
    { key: 'paid', n: recent.filter((b) => firstPaid.has(b.id)).length },
  ];
  let leak: string | null = null, worst = 0;
  for (let i = 1; i < steps.length; i++) {
    const drop = steps[i - 1].n - steps[i].n;
    if (drop > worst) { worst = drop; leak = steps[i].key; }
  }

  // ---- where the money moved, last finished month against the one before
  let start = 0, end = 0, newBiz = 0, upgrades = 0, downgrades = 0, cancelled = 0;
  const counts = { new: 0, upgraded: 0, downgraded: 0, cancelled: 0 };
  for (const [, m] of rev) {
    const p = m.get(prev) ?? 0, c = m.get(last) ?? 0;
    start += p; end += c;
    if (p <= 0 && c > 0) { newBiz += c; counts.new++; }
    else if (p > 0 && c <= 0) { cancelled += p; counts.cancelled++; }
    else if (c > p + 1) { upgrades += c - p; counts.upgraded++; }
    else if (c < p - 1) { downgrades += p - c; counts.downgraded++; }
  }
  const nrr = start > 0 ? Math.round(((start + upgrades - downgrades - cancelled) / start) * 1000) / 10 : null;

  // ---- the three honest numbers
  const withM3 = cohorts.filter((c) => c.paying.length > outcomeMonth && c.size > 0);
  const wavg = (rows: CohortRow[]) => {
    const n = rows.reduce((s, r) => s + r.size, 0);
    return n ? Math.round((rows.reduce((s, r) => s + (r.paying[outcomeMonth] ?? 0) * r.size, 0) / n) * 10) / 10 : null;
  };
  const latest = withM3.slice(-2), before = withM3.slice(-5, -2);
  const retention = wavg(latest);
  const earlier = wavg(before);
  const noWa = recent.filter((b) => !b.waConnectedAt).length;
  const stuckList = facts.filter((b) => !b.waConnectedAt && +new Date(b.createdAt) >= now.getTime() - 30 * DAY).map((b) => b.id);

  return {
    generatedAt: now.toISOString(),
    months: { current, last, prev },
    truths: {
      retention: { value: retention, month: outcomeMonth, delta: retention != null && earlier != null ? Math.round((retention - earlier) * 10) / 10 : null, vanity: facts.length },
      nrr: { value: nrr, vanity: Math.round([...rev.values()].reduce((s, m) => s + (m.get(current) ?? 0), 0)) },
      noWhatsapp: { value: pct(noWa, recent.length), count: noWa, vanity: recent.filter((b) => b.launchedAt).length },
    },
    cohorts,
    drivers: { outcome: `paying in month ${outcomeMonth}`, outcomeMonth, eligible: eligible.length, items },
    funnel: { since: sinceDate.toISOString(), steps, leak },
    bridge: { from: prev, to: last, start: Math.round(start), end: Math.round(end), newBiz: Math.round(newBiz), upgrades: Math.round(upgrades), downgrades: Math.round(downgrades), cancelled: Math.round(cancelled), nrr, counts },
    stuck: { count: stuckList.length, ids: stuckList.slice(0, 500) },
  };
}

/** Health 0–100 for one business from the last 14 days, with the reasons behind it. */
export interface HealthIn { whatsapp: boolean; bookings14: number; conversations14: number; lastActiveAt: Date | null; paying: boolean; trial: boolean; failedPayment: boolean }
export function health(h: HealthIn, now = new Date()) {
  const reasons: { key: string; good: boolean }[] = [];
  let s = 0;
  if (h.whatsapp) s += 25;
  reasons.push({ key: h.whatsapp ? 'wa_on' : 'wa_off', good: h.whatsapp });
  s += Math.min(25, h.bookings14 * 2.5);
  reasons.push({ key: h.bookings14 > 0 ? 'bookings' : 'no_bookings', good: h.bookings14 > 0 });
  s += Math.min(15, h.conversations14 / 2);
  const idle = h.lastActiveAt ? (now.getTime() - +new Date(h.lastActiveAt)) / DAY : Infinity;
  s += idle <= 3 ? 20 : idle <= 7 ? 12 : idle <= 14 ? 6 : 0;
  reasons.push({ key: idle <= 7 ? 'active' : 'idle', good: idle <= 7 });
  if (h.failedPayment) reasons.push({ key: 'payment_failed', good: false });
  else s += h.paying ? 15 : h.trial ? 8 : 0;
  return { score: Math.round(Math.min(100, s)), idleDays: Number.isFinite(idle) ? Math.floor(idle) : null, reasons };
}
