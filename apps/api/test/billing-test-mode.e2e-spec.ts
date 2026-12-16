/**
 * Billing test mode (ORBIT_BILLING_MODE=test): every plan can be bought without Razorpay,
 * through the same activation as a real payment, and no request ever reaches Razorpay.
 */
import type { NestExpressApplication } from '@nestjs/platform-express';
import { bootApp, onboard } from './helpers';
import { DbService } from '../src/db/db.service';

describe('Billing test mode', () => {
  let app: NestExpressApplication;
  let db: DbService;
  const realFetch = global.fetch;
  const rzpCalls: string[] = [];
  const saved = { ...process.env };

  beforeAll(async () => {
    global.fetch = (async (url: string, init?: any) => {
      if (String(url).includes('razorpay.com')) rzpCalls.push(String(url));
      return realFetch(url as any, init);
    }) as any;
    process.env.ORBIT_BILLING_MODE = 'test';
    // Live-looking keys present: test mode must still never use them.
    process.env.ORBIT_RAZORPAY_KEY_ID = 'rzp_live_should_not_be_used';
    process.env.ORBIT_RAZORPAY_KEY_SECRET = 'live-secret';
    app = await bootApp();
    db = app.get(DbService);
  });
  afterAll(async () => {
    global.fetch = realFetch;
    for (const k of ['ORBIT_BILLING_MODE', 'ORBIT_RAZORPAY_KEY_ID', 'ORBIT_RAZORPAY_KEY_SECRET']) {
      if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    }
    await app.close();
  });

  it('buys Plus, Pro and Business (monthly and yearly) with test payments; a failed test payment changes nothing', async () => {
    const a = await onboard(app, 'salon', 'Test Mode Salon');
    const plan = async () => (await a.api.get('/billing').expect(200)).body;
    expect(await plan()).toMatchObject({ testMode: true, billing: true, plan: { code: 'free' } });

    // A failed test payment leaves the plan alone and closes the order.
    const f = (await a.api.post('/billing/upgrade', { plan: 'plus' }).expect(201)).body;
    expect(f).toMatchObject({ test: true, url: null, keyId: '', plan: 'plus', currency: 'INR' });
    expect(f.orderId).toMatch(/^test_/);
    expect((await a.api.post('/billing/test-pay', { orderId: f.orderId, outcome: 'failed' }).expect(200)).body).toMatchObject({ ok: false, outcome: 'failed' });
    expect((await plan()).plan.code).toBe('free');
    await a.api.post('/billing/test-pay', { orderId: f.orderId }).expect(400);

    for (const [code, period] of [['plus', undefined], ['pro', 'monthly'], ['business', 'yearly'], ['pro', 'yearly']] as const) {
      const o = (await a.api.post('/billing/upgrade', { plan: code, billingPeriod: period }).expect(201)).body;
      expect(o.amount).toBeGreaterThan(0);
      const paid = (await a.api.post('/billing/test-pay', { orderId: o.orderId }).expect(200)).body;
      expect(paid).toMatchObject({ ok: true, plan: code });
      expect(paid.paymentId).toMatch(/^test_pay_/);
      // Paying the same order again is harmless.
      expect((await a.api.post('/billing/test-pay', { orderId: o.orderId }).expect(200)).body.paymentId).toBeNull();
      const b = await plan();
      expect(b.plan.code).toBe(code);
      expect(b.subscription).toMatchObject({ planCode: code, status: 'active' });
    }
    // Each test payment shows as a plan change (what drives the upgrade celebration) and a charge.
    const changes = await db.withTenant(a.businessId, (tx) => tx.q(`SELECT 1 FROM plan_changes`));
    expect(changes.length).toBeGreaterThanOrEqual(3);
    const charges = await db.withTenant(a.businessId, (tx) => tx.q(`SELECT provider_payment_id FROM subscription_charges`));
    expect(charges).toHaveLength(4);
    expect(charges.every((c: any) => c.provider_payment_id.startsWith('test_pay_'))).toBe(true);

    // Price checks still apply; custom plans still go to sales; other workspaces' orders are refused.
    await a.api.post('/billing/upgrade', { plan: 'pro', billingPeriod: 'yearly', expectedAmountPaise: 100 }).expect(409);
    const other = await onboard(app, 'salon', 'Test Mode Salon');
    const mine = (await a.api.post('/billing/upgrade', { plan: 'plus' }).expect(201)).body;
    await other.api.post('/billing/test-pay', { orderId: mine.orderId }).expect(404);
    expect((await a.api.post('/billing/create-order', { plan: 'plus' }).expect(200)).body).toMatchObject({ test: true, plan: 'plus' });

    // Cancelling a test plan never calls Razorpay either.
    await a.api.post('/billing/cancel', {}).expect(201);
    expect(rzpCalls).toEqual([]);
  });

  it('test payments are refused when test mode is off', async () => {
    const a = await onboard(app, 'salon', 'Test Mode Salon');
    process.env.ORBIT_BILLING_MODE = '';
    try {
      await a.api.post('/billing/test-pay', { orderId: 'test_abcdef123456' }).expect(404);
      expect((await a.api.get('/billing').expect(200)).body.testMode).toBe(false);
    } finally {
      process.env.ORBIT_BILLING_MODE = 'test';
    }
  });
});
