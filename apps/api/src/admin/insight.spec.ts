import { addMonths, buildInsight, health, monthKey, revenueByMonth, type BizFact, type Charge } from './insight';

const NOW = new Date('2026-12-15T06:00:00Z');
const at = (s: string) => new Date(s);
const biz = (id: string, created: string, o: Partial<BizFact> = {}): BizFact => ({
  id, createdAt: at(created), launchedAt: at(created), type: 'salon', waConnectedAt: null, firstAriaBookingAt: null, repliesWeek1: 0, staff: 1, coupon: false, ...o,
});
const monthly = (id: string, from: string, months: number, amount = 999): Charge[] =>
  Array.from({ length: months }, (_, k) => ({ businessId: id, chargedAt: at(`${addMonths(from, k)}-05T06:00:00Z`), amount, yearly: false }));

describe('admin insight', () => {
  it('month keys follow India time and month arithmetic wraps years', () => {
    expect(monthKey(at('2026-11-30T20:00:00Z'))).toBe('2026-12'); // 1:30 am on 1 Dec in India
    expect(addMonths('2026-11', 3)).toBe('2027-02');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
  });

  it('spreads a yearly charge over the twelve months it pays for', () => {
    const r = revenueByMonth([{ businessId: 'a', chargedAt: at('2026-03-10T06:00:00Z'), amount: 12000, yearly: true }]);
    expect(r.get('a')!.get('2026-03')).toBe(1000);
    expect(r.get('a')!.get('2027-02')).toBe(1000);
    expect(r.get('a')!.has('2027-03')).toBe(false);
  });

  it('builds cohorts from finished months only, with paying, active and revenue views', () => {
    // August: 4 businesses. a pays Aug–Nov, b pays Aug–Sep then leaves, c pays Sep–Nov at a higher price, d never pays.
    const facts = [biz('a', '2026-08-03T06:00:00Z'), biz('b', '2026-08-04T06:00:00Z'), biz('c', '2026-08-05T06:00:00Z'), biz('d', '2026-08-06T06:00:00Z'), biz('z', '2026-12-02T06:00:00Z')];
    const charges = [...monthly('a', '2026-08', 4), ...monthly('b', '2026-08', 2), ...monthly('c', '2026-09', 3, 2499)];
    const activity = [{ businessId: 'a', month: '2026-08', days: 5 }, { businessId: 'b', month: '2026-08', days: 2 }, { businessId: 'a', month: '2026-11', days: 3 }];
    const r = buildInsight(facts, charges, activity, NOW);
    const aug = r.cohorts.find((c) => c.month === '2026-08')!;
    expect(aug.size).toBe(4);
    expect(aug.paying).toEqual([50, 75, 50, 50]); // Aug, Sep, Oct, Nov; December is not finished
    expect(aug.active).toEqual([25, 0, 0, 25]);
    expect(aug.revenueInr).toEqual([1998, 4497, 3498, 3498]);
    expect(aug.revenue[0]).toBe(100);
    expect(aug.revenue[1]).toBe(225.1);
    // December's sign-up has no finished month yet.
    expect(r.cohorts.find((c) => c.month === '2026-12')!.paying).toEqual([]);
  });

  it('splits the money between new, upgrades, downgrades and cancellations, and works out net revenue kept', () => {
    const facts = ['a', 'b', 'c', 'd', 'e'].map((id) => biz(id, '2026-06-01T06:00:00Z'));
    const charges = [
      ...monthly('a', '2026-10', 1, 1000), ...monthly('a', '2026-11', 1, 1000), // same
      ...monthly('b', '2026-10', 1, 1000), ...monthly('b', '2026-11', 1, 2500), // upgrade +1500
      ...monthly('c', '2026-10', 1, 2500), ...monthly('c', '2026-11', 1, 1000), // downgrade −1500
      ...monthly('d', '2026-10', 1, 1000), // cancelled −1000
      ...monthly('e', '2026-11', 1, 999), // new +999
    ];
    const r = buildInsight(facts, charges, [], NOW);
    expect(r.bridge).toMatchObject({ from: '2026-10', to: '2026-11', start: 5500, end: 5499, newBiz: 999, upgrades: 1500, downgrades: 1500, cancelled: 1000 });
    expect(r.bridge.counts).toEqual({ new: 1, upgraded: 1, downgraded: 1, cancelled: 1 });
    expect(r.bridge.nrr).toBe(81.8); // (5500 + 1500 − 1500 − 1000) / 5500
    expect(r.truths.nrr.value).toBe(81.8);
  });

  it('compares businesses that did each step with those that did not, and flags small groups', () => {
    const facts: BizFact[] = [];
    const charges: Charge[] = [];
    for (let i = 0; i < 60; i++) {
      const created = `2026-0${4 + (i % 4)}-10T06:00:00Z`; // April to July: month 3 has finished for all
      const booked = i < 30;
      facts.push(biz(`b${i}`, created, { firstAriaBookingAt: booked ? at(created.replace('10T', '12T')) : null }));
      const m = monthKey(at(created));
      if (booked ? i % 10 < 8 : i % 10 < 3) charges.push(...monthly(`b${i}`, m, 4));
    }
    const r = buildInsight(facts, charges, [], NOW);
    expect(r.drivers.outcomeMonth).toBe(3);
    const aria = r.drivers.items.find((d) => d.key === 'aria_week1')!;
    expect(aria.did).toEqual({ n: 30, rate: 80 });
    expect(aria.didnt).toEqual({ n: 30, rate: 30 });
    expect(aria.lift).toBe(50);
    expect(aria.weak).toBe(false);
    expect(r.drivers.items.find((d) => d.key === 'coupon')!.weak).toBe(true); // nobody used a coupon
  });

  it('finds where new businesses stop and lists the ones stuck before WhatsApp', () => {
    const facts = [
      biz('a', '2026-11-20T06:00:00Z', { waConnectedAt: at('2026-11-20T08:00:00Z'), firstAriaBookingAt: at('2026-11-22T06:00:00Z') }),
      biz('b', '2026-11-21T06:00:00Z'), biz('c', '2026-11-22T06:00:00Z'), biz('d', '2026-11-23T06:00:00Z', { launchedAt: null }),
    ];
    const r = buildInsight(facts, monthly('a', '2026-11', 1), [], NOW);
    expect(r.funnel.steps.map((s) => s.n)).toEqual([4, 3, 1, 1, 1]);
    expect(r.funnel.leak).toBe('whatsapp');
    expect(r.truths.noWhatsapp).toMatchObject({ value: 75, count: 3, vanity: 3 });
    expect(r.stuck.ids.sort()).toEqual(['b', 'c', 'd']);
  });

  it('scores health from the last fortnight and says why', () => {
    const good = health({ whatsapp: true, bookings14: 20, conversations14: 40, lastActiveAt: at('2026-12-14T06:00:00Z'), paying: true, trial: false, failedPayment: false }, NOW);
    expect(good.score).toBe(100);
    const bad = health({ whatsapp: false, bookings14: 0, conversations14: 0, lastActiveAt: at('2026-11-30T06:00:00Z'), paying: true, trial: false, failedPayment: false }, NOW);
    expect(bad.score).toBe(15);
    expect(bad.idleDays).toBe(15);
    expect(bad.reasons.filter((x) => !x.good).map((x) => x.key)).toEqual(['wa_off', 'no_bookings', 'idle']);
  });
});
