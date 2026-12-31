/**
 * Trying to get more than was paid for: the wrong plan, a cheaper currency, a month that never
 * ends, someone else's payment, a trial that never goes back. Razorpay is played by the test.
 */
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createHmac } from 'node:crypto';
import { bootApp, onboard } from './helpers';
import { DbService } from '../src/db/db.service';
import { AiService } from '../src/ai/ai.service';
import { AdminOpsService } from '../src/admin/admin-ops.service';
import { BillingService } from '../src/billing/billing.service';
import { GrowthService } from '../src/growth/growth.service';
import { AriaService } from '../src/ai/aria.service';

const ENV = { ORBIT_RAZORPAY_KEY_ID: 'rzp_test_abuse', ORBIT_RAZORPAY_KEY_SECRET: 'abuse-secret', ORBIT_RAZORPAY_WEBHOOK_SECRET: 'abuse-hook' };
const DAY = 86_400_000;

describe('Billing cannot be cheated', () => {
  let app: NestExpressApplication;
  let db: DbService;
  let seq = 0;
  const realFetch = global.fetch;
  const saved = { ...process.env };
  /** What "Razorpay" knows. */
  const payments: Record<string, any> = {};
  const subs: Record<string, any> = {};
  const orders: any[] = [];
  let cancelFails = false;
  const cancelled: string[] = [];

  beforeAll(async () => {
    global.fetch = (async (url: string, init?: any) => {
      const u = String(url);
      if (!u.startsWith('https://api.razorpay.com/')) return realFetch(url as any, init);
      const body = init?.body ? JSON.parse(init.body) : null;
      const ok = (d: object) => new Response(JSON.stringify(d), { status: 200 });
      const no = () => new Response(JSON.stringify({ error: { description: 'no' } }), { status: 400 });
      const m = u.match(/\/v1\/(\w+)(?:\/([^/]+))?(?:\/(\w+))?$/)!;
      if (m[1] === 'plans') return ok({ id: `plan_${++seq}` });
      if (m[1] === 'orders') {
        const o = { id: `order_abuse_${process.pid}_${++seq}`, amount: body.amount, currency: body.currency };
        orders.push(o);
        return ok(o);
      }
      if (m[1] === 'payments' && m[3] === 'capture') return ok((payments[m[2]] = { ...payments[m[2]], status: 'captured' }));
      if (m[1] === 'payments') return payments[m[2]] ? ok(payments[m[2]]) : no();
      if (m[1] === 'subscriptions' && m[3] === 'cancel') {
        if (cancelFails) return no();
        cancelled.push(m[2]);
        return ok({ status: 'cancelled' });
      }
      if (m[1] === 'subscriptions' && m[2]) return subs[m[2]] ? ok(subs[m[2]]) : no();
      return ok({ id: `sub_abuse_${process.pid}_${++seq}`, status: 'created', short_url: 'https://rzp.io/i/x' });
    }) as any;
    delete process.env.ORBIT_BILLING_MODE;
    Object.assign(process.env, ENV);
    app = await bootApp();
    db = app.get(DbService);
  });
  afterAll(async () => {
    global.fetch = realFetch;
    await db.adminTx((tx) => tx.q(`UPDATE plans SET provider_refs = '{}'`)); // the made-up Razorpay plans
    for (const k of [...Object.keys(ENV), 'ORBIT_BILLING_MODE']) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    await app.close();
  });

  type Shop = Awaited<ReturnType<typeof onboard>>;
  const billing = async (s: Shop) => (await s.api.get('/billing').expect(200)).body;
  const code = async (s: Shop) => (await billing(s)).plan.code as string;
  const pay = (amount: number, currency = 'INR', status = 'captured') => {
    const id = `pay_abuse_${process.pid}_${++seq}`;
    payments[id] = { id, amount, currency, status };
    return id;
  };
  const verify = (s: Shop, kind: 'order' | 'subscription', ref: string, id: string) =>
    s.api.post('/billing/verify-payment', {
      razorpay_payment_id: id, [`razorpay_${kind}_id`]: ref,
      razorpay_signature: createHmac('sha256', ENV.ORBIT_RAZORPAY_KEY_SECRET).update(kind === 'order' ? `${ref}|${id}` : `${id}|${ref}`).digest('hex'),
    });
  const hook = (s: Shop, sub: string, event: string, o: { status?: string; end?: number; pay?: string; notes?: object } = {}) => {
    const raw = JSON.stringify({ event, payload: {
      subscription: { entity: { id: sub, status: o.status ?? 'active', current_end: o.end ? Math.floor(o.end / 1000) : undefined, notes: { business_id: s.businessId, ...o.notes } } },
      ...(o.pay ? { payment: { entity: payments[o.pay] } } : {}),
    } });
    return request(app.getHttpServer()).post('/webhooks/orbit-billing').set('content-type', 'application/json')
      .set('x-razorpay-signature', createHmac('sha256', ENV.ORBIT_RAZORPAY_WEBHOOK_SECRET).update(raw).digest('hex')).send(raw);
  };
  /** Buys a monthly plan the normal way. */
  const buy = async (s: Shop, plan: string, end = Date.now() + 30 * DAY) => {
    const o = (await s.api.post('/billing/upgrade', { plan, billingPeriod: 'monthly' }).expect(201)).body;
    await verify(s, 'subscription', o.subscriptionId, pay(o.amount)).expect(200);
    await hook(s, o.subscriptionId, 'subscription.charged', { end, pay: pay(o.amount) }).expect(200);
    return o as { subscriptionId: string; amount: number };
  };
  const sweep = (now?: Date) => (app.get(BillingService) as any).sweep?.(now);
  const alerts = (s: Shop, type: string): Promise<any[]> => db.adminTx((tx) => tx.q(`SELECT title, body FROM admin_notifications WHERE type = $1 AND data->>'businessId' = $2`, [type, s.businessId]));

  it('paying for Pro gives Pro, now and at every renewal, whatever the request or the message says', async () => {
    const s = await onboard(app, 'salon', 'Exactly Pro');
    const o = (await s.api.post('/billing/upgrade', { plan: 'pro', billingPeriod: 'monthly', plan_code: 'business', planCode: 'business' }).expect(201)).body;
    // A Pro payment cannot be presented as Business.
    const p = pay(o.amount);
    await s.api.post('/billing/verify-payment', { razorpay_payment_id: p, razorpay_subscription_id: o.subscriptionId, razorpay_signature: 'ab'.repeat(32), plan: 'business' }).expect(400);
    await verify(s, 'subscription', o.subscriptionId, p).expect(200);
    expect(await code(s)).toBe('pro');
    for (let month = 1; month <= 6; month++) {
      await hook(s, o.subscriptionId, 'subscription.charged', { end: Date.now() + month * 30 * DAY, pay: pay(o.amount), notes: { plan_code: 'business' } }).expect(200);
      expect(await code(s)).toBe('pro');
    }
    // Even if something had put the shop on Business, the next Pro payment puts it right.
    await db.q(`UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = 'business') WHERE id = $1`, [s.businessId]);
    await hook(s, o.subscriptionId, 'subscription.charged', { end: Date.now() + 210 * DAY, pay: pay(o.amount) }).expect(200);
    expect(await code(s)).toBe('pro');
  });

  it('a plan higher than the one paid for is reported to the team, once', async () => {
    const s = await onboard(app, 'salon', 'Lucky Glitch');
    await buy(s, 'pro');
    await sweep();
    expect(await alerts(s, 'plan_mismatch')).toHaveLength(0);
    await db.q(`UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = 'business') WHERE id = $1`, [s.businessId]);
    await sweep();
    await sweep();
    const a = await alerts(s, 'plan_mismatch');
    expect(a).toHaveLength(1);
    expect(a[0].title).toMatch(/Business.*Pro/);
  });

  it('an order in a cheaper currency, or a smaller payment, does not unlock the plan', async () => {
    const s = await onboard(app, 'salon', 'Cheap Currency');
    const o = (await s.api.post('/billing/create-order', { plan: 'business', currency: 'IDR' }).expect(200)).body;
    expect(orders.at(-1).currency).toBe('INR');
    await verify(s, 'order', o.order_id, pay(o.amount, 'IDR')).expect(200);
    await verify(s, 'order', o.order_id, pay(100)).expect(200);
    expect(await code(s)).toBe('free');
    // The right amount, approved by the bank but not collected yet: Orbit collects it, then switches the plan on.
    expect((await verify(s, 'order', o.order_id, pay(o.amount, 'INR', 'authorized')).expect(200)).body).toMatchObject({ plan: 'business', pending: false });
    expect(await code(s)).toBe('business');
  });

  it('an upgrade without a billing period is checked against its price too', async () => {
    const s = await onboard(app, 'salon', 'No Period');
    const o = (await s.api.post('/billing/upgrade', { plan: 'pro' }).expect(201)).body;
    await verify(s, 'subscription', o.subscriptionId, pay(100)).expect(200);
    await hook(s, o.subscriptionId, 'subscription.activated').expect(200);
    await hook(s, o.subscriptionId, 'subscription.charged', { pay: pay(100) }).expect(200);
    expect(await code(s)).toBe('free');
  });

  it('one shop cannot use another shop’s payment', async () => {
    const [a, b] = [await onboard(app, 'salon', 'Payer'), await onboard(app, 'salon', 'Borrower')];
    const o = (await a.api.post('/billing/upgrade', { plan: 'pro', billingPeriod: 'monthly' }).expect(201)).body;
    const p = pay(o.amount);
    await verify(b, 'subscription', o.subscriptionId, p).expect(404);
    await hook(b, o.subscriptionId, 'subscription.charged', { pay: p }).expect(200);
    expect([await code(a), await code(b)]).toEqual(['free', 'free']);
  });

  it('a one-off paid month ends: a grace period, then Free; a cancelled one goes to Free at once', async () => {
    const s = await onboard(app, 'salon', 'One Month Only');
    const o = (await s.api.post('/billing/create-order', { plan: 'plus' }).expect(200)).body;
    await verify(s, 'order', o.order_id, pay(o.amount)).expect(200);
    await sweep(new Date(Date.now() + 20 * DAY));
    expect((await billing(s)).graceUntil).toBeNull();
    const later = new Date(Date.now() + 40 * DAY);
    await sweep(later);
    expect(await billing(s)).toMatchObject({ plan: { code: 'plus' }, graceUntil: expect.any(String) });
    await app.get(AdminOpsService).hourly(later);
    expect(await code(s)).toBe('free');

    const c = await onboard(app, 'salon', 'Cancelled Month');
    const o2 = (await c.api.post('/billing/create-order', { plan: 'plus' }).expect(200)).body;
    await verify(c, 'order', o2.order_id, pay(o2.amount)).expect(200);
    await c.api.post('/billing/cancel').expect(201);
    expect(await code(c)).toBe('plus');
    await sweep(later);
    expect(await code(c)).toBe('free');
  });

  it('if Razorpay’s message that a plan stopped never arrived, Orbit asks and acts on the answer', async () => {
    const late = new Date(Date.now() + 40 * DAY);
    const [gone, renewed, silent] = [await onboard(app, 'salon', 'Gone'), await onboard(app, 'salon', 'Renewed'), await onboard(app, 'salon', 'Silent')];
    const [g, r, q] = [await buy(gone, 'plus'), await buy(renewed, 'plus'), await buy(silent, 'plus')];
    subs[g.subscriptionId] = { id: g.subscriptionId, status: 'cancelled' };
    subs[r.subscriptionId] = { id: r.subscriptionId, status: 'active', current_end: Math.floor((late.getTime() + 20 * DAY) / 1000) };
    await sweep(late);
    expect(await code(gone)).toBe('free');
    expect(await code(renewed)).toBe('plus');
    expect(new Date((await billing(renewed)).subscription.currentEnd).getTime()).toBeGreaterThan(late.getTime());
    // No answer from Razorpay: nobody loses a plan over that.
    expect(await code(silent)).toBe('plus');
    expect(q.subscriptionId).toBeTruthy();
  });

  it('changing plan never leaves two plans charging: a failed stop is retried, and money taken for an ended plan is reported', async () => {
    const s = await onboard(app, 'salon', 'Two Charges');
    const plus = await buy(s, 'plus');
    cancelFails = true;
    await buy(s, 'pro');
    cancelFails = false;
    expect(await code(s)).toBe('pro');
    // The old plan charges once more before it stops: Pro stays, the team is told to give the money back.
    await hook(s, plus.subscriptionId, 'subscription.charged', { end: Date.now() + 60 * DAY, pay: pay(plus.amount) }).expect(200);
    expect(await code(s)).toBe('pro');
    expect(await alerts(s, 'refund_due')).toHaveLength(1);
    await sweep();
    expect(cancelled).toContain(plus.subscriptionId);
    expect(await code(s)).toBe('pro');
  });

  it('buying a plan during a free trial keeps it after the trial; a trial never returns to a plan nobody pays for', async () => {
    const s = await onboard(app, 'salon', 'Trial Then Pay');
    await app.get(GrowthService).reward(s.businessId, 'Friend');
    expect(await code(s)).toBe('plus');
    const o = await buy(s, 'pro');
    await app.get(AdminOpsService).hourly(new Date(Date.now() + 31 * DAY));
    expect(await code(s)).toBe('pro');

    // Pro, a Business trial on top, then Pro is cancelled: the next free month must not end on Pro.
    await db.q(`UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = 'business'), trial_ends_at = now() + interval '7 days', trial_return_plan = 'pro' WHERE id = $1`, [s.businessId]);
    await hook(s, o.subscriptionId, 'subscription.cancelled', { status: 'cancelled' }).expect(200);
    for (let i = 0; i < 40 && (await code(s)) !== 'free'; i++) await new Promise((r) => setTimeout(r, 50));
    await app.get(GrowthService).reward(s.businessId, 'Friend');
    await app.get(AdminOpsService).hourly(new Date(Date.now() + 31 * DAY));
    expect(await code(s)).toBe('free');
  });

  it('after a plan ends, Aria stops answering channels that plan paid for; the chat waits for the team', async () => {
    const s = await onboard(app, 'salon', 'Free Rider');
    const chat = async (channel: string) => {
      const c = await db.withTenant(s.businessId, async (tx) => {
        const conv = await tx.one(`INSERT INTO conversations (channel, status, handled_by, last_message_at) VALUES ($1, 'open', 'aria', now()) RETURNING id`, [channel]);
        await tx.q(`INSERT INTO messages (conversation_id, direction, sender, body) VALUES ($1, 'in', 'customer', 'What are your timings?')`, [conv!.id]);
        return conv!.id as string;
      });
      const fake = app.get(AiService).fake!;
      fake.reset();
      const r = await app.get(AriaService).reply(s.businessId, c);
      return { r, row: await db.withTenant(s.businessId, (tx) => tx.one(`SELECT handled_by, status FROM conversations WHERE id = $1`, [c])) };
    };
    expect((await chat('whatsapp')).row).toMatchObject({ handled_by: 'human', status: 'waiting_staff' });
    expect((await chat('chat_link')).row).toMatchObject({ handled_by: 'aria' });
    await db.q(`UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = 'plus') WHERE id = $1`, [s.businessId]);
    expect((await chat('whatsapp')).row).toMatchObject({ handled_by: 'aria' });
  });

  it('one person writing without end cannot run up the AI bill: after a day’s fair share the team takes over', async () => {
    const s = await onboard(app, 'salon', 'Endless Chat');
    const c = await db.withTenant(s.businessId, async (tx) => {
      const conv = await tx.one(`INSERT INTO conversations (channel, status, handled_by, last_message_at) VALUES ('chat_link', 'open', 'aria', now()) RETURNING id`);
      await tx.q(`INSERT INTO messages (conversation_id, direction, sender, body, created_at) SELECT $1, 'out', 'aria', 'Hello', now() - interval '1 minute' FROM generate_series(1, 60)`, [conv!.id]);
      await tx.q(`INSERT INTO messages (conversation_id, direction, sender, body) VALUES ($1, 'in', 'customer', 'Tell me another story')`, [conv!.id]);
      return conv!.id as string;
    });
    const r = await app.get(AriaService).reply(s.businessId, c);
    expect(r).toMatchObject({ handover: true });
    const used = await db.withTenant(s.businessId, (tx) => tx.one(`SELECT count(*)::int AS n FROM ai_usage WHERE conversation_id = $1`, [c]));
    expect(used!.n).toBe(0);
  });

  it('a link in Orbit’s emails can only lead back to Orbit', async () => {
    const to = async (url: string) => (await request(app.getHttpServer()).get(`/m/00000000-0000-4000-8000-000000000000/click`).query({ to: url }).expect(302)).headers.location as string;
    const home = new URL(await to(''));
    expect(await to(`${home.origin}/bridge?view=plan`)).toBe(`${home.origin}/bridge?view=plan`);
    for (const bad of [`${home.origin}.evil.example/login`, `${home.origin}@evil.example/`, 'https://evil.example']) expect(new URL(await to(bad)).origin).toBe(home.origin);
  });

  it('staff and managers cannot touch billing', async () => {
    const s = await onboard(app, 'salon', 'Staff Try');
    const o = (await s.api.post('/billing/upgrade', { plan: 'pro', billingPeriod: 'monthly' }).expect(201)).body;
    for (const role of ['manager', 'staff']) {
      await db.adminTx((tx) => tx.q(`UPDATE memberships SET role = $2 WHERE business_id = $1`, [s.businessId, role]));
      await s.api.post('/billing/upgrade', { plan: 'pro' }).expect(403);
      await s.api.post('/billing/create-order', { plan: 'pro' }).expect(403);
      await s.api.post('/billing/cancel').expect(403);
      await verify(s, 'subscription', o.subscriptionId, pay(o.amount)).expect(403);
    }
  });
});
