import { Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { DEX_FREE_JOBS, DEX_JOBS_PER_MONTH, DEX_PRICE_INR } from '@orbit/shared';
import { DbService, type Tx } from '../db/db.service';
import { AuditService } from '../audit/audit.service';
import { BillingService, billingKeys, billingReady, billingTestMode, rzp } from '../billing/billing.service';
import { validSubscriptionSignature } from '../ledger/razorpay';
import { AppError, badRequest, notFound } from '../common/errors';
import { liveToBusiness } from '../realtime/live';
import type { Tenant } from '../auth/types';

const PAISE = DEX_PRICE_INR * 100;
const OVER = ['cancelled', 'completed', 'expired', 'failed'];
/** Razorpay retries a failed renewal for a few days; Dex keeps working meanwhile. */
const GRACE = `interval '3 days'`;

export interface DexAccess { paid: boolean; freeLeft: number; used: number; cap: number; until: string | null; ending: boolean; canBuy: boolean; price: number }

/** Dex's own monthly price, beside whatever plan the business is on. */
@Injectable()
export class DexBilling implements OnModuleInit {
  constructor(private readonly db: DbService, private readonly audit: AuditService, private readonly billing: BillingService) {}
  onModuleInit() {
    this.billing.dex = { webhook: (b, s, e, p) => this.webhook(b, s, e, p), stopNow: (b) => this.stopNow(b) };
  }

  /** Free jobs belong to the laptop as well as the business, so a new account on the same laptop does not get them again. */
  async access(tx: Tx, machineHash: string | null): Promise<DexAccess> {
    const sub = await tx.one(`SELECT current_end, cancel_at_cycle_end FROM dex_subscriptions WHERE current_end + ${GRACE} > now() AND status <> 'failed' ORDER BY current_end DESC LIMIT 1`);
    const n = (await tx.one(
      `SELECT count(*) FILTER (WHERE NOT j.free AND j.created_at >= date_trunc('month', now() AT TIME ZONE b.timezone) AT TIME ZONE b.timezone)::int AS used, count(*) FILTER (WHERE j.free)::int AS free
       FROM businesses b LEFT JOIN dex_jobs j ON j.business_id = b.id AND j.counted WHERE b.id = app_current_business() GROUP BY b.id`))!;
    const onLaptop = machineHash ? (await this.db.adminTx((a) => a.one<{ n: number }>(`SELECT count(*)::int AS n FROM dex_jobs WHERE machine_hash = $1 AND counted AND free`, [machineHash])))!.n : 0;
    return {
      paid: !!sub, freeLeft: Math.max(0, DEX_FREE_JOBS - Math.max(n.free, onLaptop)), used: n.used, cap: DEX_JOBS_PER_MONTH,
      until: sub?.current_end ?? null, ending: !!sub?.cancel_at_cycle_end, canBuy: billingReady() || billingTestMode(), price: DEX_PRICE_INR,
    };
  }

  async start(t: Tenant) {
    const test = billingTestMode();
    if (!test && !billingReady()) throw badRequest('billing_not_configured', 'Online payment is not set up yet. Please contact the Orbit team.');
    const now = await this.db.withTenant(t.businessId, (tx) => this.access(tx, null));
    if (now.paid && !now.ending) throw badRequest('already_on', 'Dex is already on your account.');
    if (now.paid) throw badRequest('ending', 'Your last month of Dex is still running. You can add it again when it ends.');
    // A checkout opened moments ago is used again: two taps must not become two monthly payments.
    const open = await this.db.withTenant(t.businessId, (tx) => tx.one(`SELECT provider_subscription_id AS id FROM dex_subscriptions WHERE status = 'created' AND amount_paise = $1 AND created_at > now() - interval '1 hour' AND (provider_subscription_id LIKE 'test\\_%') = $2 ORDER BY created_at DESC LIMIT 1`, [PAISE, test]));
    if (open) return test ? { test: true as const, orderId: open.id as string, amount: PAISE, currency: 'INR' } : { test: false as const, subscriptionId: open.id as string, keyId: billingKeys().keyId, amount: PAISE, currency: 'INR' };
    let id = `test_dex_${randomUUID().replace(/-/g, '').slice(0, 20)}`;
    if (!test) {
      const s = await rzp('/subscriptions', { plan_id: await this.providerPlan(), total_count: 120, quantity: 1, customer_notify: 1, notes: { business_id: t.businessId, product: 'dex' } });
      id = s.id;
    }
    await this.db.withTenant(t.businessId, (tx) => tx.q(`INSERT INTO dex_subscriptions (provider_subscription_id, amount_paise, created_by) VALUES ($1, $2, $3)`, [id, PAISE, t.userId]));
    await this.audit.write({ businessId: t.businessId, actorId: t.userId, action: 'dex.subscribe', entity: 'dex_subscription', after: { id, amount: PAISE, test } });
    return test ? { test: true as const, orderId: id, amount: PAISE, currency: 'INR' } : { test: false as const, subscriptionId: id, keyId: billingKeys().keyId, amount: PAISE, currency: 'INR' };
  }

  private async providerPlan(): Promise<string> {
    const key = `dex.razorpay_plan.${billingKeys().keyId}.${PAISE}`;
    return this.db.adminTx(async (tx) => {
      const have = await tx.one(`SELECT value FROM platform_settings WHERE key = $1`, [key]);
      if (have?.value?.id) return have.value.id;
      const made = await rzp('/plans', { period: 'monthly', interval: 1, item: { name: 'Orbit Dex', amount: PAISE, currency: 'INR', description: 'Dex, laptop work by Orbit, monthly' } });
      await tx.q(`INSERT INTO platform_settings (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`, [key, JSON.stringify({ id: made.id })]);
      return made.id;
    });
  }

  private async paid(tx: Tx, sub: { id: string }, pay: { id: string; amount: number }, end: Date | null) {
    const first = await tx.one(`INSERT INTO dex_charges (provider_payment_id, subscription_id, amount_paise) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING RETURNING 1`, [pay.id, sub.id, pay.amount]);
    // The month is counted from what Razorpay says; without that, one month from now for a payment not seen before.
    await tx.q(`UPDATE dex_subscriptions SET status = 'active', current_end = GREATEST(current_end, CASE WHEN $2::timestamptz IS NOT NULL THEN $2 WHEN $3 AND current_end IS NULL THEN now() + interval '1 month' ELSE current_end END) WHERE id = $1`, [sub.id, end, !!first]);
    liveToBusiness(tx, { type: 'dex.changed' });
  }

  async testPay(t: Tenant, raw: unknown) {
    if (!billingTestMode()) throw notFound();
    const b = z.object({ orderId: z.string().regex(/^test_dex_[a-z0-9]{6,40}$/), outcome: z.enum(['paid', 'failed']).default('paid') }).safeParse(raw ?? {});
    if (!b.success) throw badRequest('invalid_input', 'That test order is not valid.');
    return this.db.withTenant(t.businessId, async (tx) => {
      const s = await tx.one(`SELECT * FROM dex_subscriptions WHERE provider_subscription_id = $1 FOR UPDATE`, [b.data.orderId]);
      if (!s) throw notFound();
      if (s.status === 'active') return { ok: true };
      if (s.status !== 'created') throw badRequest('order_closed', 'This test order is already closed.');
      if (b.data.outcome === 'failed') {
        await tx.q(`UPDATE dex_subscriptions SET status = 'failed' WHERE id = $1`, [s.id]);
        return { ok: false };
      }
      await this.paid(tx, s as any, { id: `test_pay_${randomUUID().replace(/-/g, '').slice(0, 16)}`, amount: s.amount_paise }, null);
      return { ok: true };
    });
  }

  async verify(t: Tenant, raw: unknown) {
    const b = z.object({ razorpay_payment_id: z.string().min(1), razorpay_subscription_id: z.string().min(1), razorpay_signature: z.string().min(1) }).safeParse(raw ?? {});
    if (!b.success) throw badRequest('missing_fields', 'Missing payment details.');
    const { razorpay_payment_id: pid, razorpay_subscription_id: sid, razorpay_signature: sig } = b.data;
    if (!validSubscriptionSignature(pid, sid, sig, billingKeys().keySecret)) throw badRequest('bad_signature', 'Payment signature verification failed.');
    const pay = await rzp(`/payments/${encodeURIComponent(pid)}`);
    return this.db.withTenant(t.businessId, async (tx) => {
      const s = await tx.one(`SELECT * FROM dex_subscriptions WHERE provider_subscription_id = $1 FOR UPDATE`, [sid]);
      if (!s) throw notFound('This subscription does not belong to this workspace.');
      if (OVER.includes(s.status)) throw badRequest('subscription_ended', 'This subscription has ended.');
      if (pay.id !== pid || pay.status !== 'captured' || pay.currency !== 'INR' || Number(pay.amount) !== s.amount_paise) return { ok: true, pending: true };
      await this.paid(tx, s as any, { id: pid, amount: Number(pay.amount) }, null);
      return { ok: true, pending: false };
    });
  }

  private webhook(businessId: string, ent: any, event: string, pay: any) {
    return this.db.withTenant(businessId, async (tx) => {
      const s = await tx.one(`SELECT * FROM dex_subscriptions WHERE provider_subscription_id = $1 FOR UPDATE`, [ent.id]);
      if (!s) return { ignored: 'unknown_subscription' };
      if (event === 'subscription.charged') {
        if (!pay?.id || pay.status !== 'captured' || pay.currency !== 'INR' || Number(pay.amount) !== s.amount_paise) return { ignored: 'awaiting_full_charge' };
        await this.paid(tx, s as any, { id: String(pay.id), amount: Number(pay.amount) }, ent.current_end ? new Date(Number(ent.current_end) * 1000) : null);
        return { ok: true };
      }
      const status = String(ent.status ?? s.status);
      // Only a payment makes it active; everything else is noted. An ended one never comes back.
      if (status !== 'active' && !OVER.includes(s.status) && (s.status !== 'active' || [...OVER, 'pending', 'halted'].includes(status))) await tx.q(`UPDATE dex_subscriptions SET status = $2 WHERE id = $1`, [s.id, status]);
      liveToBusiness(tx, { type: 'dex.changed' });
      return { ok: true };
    });
  }

  async cancel(t: Tenant) {
    const s = await this.db.withTenant(t.businessId, (tx) => tx.one(`SELECT * FROM dex_subscriptions WHERE current_end > now() AND NOT cancel_at_cycle_end AND status <> 'failed' ORDER BY created_at DESC LIMIT 1`));
    if (!s) throw notFound('There is nothing to cancel.');
    if (String(s.provider_subscription_id).startsWith('sub_')) await rzp(`/subscriptions/${encodeURIComponent(s.provider_subscription_id)}/cancel`, { cancel_at_cycle_end: 1 });
    await this.db.withTenant(t.businessId, (tx) => tx.q(`UPDATE dex_subscriptions SET cancel_at_cycle_end = true WHERE id = $1`, [s.id]));
    await this.audit.write({ businessId: t.businessId, actorId: t.userId, action: 'dex.cancel', entity: 'dex_subscription', entityId: s.id });
    return { ok: true, until: s.current_end };
  }

  /** The account is being deleted: nobody may be charged for it again. */
  private async stopNow(businessId: string) {
    const subs = await this.db.withTenant(businessId, (tx) => tx.q(`SELECT id, provider_subscription_id AS sid FROM dex_subscriptions WHERE provider_subscription_id LIKE 'sub\\_%' AND status <> ALL($1)`, [OVER]));
    for (const s of subs) {
      const path = `/subscriptions/${encodeURIComponent(s.sid)}`;
      try {
        await rzp(`${path}/cancel`, { cancel_at_cycle_end: 0 });
      } catch {
        const now = await rzp(path).catch(() => null);
        if (!OVER.includes(now?.status)) throw new AppError(502, 'billing_stop_failed', 'We could not stop your payment for Dex just now, so nothing was deleted. Please try again in a few minutes.');
      }
      await this.db.withTenant(businessId, (tx) => tx.q(`UPDATE dex_subscriptions SET status = 'cancelled' WHERE id = $1`, [s.id]));
    }
  }
}
