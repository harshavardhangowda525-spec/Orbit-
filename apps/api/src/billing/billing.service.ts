import { Body, Controller, Get, Headers, HttpCode, Injectable, Module, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { AGENT_KEYS } from '@orbit/shared';
import { DbService } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { CurrentTenant, Public, Roles, TenantGuard } from '../auth/guards';
import type { Tenant } from '../auth/types';
import { AppError, badRequest, notFound } from '../common/errors';
import { postFeed } from '../common/feed';
import { liveToBusiness } from '../realtime/live';
import { logger } from '../logger';
import { syncCrewToPlan } from './crew-plan';
import { recordVersion, snapshot } from '../trust/versions';
import { UsageService } from './usage.service';
import { AiService } from '../ai/ai.service';
import { JobsService } from '../jobs/jobs.service';
import { AdminOpsService } from '../admin/admin-ops.service';
import { MessagingService } from '../admin/messaging.service';

import { validOrderSignature, validSubscriptionSignature } from '../ledger/razorpay';
import type { Tx } from '../db/db.service';

/** Orbit's own Razorpay account (Orbit charging businesses for their plan). */
const billingKeys = () => ({
  keyId: process.env.ORBIT_RAZORPAY_KEY_ID || process.env.RAZORPAY_KEY_ID || '',
  keySecret: process.env.ORBIT_RAZORPAY_KEY_SECRET || process.env.RAZORPAY_KEY_SECRET || '',
  webhookSecret: process.env.ORBIT_RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_WEBHOOK_SECRET || '',
});
const billingReady = () => !!(billingKeys().keyId && billingKeys().keySecret);

async function rzp(path: string, body?: unknown) {
  const k = billingKeys();
  const res = await fetch(`https://api.razorpay.com/v1${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Basic ${Buffer.from(`${k.keyId}:${k.keySecret}`).toString('base64')}`, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const d: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    const status = res.status === 401 ? 401 : res.status >= 500 ? 500 : 400;
    const code = res.status === 401 ? 'billing_auth_failed' : 'billing_failed';
    throw new AppError(status, code, d?.error?.description ?? 'Payments are not available right now. Please try again.');
  }
  return d;
}

const ACTIVE = ['authenticated', 'active', 'pending'];

/**
 * Plans and billing: what the business is on, how much it has used this month,
 * and upgrading through Razorpay Standard Checkout (subscription or order modal +
 * HMAC-SHA256 signature verification) and Razorpay's webhook.
 */
@Injectable()
export class BillingService {
  constructor(private readonly db: DbService, private readonly audit: AuditService, private readonly usageSvc: UsageService, private readonly ai: AiService, private readonly jobs: JobsService, private readonly ops: AdminOpsService, private readonly messaging: MessagingService) {}

  async overview(t: Tenant) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const cur = await tx.one(`SELECT p.code, p.name, p.prices, p.limits, p.features FROM businesses b JOIN plans p ON p.id = b.plan_id WHERE b.id = app_current_business()`);
      const plans = await tx.q(`SELECT code, name, prices, limits, features FROM plans WHERE active ORDER BY sort_order`);
      const usage = await tx.one(
        `SELECT (SELECT count(DISTINCT conversation_id)::int FROM ai_usage WHERE agent_key IN ('aria', 'vox') AND conversation_id IS NOT NULL AND error IS NULL AND created_at >= date_trunc('month', now())) AS "aiConversations",
                (SELECT count(*)::int FROM staff WHERE active AND deleted_at IS NULL) AS staff,
                (SELECT count(*)::int FROM tasks WHERE created_at >= date_trunc('month', now())) AS tasks`,
      );
      // The subscription that is actually running wins over a newer, unfinished upgrade attempt.
      const sub = await tx.one(
        `SELECT plan_code AS "planCode", status, short_url AS url, current_end AS "currentEnd", cancel_at_cycle_end AS "cancelAtCycleEnd" FROM subscriptions
         ORDER BY (status = ANY($1)) DESC, created_at DESC LIMIT 1`,
        [ACTIVE],
      );
      // Owners see meters (conversations today / this month, reset times), never tokens, costs or AI providers.
      const meters = await this.usageSvc.meters(tx);
      const strip = (p: any) => (p ? { ...p, features: { ...p.features, aiTier: undefined } } : p);
      return { plan: strip(cur), plans: plans.map(strip), usage, meters, subscription: sub ?? null, billing: billingReady() };
    });
  }

  /**
   * The monthly price this business pays for a plan: a founding-customer price lock
   * wins; otherwise the plan's price less any coupon applied to the business.
   */
  async priceFor(businessId: string, code: string): Promise<{ inr: number; coupon: string | null }> {
    const r = await this.db.adminTx((tx) =>
      tx.one(
        `SELECT p.prices, b.price_lock, b.applied_coupon, c.kind, c.value, c.eligible_plans, c.active AS c_active, c.valid_from, c.valid_to, c.max_uses, c.used
         FROM plans p, businesses b LEFT JOIN coupons c ON c.code = b.applied_coupon WHERE p.code = $1 AND b.id = $2`,
        [code, businessId],
      ),
    );
    const list = Number(r?.prices?.INR ?? 0);
    const lock = r?.price_lock;
    if (lock?.plan === code && lock.INR != null && (!lock.until || new Date(lock.until) > new Date())) return { inr: Number(lock.INR), coupon: null };
    const now = Date.now();
    const couponOk = r?.applied_coupon && r.c_active && (!r.valid_from || new Date(r.valid_from).getTime() <= now) && (!r.valid_to || new Date(r.valid_to).getTime() > now)
      && (r.max_uses == null || r.used < r.max_uses) && (!r.eligible_plans?.length || r.eligible_plans.includes(code));
    if (!couponOk) return { inr: list, coupon: null };
    const off = r.kind === 'percent' ? (list * Number(r.value)) / 100 : Number(r.value);
    return { inr: Math.max(1, Math.round(list - off)), coupon: r.applied_coupon };
  }

  private async providerPlan(code: string, businessId?: string) {
    const p = await this.db.one(`SELECT id, code, name, prices, provider_refs FROM plans WHERE code = $1 AND active`, [code]);
    if (!p) throw notFound('That plan does not exist.');
    const inr = businessId ? (await this.priceFor(businessId, code)).inr : Number(p.prices?.INR ?? 0);
    if (inr <= 0) throw badRequest('free_plan', 'The Free plan needs no payment.');
    const key = `razorpay:INR:${inr}`;
    if (p.provider_refs?.[key]) return { plan: p, providerPlanId: p.provider_refs[key] as string, inr };
    const made = await rzp('/plans', { period: 'monthly', interval: 1, item: { name: `Orbit ${p.name}`, amount: Math.round(inr * 100), currency: 'INR', description: `Orbit ${p.name} plan, monthly` } });
    await this.db.q(`UPDATE plans SET provider_refs = provider_refs || jsonb_build_object($2::text, $3::text) WHERE id = $1`, [p.id, key, made.id]);
    return { plan: p, providerPlanId: made.id as string, inr };
  }

  /** Standard Web Checkout order (POST /v1/orders): for a plan or a direct paise amount >= 100. */
  async createOrder(t: Tenant, raw: unknown) {
    if (!billingReady()) throw badRequest('billing_not_configured', 'Online payment for plans is not set up yet. Please ask the Orbit team to change your plan.');
    const parsed = z
      .object({
        plan: z.string().trim().min(1).max(40).optional(),
        amount: z.number().optional(),
        currency: z.string().trim().min(3).max(8).optional(),
        receipt: z.string().trim().min(1).max(40).optional(),
      })
      .safeParse(raw ?? {});
    if (!parsed.success) throw badRequest('invalid_input', 'Please check the order details.');
    const { plan: planCode, currency: rawCurrency, receipt: rawReceipt } = parsed.data;
    const currency = (rawCurrency ?? 'INR').toUpperCase();

    if (planCode) {
      const custom = await this.db.one(`SELECT 1 FROM plans WHERE code = $1 AND (features->>'customPricing')::boolean`, [planCode]);
      if (custom) throw badRequest('contact_sales', 'This plan is arranged with the Orbit team. Please contact us.');
      const p = await this.db.one(`SELECT id, code, name, prices FROM plans WHERE code = $1 AND active`, [planCode]);
      if (!p) throw notFound('That plan does not exist.');
      const { inr } = await this.priceFor(t.businessId, planCode);
      if (inr <= 0) throw badRequest('free_plan', 'The Free plan needs no payment.');
      const amount = Math.round(inr * 100);
      if (amount < 100) throw badRequest('amount_too_small', 'Minimum order amount is 100 paise (₹1).');
      const receipt = (rawReceipt ?? `orb_${planCode}_${Date.now()}`).slice(0, 40);
      const ord = await rzp('/orders', { amount, currency, receipt, notes: { business_id: t.businessId, plan_code: p.code } });
      await this.db.withTenant(
        t.businessId,
        (tx) => tx.q(`INSERT INTO subscriptions (plan_code, provider_subscription_id, status, created_by) VALUES ($1, $2, 'created', $3)`, [p.code, ord.id, t.userId]),
        t.userId,
      );
      await this.audit.write({ businessId: t.businessId, actorId: t.userId, action: 'billing.order', entity: 'subscription', after: { plan: p.code, order: ord.id } });
      return {
        order_id: ord.id as string,
        amount: Number(ord.amount ?? amount),
        currency: String(ord.currency ?? currency),
        keyId: billingKeys().keyId,
        plan: p.code as string,
        name: `Orbit ${p.name}`,
      };
    }

    const amount = Math.round(Number(parsed.data.amount ?? 0));
    if (!Number.isFinite(amount) || amount < 100) {
      throw badRequest('amount_too_small', 'Minimum order amount is 100 paise (₹1).');
    }
    const receipt = (rawReceipt ?? `orb_${Date.now()}`).slice(0, 40);
    const ord = await rzp('/orders', { amount, currency, receipt, notes: { business_id: t.businessId } });
    return {
      order_id: ord.id as string,
      amount: Number(ord.amount ?? amount),
      currency: String(ord.currency ?? currency),
      keyId: billingKeys().keyId,
    };
  }

  async upgrade(t: Tenant, raw: unknown) {
    const b = z.object({ plan: z.string().min(1).max(40) }).safeParse(raw);
    if (!b.success) throw badRequest('invalid_input', 'Please choose a plan.');
    if (!billingReady()) throw badRequest('billing_not_configured', 'Online payment for plans is not set up yet. Please ask the Orbit team to change your plan.');
    const custom = await this.db.one(`SELECT 1 FROM plans WHERE code = $1 AND (features->>'customPricing')::boolean`, [b.data.plan]);
    if (custom) throw badRequest('contact_sales', 'This plan is arranged with the Orbit team. Please contact us.');
    try {
      const { plan, providerPlanId, inr } = await this.providerPlan(b.data.plan, t.businessId);
      const s = await rzp('/subscriptions', { plan_id: providerPlanId, total_count: 120, quantity: 1, customer_notify: 1, notes: { business_id: t.businessId, plan_code: plan.code } });
      await this.db.withTenant(t.businessId, (tx) =>
        tx.q(`INSERT INTO subscriptions (plan_code, provider_subscription_id, status, short_url, created_by) VALUES ($1, $2, $3, $4, $5)`, [plan.code, s.id, s.status ?? 'created', s.short_url, t.userId]),
      t.userId);
      await this.audit.write({ businessId: t.businessId, actorId: t.userId, action: 'billing.subscribe', entity: 'subscription', after: { plan: plan.code, subscription: s.id } });
      return {
        url: (s.short_url ?? null) as string | null,
        subscriptionId: s.id as string,
        keyId: billingKeys().keyId,
        plan: plan.code as string,
        name: `Orbit ${plan.name}`,
        amount: Math.round(inr * 100),
        currency: 'INR',
      };
    } catch (e) {
      // Fresh Razorpay accounts often have Standard Checkout (/orders) enabled before Subscriptions (/plans).
      if (e instanceof AppError && e.getStatus() === 400 && (e.getResponse() as any)?.error?.code === 'billing_failed') {
        const ord = await this.createOrder(t, { plan: b.data.plan });
        return {
          url: null,
          orderId: ord.order_id,
          amount: ord.amount,
          currency: ord.currency,
          keyId: ord.keyId,
          plan: ord.plan,
          name: ord.name,
        };
      }
      throw e;
    }
  }

  /** Verify Standard Web Checkout HMAC-SHA256 signature and activate the plan immediately. */
  async verifyPayment(t: Tenant, raw: unknown) {
    const parsed = z
      .object({
        razorpay_payment_id: z.string().trim().min(1),
        razorpay_signature: z.string().trim().min(1),
        razorpay_order_id: z.string().trim().min(1).optional(),
        razorpay_subscription_id: z.string().trim().min(1).optional(),
      })
      .safeParse(raw ?? {});
    if (!parsed.success || (!parsed.data.razorpay_order_id && !parsed.data.razorpay_subscription_id)) {
      throw badRequest('missing_fields', 'Missing Razorpay payment verification fields.');
    }
    const { razorpay_payment_id: paymentId, razorpay_signature: sig, razorpay_order_id: orderId, razorpay_subscription_id: subscriptionId } = parsed.data;
    const secret = billingKeys().keySecret;
    const valid = orderId
      ? validOrderSignature(orderId, paymentId, sig, secret)
      : validSubscriptionSignature(paymentId, subscriptionId, sig, secret);
    if (!valid) {
      throw badRequest('bad_signature', 'Payment signature verification failed.');
    }

    const refId = (orderId ?? subscriptionId)!;
    const activated = await this.db.withTenant(t.businessId, async (tx) => {
      const sub = await tx.one(`SELECT * FROM subscriptions WHERE provider_subscription_id = $1 FOR UPDATE`, [refId]);
      if (!sub) return null;
      const currentEnd = sub.current_end ?? new Date(Date.now() + 30 * 86_400_000);
      await tx.q(`UPDATE subscriptions SET status = 'active', current_end = $2 WHERE id = $1`, [sub.id, currentEnd]);
      const { inr } = await this.priceFor(t.businessId, sub.plan_code);
      await this.activateSubscription(tx, t.businessId, sub, {
        id: paymentId,
        amountInr: inr > 0 ? inr : 0,
        currency: 'INR',
      });
      return sub.plan_code as string;
    }, t.userId);

    await this.audit.write({
      businessId: t.businessId,
      actorId: t.userId,
      action: 'billing.verify',
      entity: 'subscription',
      after: { paymentId, orderId: orderId ?? null, subscriptionId: subscriptionId ?? null, plan: activated },
    });
    return {
      ok: true,
      verified: true,
      paymentId,
      orderId: orderId ?? null,
      subscriptionId: subscriptionId ?? null,
      plan: activated,
    };
  }

  /** Stops at the end of the paid month; the plan drops to Free when Razorpay says it ended. */
  async cancel(t: Tenant) {
    const sub = await this.db.withTenant(t.businessId, (tx) => tx.one(`SELECT * FROM subscriptions WHERE status = ANY($1) ORDER BY created_at DESC LIMIT 1`, [ACTIVE]));
    if (!sub) throw notFound('There is no paid plan to cancel.');
    if (String(sub.provider_subscription_id).startsWith('sub_')) {
      await rzp(`/subscriptions/${encodeURIComponent(sub.provider_subscription_id)}/cancel`, { cancel_at_cycle_end: 1 });
    }
    await this.db.withTenant(t.businessId, (tx) => tx.q(`UPDATE subscriptions SET cancel_at_cycle_end = true WHERE id = $1`, [sub.id]), t.userId);
    await this.audit.write({ businessId: t.businessId, actorId: t.userId, action: 'billing.cancel', entity: 'subscription', entityId: sub.id });
    return { ok: true, until: sub.current_end };
  }

  private async activateSubscription(
    tx: Tx,
    businessId: string,
    sub: { id: string; plan_code: string },
    pay?: { id: string; amountInr: number; currency: string; createdAtSec?: number },
  ) {
    let insertedCharge = false;
    if (pay?.id && pay.amountInr > 0) {
      const c = await tx.one(
        `INSERT INTO subscription_charges (subscription_id, plan_code, provider_payment_id, amount, currency, charged_at) VALUES ($1, $2, $3, $4, $5, to_timestamp($6))
         ON CONFLICT (provider_payment_id) DO NOTHING RETURNING id`,
        [sub.id, sub.plan_code, pay.id, pay.amountInr, pay.currency, pay.createdAtSec ?? Math.floor(Date.now() / 1000)],
      );
      insertedCharge = !!c;
    }
    const before = await tx.one(`SELECT b.plan_id, p.code, p.sort_order FROM businesses b JOIN plans p ON p.id = b.plan_id WHERE b.id = app_current_business()`);
    const changed = await tx.one(`UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = $1) WHERE id = app_current_business() AND plan_id <> (SELECT id FROM plans WHERE code = $1) RETURNING id, plan_id`, [sub.plan_code]);
    if (changed) await syncCrewToPlan(tx, businessId, before?.plan_id ?? null, changed.plan_id);
    await this.ops.paymentRecovered(tx);
    const amount = insertedCharge && pay?.amountInr ? pay.amountInr : null;
    const target = await tx.one(`SELECT sort_order, name FROM plans WHERE code = $1`, [sub.plan_code]);
    if (changed) await this.ops.planEvent(tx, { kind: Number(target?.sort_order) >= Number(before?.sort_order ?? 0) ? 'upgrade' : 'downgrade', from: before?.code, to: sub.plan_code, amount, status: 'active' });
    else if (amount) await this.ops.planEvent(tx, { kind: 'renewal', from: sub.plan_code, to: sub.plan_code, amount, status: 'paid' });
    if (changed && Number(target?.sort_order) > Number(before?.sort_order ?? 0)) {
      const added = await tx.one(
        `SELECT array_to_string(ARRAY(SELECT jsonb_array_elements_text(n.features->'agents') EXCEPT SELECT jsonb_array_elements_text(o.features->'agents')), ', ') AS agents
         FROM plans n, plans o WHERE n.code = $1 AND o.code = $2`,
        [sub.plan_code, before?.code ?? 'free'],
      );
      const fresh = String(added?.agents ?? '').split(', ').filter((a) => a && a !== 'orbit').map((a) => a[0].toUpperCase() + a.slice(1));
      tx.afterCommit(() => this.messaging.sendTemplate(businessId, 'welcome_upgrade', { plan: target?.name ?? sub.plan_code, new: [...fresh, 'a bigger AI allowance'].join(', ') }, { dedupe: `welcome:${sub.id}`, link: '/bridge' }).catch(() => undefined));
      const coupon = await tx.one(`SELECT applied_coupon FROM businesses WHERE id = app_current_business() AND applied_coupon IS NOT NULL`);
      if (coupon) {
        await tx.q(`INSERT INTO coupon_redemptions (coupon_code, business_id, plan_code) VALUES ($1, app_current_business(), $2) ON CONFLICT DO NOTHING`, [coupon.applied_coupon, sub.plan_code]);
        await tx.q(`UPDATE coupons SET used = used + 1 WHERE code = $1`, [coupon.applied_coupon]);
        await tx.q(`UPDATE businesses SET applied_coupon = NULL WHERE id = app_current_business()`);
      }
    }
    const older = await tx.q(`SELECT provider_subscription_id FROM subscriptions WHERE id <> $1 AND status = ANY($2)`, [sub.id, ACTIVE]);
    for (const o of older) {
      if (String(o.provider_subscription_id).startsWith('sub_')) {
        await rzp(`/subscriptions/${encodeURIComponent(o.provider_subscription_id)}/cancel`, { cancel_at_cycle_end: 0 }).catch((e) => logger.warn(`cancel old subscription: ${(e as Error).message}`, 'Billing'));
      }
      await tx.q(`UPDATE subscriptions SET status = 'cancelled' WHERE provider_subscription_id = $1`, [o.provider_subscription_id]);
    }
    if (changed) {
      await postFeed(tx, 'orbit', 'plan_changed', { key: 'feed.orbit.plan_changed', params: { plan: sub.plan_code } });
      tx.afterCommit(() => {
        this.ai.invalidate(businessId);
        this.jobs.enqueue('usage.resume', { businessId }, { jobId: `resume-plan:${businessId}:${Date.now()}` }).catch(() => undefined);
      });
    }
  }

  async webhook(raw: Buffer | undefined, signature: string | undefined, body: any) {
    const secret = billingKeys().webhookSecret;
    const expected = raw && secret ? createHmac('sha256', secret).update(raw).digest() : null;
    const got = Buffer.from(signature ?? '', 'hex');
    if (!expected || got.length !== expected.length || !timingSafeEqual(got, expected)) throw new AppError(401, 'bad_signature', 'Invalid signature.');
    const ent = body?.payload?.subscription?.entity;
    const businessId = ent?.notes?.business_id;
    if (!ent?.id || !businessId || !/^[0-9a-f-]{36}$/.test(businessId)) return { ignored: true };
    return this.db.withTenant(businessId, async (tx) => {
      const sub = await tx.one(`SELECT * FROM subscriptions WHERE provider_subscription_id = $1`, [ent.id]);
      if (!sub) return { ignored: 'unknown_subscription' };
      const status = String(ent.status ?? sub.status);
      const currentEnd = ent.current_end ? new Date(Number(ent.current_end) * 1000) : sub.current_end;
      await tx.q(`UPDATE subscriptions SET status = $2, current_end = $3 WHERE id = $1`, [sub.id, status, currentEnd]);
      const event = String(body.event ?? '');
      const pay = body?.payload?.payment?.entity;
      if (['subscription.activated', 'subscription.charged', 'subscription.resumed'].includes(event) && status === 'active') {
        await this.activateSubscription(
          tx,
          businessId,
          sub,
          event === 'subscription.charged' && pay?.id && Number(pay.amount) > 0
            ? { id: String(pay.id), amountInr: Number(pay.amount) / 100, currency: String(pay.currency ?? 'INR'), createdAtSec: Number(pay.created_at ?? Date.now() / 1000) }
            : undefined,
        );
      }
      const otherActive = await tx.one(`SELECT 1 FROM subscriptions WHERE id <> $1 AND status = 'active'`, [sub.id]);
      // A failed payment (Razorpay retrying, or given up): the plan stays on through the grace period, then moves to Free.
      if (['subscription.pending', 'subscription.halted'].includes(event) && !otherActive) {
        await this.ops.paymentFailed(tx, businessId, sub.plan_code);
        await tx.q(`INSERT INTO notifications (user_id, type, title, link) VALUES (NULL, 'plan_ended', $1, '/bridge?view=plan')`, [JSON.stringify({ key: 'notify.plan_payment_failed' })]);
        liveToBusiness(tx, { type: 'notification.new' });
      }
      // Cancelled by the owner (at the end of the paid month) or finished: Free now.
      if (['subscription.cancelled', 'subscription.completed'].includes(event) && !otherActive) {
        tx.afterCommit(() => this.ops.moveToFree(businessId, 'cancel').catch((e) => logger.error(`move to Free failed: ${e.message}`, e.stack, 'Billing')));
        await tx.q(`INSERT INTO notifications (user_id, type, title, link) VALUES (NULL, 'plan_ended', $1, '/bridge?view=plan')`, [JSON.stringify({ key: 'notify.plan_ended' })]);
        liveToBusiness(tx, { type: 'notification.new' });
      }
      return { ok: true };
    });
  }
}

const Permissions = z.object({
  reviewRequests: z.boolean().optional(),
  renewals: z.boolean().optional(),
  followUps: z.boolean().optional(),
  invoiceReminders: z.boolean().optional(),
}).strict();
const CrewPatch = z.object({
  enabled: z.boolean().optional(),
  displayName: z.string().trim().min(1).max(40).optional(),
  personality: z.enum(['formal', 'friendly', 'energetic']).optional(),
  permissions: Permissions.optional(),
});

@UseGuards(TenantGuard)
@Controller()
export class BillingController {
  constructor(private readonly billing: BillingService, private readonly db: DbService, private readonly audit: AuditService) {}

  @Get('billing')
  overview(@CurrentTenant() t: Tenant) {
    return this.billing.overview(t);
  }

  @Roles('owner')
  @Post('billing/upgrade')
  upgrade(@CurrentTenant() t: Tenant, @Body() body: unknown) {
    return this.billing.upgrade(t, body);
  }

  @Roles('owner')
  @Post('billing/create-order')
  @HttpCode(200)
  createOrder(@CurrentTenant() t: Tenant, @Body() body: unknown) {
    return this.billing.createOrder(t, body);
  }

  @Roles('owner')
  @Post('api/create-order')
  @HttpCode(200)
  createOrderAlias(@CurrentTenant() t: Tenant, @Body() body: unknown) {
    return this.billing.createOrder(t, body);
  }

  @Roles('owner')
  @Post('billing/verify-payment')
  @HttpCode(200)
  verifyPayment(@CurrentTenant() t: Tenant, @Body() body: unknown) {
    return this.billing.verifyPayment(t, body);
  }

  @Roles('owner')
  @Post('api/verify-payment')
  @HttpCode(200)
  verifyPaymentAlias(@CurrentTenant() t: Tenant, @Body() body: unknown) {
    return this.billing.verifyPayment(t, body);
  }

  @Roles('owner')
  @Post('billing/cancel')
  cancel(@CurrentTenant() t: Tenant) {
    return this.billing.cancel(t);
  }

  /** Crew settings: switch an agent on/off, rename it, its tone, and what it may do without asking. */
  @Roles('owner', 'manager')
  @Patch('crew/:agent')
  async crew(@CurrentTenant() t: Tenant, @Param('agent') agent: string, @Body() raw: unknown) {
    if (!(AGENT_KEYS as readonly string[]).includes(agent)) throw notFound();
    const b = CrewPatch.safeParse(raw);
    if (!b.success) throw badRequest('invalid_input', b.error.issues[0]?.message ?? 'Please check the settings.');
    if (agent === 'orbit' && b.data.enabled === false) throw badRequest('orbit_always_on', 'Orbit itself cannot be switched off.');
    if (b.data.enabled === true) {
      const plan = await this.db.one<{ agents: string[] }>(`SELECT p.features->'agents' AS agents FROM businesses b JOIN plans p ON p.id = b.plan_id WHERE b.id = $1`, [t.businessId]);
      if (plan && !(plan.agents ?? []).includes(agent)) throw badRequest('upgrade_needed', 'This Crew member is not on your plan. Upgrade to switch it on.');
    }
    const row = await this.db.withTenant(t.businessId, async (tx) => {
      const before = await snapshot(tx, 'agent', agent);
      const r = await tx.one(
        `UPDATE agents SET enabled = COALESCE($2, enabled), display_name = COALESCE($3, display_name), personality = COALESCE($4, personality),
           auto_approval_rules = CASE WHEN jsonb_typeof(auto_approval_rules) = 'object' THEN auto_approval_rules ELSE '{}' END || COALESCE($5::jsonb, '{}')
         WHERE agent_key = $1 RETURNING agent_key AS agent, display_name AS name, personality, enabled, auto_approval_rules AS permissions`,
        [agent, b.data.enabled ?? null, b.data.displayName ?? null, b.data.personality ?? null, b.data.permissions ? JSON.stringify(b.data.permissions) : null],
      );
      if (r) await recordVersion(tx, { entity: 'agent', id: agent, label: { key: 'change.agent', params: { agent: r.name } }, before, after: await snapshot(tx, 'agent', agent), by: t.userId });
      if (r && b.data.enabled !== undefined) {
        await postFeed(tx, 'orbit', b.data.enabled ? 'agent_on' : 'agent_off', { key: b.data.enabled ? 'feed.orbit.agent_on' : 'feed.orbit.agent_off', params: { agent: r.name } });
      }
      liveToBusiness(tx, { type: 'stats.changed' });
      return r;
    }, t.userId);
    if (!row) throw notFound();
    await this.audit.write({ businessId: t.businessId, actorId: t.userId, action: 'crew.update', entity: 'agent', after: { agent, ...b.data } });
    return row;
  }

  /** Where review requests send customers (e.g. the Google review link). */
  @Roles('owner', 'manager')
  @Patch('crew/settings/review-link')
  async reviewLink(@CurrentTenant() t: Tenant, @Body() raw: unknown) {
    const b = z.object({ url: z.string().trim().url().max(500).or(z.literal('')) }).safeParse(raw);
    if (!b.success || (b.data.url && !/^https:\/\//.test(b.data.url))) throw badRequest('invalid_url', 'Please paste a full https:// link, like your Google review link.');
    await this.db.withTenant(t.businessId, async (tx) => {
      const before = await snapshot(tx, 'profile', t.businessId);
      await tx.q(`UPDATE business_profiles SET review_url = NULLIF($1, '') WHERE business_id = app_current_business()`, [b.data.url]);
      await recordVersion(tx, { entity: 'profile', id: t.businessId, label: { key: 'change.review_link' }, before, after: await snapshot(tx, 'profile', t.businessId), by: t.userId });
    }, t.userId);
    return { ok: true, url: b.data.url || null };
  }

  @Get('crew/settings')
  settings(@CurrentTenant() t: Tenant) {
    return this.db.withTenant(t.businessId, async (tx) => ({
      reviewUrl: (await tx.one(`SELECT review_url FROM business_profiles WHERE business_id = app_current_business()`))?.review_url ?? null,
      crew: await tx.q(`SELECT agent_key AS agent, display_name AS name, personality, enabled, CASE WHEN jsonb_typeof(auto_approval_rules) = 'object' THEN auto_approval_rules ELSE '{}' END AS permissions FROM agents ORDER BY created_at`),
    }));
  }
}

@Controller('webhooks/orbit-billing')
export class BillingWebhookController {
  constructor(private readonly billing: BillingService) {}

  @Public()
  @SkipThrottle()
  @Post()
  @HttpCode(200)
  receive(@Req() req: Request, @Headers('x-razorpay-signature') sig: string | undefined) {
    return this.billing.webhook((req as any).rawBody, sig, req.body);
  }
}

@Module({ controllers: [BillingController, BillingWebhookController], providers: [BillingService] })
export class BillingModule {}
