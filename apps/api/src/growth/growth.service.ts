import { Body, Controller, Get, Global, HttpCode, Injectable, Module, OnModuleInit, Param, Patch, Post, UseGuards } from '@nestjs/common';
import QRCode from 'qrcode';
import { z } from 'zod';
import { localParts, renderSentence, slugify, type WeeklyHours } from '@orbit/shared';
import { DbService, type Tx } from '../db/db.service';
import { JobsService } from '../jobs/jobs.service';
import { BookingsService } from '../bookings/bookings.service';
import { CurrentTenant, Public, Roles, TenantGuard } from '../auth/guards';
import type { Tenant } from '../auth/types';
import { ZodPipe } from '../common/zod.pipe';
import { AppError, badRequest, notFound } from '../common/errors';
import { postFeed } from '../common/feed';
import { liveToBusiness } from '../realtime/live';
import { syncCrewToPlan } from '../billing/crew-plan';
import { config, runtime } from '../config';
import { logger } from '../logger';
import { open } from '../powers/crypto';
import * as rzp from '../ledger/razorpay';
import { UPI_ID, upiLink } from '../team/team.service';

/** Days of Plus each side gets when an invited business takes its first real booking or payment. */
export const REFERRAL_DAYS = 30;

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Growth: the counter QR kit (one scan to book, pay by UPI, review, chat) and
 * "Invite a friend" (both businesses get a month of Plus once the invited one
 * takes its first real booking or payment).
 */
@Injectable()
export class GrowthService implements OnModuleInit {
  constructor(private readonly db: DbService, private readonly jobs: JobsService, private readonly bookings: BookingsService) {}

  onModuleInit() {
    this.jobs.register('referrals.check', () => this.checkReferrals());
  }

  // ------------------------------------------------------------ counter QR kit

  /** What a customer sees after scanning: open now?, next free time, and the four buttons. */
  async scanPage(slug: string, now = new Date()) {
    const b = await this.db.one<{ id: string }>(`SELECT id FROM businesses WHERE slug = $1 AND status IN ('live', 'onboarding')`, [slug]);
    if (!b) throw notFound('This business is not on Orbit.');
    return this.db.withTenant(b.id, async (tx) => {
      const p = await tx.one(
        `SELECT b.name, b.slug, b.type, b.timezone, b.currency, p.hours, p.holidays, p.phone, p.whatsapp, p.review_url, p.upi_id, p.photos, p.address, p.city
         FROM businesses b JOIN business_profiles p ON p.business_id = b.id WHERE b.id = app_current_business()`,
      );
      const local = localParts(now, p.timezone);
      const today = (p.hours as WeeklyHours)?.[local.weekday];
      const closedToday = (p.holidays ?? []).some((h: any) => (typeof h === 'string' ? h : h.date) === local.date);
      const range = !closedToday && today?.open ? today.ranges.find((r) => r.from <= local.hhmm && local.hhmm < r.to) : null;
      const svc = await tx.one(`SELECT id FROM services WHERE active AND deleted_at IS NULL AND duration_min > 0 ORDER BY sort_order LIMIT 1`);
      let nextFree: string | null = null;
      if (svc) {
        const slots = await this.bookings.slots(tx, { serviceId: svc.id, fromDate: local.date, days: 2, now, limit: 1 }).catch(() => []);
        nextFree = slots[0]?.start?.toISOString() ?? null;
      }
      const reviews = await tx.one(`SELECT count(*)::int AS n, round(avg(rating)::numeric, 1)::float AS avg FROM reviews WHERE rating IS NOT NULL`);
      const wa = (p.whatsapp ?? p.phone ?? '').replace(/[^\d]/g, '');
      // Plans without Orbit branding (Plus and up) show only the shop on this page.
      const plan = await tx.one(`SELECT pl.features FROM businesses b JOIN plans pl ON pl.id = b.plan_id WHERE b.id = app_current_business()`);
      const rzpKeys = await this.shopRazorpay(tx);
      return {
        name: p.name, slug: p.slug, type: p.type, timezone: p.timezone, currency: p.currency, address: (p.address && p.city && p.address.includes(p.city) ? p.address : [p.address, p.city].filter(Boolean).join(', ')) || null,
        photo: Array.isArray(p.photos) && p.photos[0] ? p.photos[0] : null,
        open: { now: !!range, until: range?.to ?? null, todayHours: closedToday || !today?.open ? null : today.ranges },
        nextFree,
        bookUrl: `${config.publicBaseUrl}/${p.slug}`,
        chatUrl: wa ? `https://wa.me/${wa}` : `${config.publicBaseUrl}/${p.slug}?chat=1`,
        reviewUrl: p.review_url || null,
        pay: { ready: !!(rzpKeys || p.upi_id), razorpay: !!rzpKeys, upi: !!p.upi_id },
        rating: reviews?.n ? { average: reviews.avg, count: reviews.n } : null,
        orbitBranding: plan?.features?.orbitBranding !== false && plan?.features?.whiteLabel !== true,
      };
    });
  }

  private async shopRazorpay(tx: Tx): Promise<rzp.RazorpayKeys | null> {
    const c = await tx.one(`SELECT encrypted_tokens FROM power_connections WHERE power_type = 'razorpay' AND status = 'connected' ORDER BY created_at DESC LIMIT 1`);
    return (c && open<rzp.RazorpayKeys>(c.encrypted_tokens)) || null;
  }

  /** "Pay" on the scan page: a UPI link for the amount the customer typed (paid straight to the shop). */
  async scanPay(slug: string, amount: number) {
    const b = await this.db.one<{ id: string }>(`SELECT id FROM businesses WHERE slug = $1`, [slug]);
    if (!b) throw notFound();
    return this.db.withTenant(b.id, async (tx) => {
      const p = await tx.one(`SELECT p.upi_id, COALESCE(p.upi_name, b.name) AS name FROM business_profiles p JOIN businesses b ON b.id = p.business_id WHERE b.id = app_current_business()`);
      if (!p?.upi_id) throw badRequest('no_upi', 'This shop has not added a UPI ID yet. Please pay at the counter.');
      const link = upiLink({ upiId: p.upi_id, name: p.name, amount });
      return { link, qrSvg: await QRCode.toString(link, { type: 'svg', margin: 1, width: 240 }) };
    });
  }

  /** Counter QR Standard Checkout: create a Razorpay order (>= 100 paise) using the shop's Razorpay keys. */
  async scanCreateOrder(slug: string, amount: number) {
    const amountPaise = Math.round(amount * 100);
    if (!Number.isFinite(amountPaise) || amountPaise < 100) {
      throw badRequest('amount_too_small', 'Minimum payment amount is ₹1 (100 paise).');
    }
    const b = await this.db.one<{ id: string }>(`SELECT id FROM businesses WHERE slug = $1`, [slug]);
    if (!b) throw notFound();
    return this.db.withTenant(b.id, async (tx) => {
      const keys = await this.shopRazorpay(tx);
      if (!keys) throw badRequest('no_razorpay', 'Online payment is not connected for this shop yet.');
      const p = await tx.one(`SELECT name, currency FROM businesses WHERE id = app_current_business()`);
      try {
        const ord = await rzp.createOrder(keys, {
          amountPaise,
          currency: p.currency ?? 'INR',
          receipt: `qr_${Date.now()}`,
          notes: { business_id: b.id, source: 'counter_qr' },
        });
        return { order_id: ord.order_id, amount: ord.amount, currency: ord.currency, keyId: keys.keyId, name: p.name as string };
      } catch (e) {
        if (e instanceof rzp.RazorpayError) {
          throw new AppError(e.status === 401 ? 401 : e.status >= 500 ? 500 : 400, e.status === 401 ? 'razorpay_auth_failed' : 'razorpay_failed', e.message);
        }
        throw e;
      }
    });
  }

  /** Counter QR Standard Checkout: verify HMAC-SHA256(order_id + "|" + payment_id) and record the paid entry. */
  async scanVerifyPayment(slug: string, raw: unknown) {
    const parsed = z
      .object({
        razorpay_order_id: z.string().trim().min(1),
        razorpay_payment_id: z.string().trim().min(1),
        razorpay_signature: z.string().trim().min(1),
      })
      .safeParse(raw ?? {});
    if (!parsed.success) throw badRequest('missing_fields', 'Missing Razorpay payment verification fields.');
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: sig } = parsed.data;
    const b = await this.db.one<{ id: string }>(`SELECT id FROM businesses WHERE slug = $1`, [slug]);
    if (!b) throw notFound();
    return this.db.withTenant(b.id, async (tx) => {
      const keys = await this.shopRazorpay(tx);
      if (!keys) throw badRequest('no_razorpay', 'Online payment is not connected for this shop.');
      if (!rzp.validOrderSignature(orderId, paymentId, sig, keys.keySecret)) {
        throw badRequest('bad_signature', 'Payment signature verification failed.');
      }
      const existing = await tx.one(`SELECT id, amount::float AS amount FROM payments WHERE provider = 'razorpay' AND provider_ref = $1`, [paymentId]);
      if (existing) return { ok: true, verified: true, recorded: false, amount: existing.amount };

      const fetched = await rzp.getPayment(keys, paymentId).catch((e) => {
        if (e instanceof rzp.RazorpayError) {
          throw new AppError(e.status === 401 ? 401 : 500, 'razorpay_failed', e.message);
        }
        throw e;
      });
      if (fetched.orderId && fetched.orderId !== orderId) {
        throw badRequest('order_mismatch', 'Payment does not match this order.');
      }
      if (!(fetched.amount > 0)) {
        throw badRequest('invalid_payment', 'Could not verify paid amount with Razorpay.');
      }
      const biz = await tx.one(`SELECT currency FROM businesses WHERE id = app_current_business()`);
      const pay = await tx.one(
        `INSERT INTO payments (provider, provider_ref, amount, method, status, paid_at) VALUES ('razorpay', $1, $2, $3, 'paid', now())
         ON CONFLICT (business_id, provider, provider_ref) WHERE provider_ref IS NOT NULL DO NOTHING RETURNING id`,
        [paymentId, fetched.amount, fetched.method ?? 'upi'],
      );
      if (pay) {
        await postFeed(
          tx,
          'orbit',
          'payment_received',
          { key: 'feed.orbit.qr_payment', params: { amount: `~m:${biz.currency}:${fetched.amount}` } },
          { entityType: 'payment', entityId: pay.id, valueAmount: fetched.amount },
        );
        liveToBusiness(tx, { type: 'stats.changed' });
      }
      return { ok: true, verified: true, recorded: !!pay, amount: fetched.amount };
    });
  }

  /** The owner's printable kit: the scan link and its QR (stand, sticker, bill footer use the same code). */
  async qrKit(t: Tenant) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const p = await tx.one(
        `SELECT b.name, b.slug, p.upi_id, p.upi_name, p.review_url, p.whatsapp, p.phone FROM businesses b JOIN business_profiles p ON p.business_id = b.id WHERE b.id = app_current_business()`,
      );
      const url = `${config.publicBaseUrl}/s/${p.slug}`;
      return {
        name: p.name, slug: p.slug, url,
        qrSvg: await QRCode.toString(url, { type: 'svg', margin: 1, width: 480, errorCorrectionLevel: 'M' }),
        upiId: p.upi_id, upiName: p.upi_name,
        checks: { upi: !!p.upi_id, review: !!p.review_url, whatsapp: !!(p.whatsapp || p.phone) },
      };
    }, t.userId);
  }

  async saveUpi(t: Tenant, b: { upiId: string | null; upiName?: string | null }) {
    if (b.upiId && !UPI_ID.test(b.upiId)) throw badRequest('upi_id', 'That does not look like a UPI ID. It looks like name@bank, for example glowstudio@okaxis.');
    return this.db.withTenant(t.businessId, async (tx) => {
      await tx.q(`UPDATE business_profiles SET upi_id = $1, upi_name = $2 WHERE business_id = app_current_business()`, [b.upiId?.trim() || null, b.upiName?.trim() || null]);
      return { ok: true, upiId: b.upiId ?? null };
    }, t.userId);
  }

  // ------------------------------------------------------------ Invite a friend

  /** The business's own invite code, made on first use from its name (e.g. GLOW7K). */
  private async codeFor(tx: Tx, businessId: string): Promise<string> {
    const cur = await tx.one(`SELECT referral_code, name FROM businesses WHERE id = $1`, [businessId]);
    if (cur.referral_code) return cur.referral_code;
    const base = slugify(cur.name).replace(/-/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'ORBIT';
    for (let i = 0; i < 8; i++) {
      const tail = Array.from({ length: 2 + Math.floor(i / 3) }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
      const code = `${base}${tail}`;
      const ok = await tx.one(`UPDATE businesses SET referral_code = $2 WHERE id = $1 AND referral_code IS NULL AND NOT EXISTS (SELECT 1 FROM businesses WHERE referral_code = $2) RETURNING referral_code`, [businessId, code]);
      if (ok) return ok.referral_code;
    }
    throw new Error('could not make a referral code');
  }

  async referral(t: Tenant) {
    return this.db.adminTx(async (tx) => {
      const code = await this.codeFor(tx, t.businessId);
      const biz = await tx.one(`SELECT b.name, b.type, COALESCE(u.language, b.default_language, 'en') AS lang FROM businesses b, users u WHERE b.id = $1 AND u.id = $2`, [t.businessId, t.userId]);
      const rows = await tx.q(
        `SELECT r.status, r.created_at AS "createdAt", r.rewarded_at AS "rewardedAt", b.name, b.status AS "bizStatus", b.onboarding_step AS step
         FROM business_referrals r JOIN businesses b ON b.id = r.referred_id WHERE r.referrer_id = $1 ORDER BY r.created_at DESC LIMIT 50`,
        [t.businessId],
      );
      const clicks = await tx.one(`SELECT COALESCE(sum(clicks), 0)::int AS n FROM referral_clicks WHERE code = $1`, [code]);
      const link = `${runtime.webBaseUrl}/r/${code}`;
      const lang = ['hi', 'kn'].includes(biz.lang) ? biz.lang : 'en';
      const message = renderSentence(lang, { key: 'growth.refer.message', params: { business: biz.name, type: `@type.${biz.type}`, link, days: REFERRAL_DAYS } });
      return {
        code, link, message, whatsapp: `https://wa.me/?text=${encodeURIComponent(message)}`, days: REFERRAL_DAYS,
        stats: { opened: clicks.n, signedUp: rows.length, rewarded: rows.filter((r) => r.status === 'rewarded').length },
        invites: rows.map((r) => ({ name: r.name, status: r.status, createdAt: r.createdAt, rewardedAt: r.rewardedAt, live: r.bizStatus === 'live' })),
      };
    });
  }

  /** Landing on an invite link: count the visit, show who invited them. */
  async referralLanding(code: string) {
    return this.db.adminTx(async (tx) => {
      const b = await tx.one(`SELECT name, type FROM businesses WHERE referral_code = $1 AND status <> 'suspended'`, [code.toUpperCase()]);
      if (!b) throw notFound('This invite link is not valid.');
      await tx.q(`INSERT INTO referral_clicks (code, clicks) VALUES ($1, 1) ON CONFLICT (code, day) DO UPDATE SET clicks = referral_clicks.clicks + 1`, [code.toUpperCase()]);
      return { business: b.name, type: b.type, days: REFERRAL_DAYS };
    });
  }

  /** A new business signed up with an invite code (never the inviter's own owner, never twice). */
  async attach(referredId: string, ownerId: string, code: string) {
    if (!/^[A-Za-z0-9]{4,16}$/.test(code)) return false;
    return this.db.adminTx((tx) => this.attachTx(tx, referredId, ownerId, code));
  }

  private async attachTx(tx: Tx, referredId: string, ownerId: string, code: string) {
    const ref = await tx.one(
      `SELECT b.id FROM businesses b WHERE b.referral_code = $1 AND b.id <> $2
         AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.business_id = b.id AND m.user_id = $3)`,
      [code.toUpperCase(), referredId, ownerId],
    );
    if (!ref) return false;
    await tx.q(`INSERT INTO business_referrals (referrer_id, referred_id, code) VALUES ($1, $2, $3) ON CONFLICT (referred_id) DO NOTHING`, [ref.id, referredId, code.toUpperCase()]);
    return true;
  }

  /** Hourly: invited businesses that took a real booking (not one the owner typed in) or a payment earn both sides the reward. */
  async checkReferrals() {
    const due = await this.db.adminTx((tx) =>
      tx.q(
        `SELECT r.id, r.referrer_id, r.referred_id FROM business_referrals r JOIN businesses b ON b.id = r.referred_id
         WHERE r.status = 'signed_up' AND b.status = 'live' AND (
           EXISTS (SELECT 1 FROM bookings bk WHERE bk.business_id = r.referred_id AND bk.status IN ('confirmed', 'completed') AND COALESCE(bk.source, '') <> 'owner')
           OR EXISTS (SELECT 1 FROM payments p WHERE p.business_id = r.referred_id AND p.status = 'paid'))
         LIMIT 100`,
      ),
    );
    let n = 0;
    for (const r of due) {
      try {
        // Two servers checking at the same moment must not both hand out the reward.
        const mine = await this.db.adminTx((tx) => tx.one(`UPDATE business_referrals SET status = 'rewarded', rewarded_at = now() WHERE id = $1 AND status = 'signed_up' RETURNING id`, [r.id]));
        if (!mine) continue;
        const referred = await this.db.one<{ name: string }>(`SELECT name FROM businesses WHERE id = $1`, [r.referred_id]);
        const referrer = await this.db.one<{ name: string }>(`SELECT name FROM businesses WHERE id = $1`, [r.referrer_id]);
        await this.reward(r.referrer_id, referred?.name ?? '');
        await this.reward(r.referred_id, referrer?.name ?? '');
        n++;
      } catch (e) {
        logger.error(`referral reward failed: ${(e as Error).message}`, (e as Error).stack, 'Growth');
      }
    }
    return n;
  }

  /**
   * One month of Plus. On Free (or a trial): Plus for 30 days, then back to what they had.
   * Already paying: the same value as credit in their Orbit wallet (a subscription can't be paused).
   */
  async reward(businessId: string, otherName: string) {
    await this.db.withTenant(businessId, async (tx) => {
      const cur = await tx.one(`SELECT b.plan_id, b.trial_ends_at, b.trial_return_plan, b.currency, p.code, p.sort_order FROM businesses b JOIN plans p ON p.id = b.plan_id WHERE b.id = app_current_business()`);
      const plus = await tx.one(`SELECT id, sort_order, prices FROM plans WHERE code = 'plus'`);
      const onTrial = cur.trial_ends_at && new Date(cur.trial_ends_at) > new Date();
      let kind: 'plus' | 'credit';
      if (cur.code === 'free' || (onTrial && cur.sort_order <= plus.sort_order)) {
        const from = onTrial ? new Date(cur.trial_ends_at) : new Date();
        await tx.q(
          `UPDATE businesses SET plan_id = $1, trial_ends_at = $2, trial_return_plan = COALESCE(trial_return_plan, $3) WHERE id = app_current_business()`,
          [plus.id, new Date(from.getTime() + REFERRAL_DAYS * 86_400_000), cur.code],
        );
        await syncCrewToPlan(tx, businessId, cur.plan_id, plus.id);
        await tx.q(`INSERT INTO plan_change_events (kind, from_plan, to_plan, source) VALUES ('trial', $1, 'plus', 'referral')`, [cur.code]);
        kind = 'plus';
      } else {
        const amount = Number(plus.prices?.[cur.currency] ?? plus.prices?.INR ?? 999);
        await tx.q(`UPDATE businesses SET ai_wallet_balance = ai_wallet_balance + $1 WHERE id = app_current_business()`, [amount]);
        kind = 'credit';
      }
      await postFeed(tx, 'orbit', 'referral_reward', { key: kind === 'plus' ? 'feed.orbit.referral_plus' : 'feed.orbit.referral_credit', params: { business: otherName, days: REFERRAL_DAYS } });
      await tx.q(`INSERT INTO notifications (user_id, type, title, link) VALUES (NULL, 'referral_reward', $1, '/bridge?view=grow')`, [
        JSON.stringify({ key: kind === 'plus' ? 'notify.referral.plus' : 'notify.referral.credit', params: { business: otherName, days: REFERRAL_DAYS } }),
      ]);
      liveToBusiness(tx, { type: 'notification.new' });
    });
  }
}


@Controller('public')
export class GrowthPublicController {
  constructor(private readonly growth: GrowthService) {}

  @Public()
  @Get('businesses/:slug/scan')
  scan(@Param('slug') slug: string) {
    return this.growth.scanPage(slug);
  }

  @Public()
  @Post('businesses/:slug/scan/pay')
  pay(@Param('slug') slug: string, @Body(new ZodPipe(z.object({ amount: z.number().positive().max(1_000_000) }))) b: { amount: number }) {
    return this.growth.scanPay(slug, b.amount);
  }

  @Public()
  @Post('businesses/:slug/scan/create-order')
  @HttpCode(200)
  createOrder(@Param('slug') slug: string, @Body(new ZodPipe(z.object({ amount: z.number().positive().max(1_000_000) }))) b: { amount: number }) {
    return this.growth.scanCreateOrder(slug, b.amount);
  }

  @Public()
  @Post('businesses/:slug/scan/verify-payment')
  @HttpCode(200)
  verifyPayment(@Param('slug') slug: string, @Body() body: unknown) {
    return this.growth.scanVerifyPayment(slug, body);
  }

  @Public()
  @Get('referrals/:code')
  landing(@Param('code') code: string) {
    if (!/^[A-Za-z0-9]{4,16}$/.test(code)) throw notFound('This invite link is not valid.');
    return this.growth.referralLanding(code);
  }
}

@UseGuards(TenantGuard)
@Controller('growth')
export class GrowthController {
  constructor(private readonly growth: GrowthService) {}

  @Roles('owner', 'manager')
  @Get('qr-kit')
  qrKit(@CurrentTenant() t: Tenant) {
    return this.growth.qrKit(t);
  }

  @Roles('owner', 'manager')
  @Patch('upi')
  upi(@CurrentTenant() t: Tenant, @Body(new ZodPipe(z.object({ upiId: z.string().trim().max(256).nullable(), upiName: z.string().trim().max(50).nullable().optional() }))) b: { upiId: string | null; upiName?: string | null }) {
    return this.growth.saveUpi(t, b);
  }

  @Roles('owner', 'manager')
  @Get('referral')
  referral(@CurrentTenant() t: Tenant) {
    return this.growth.referral(t);
  }
}

@Global()
@Module({ controllers: [GrowthPublicController, GrowthController], providers: [GrowthService], exports: [GrowthService] })
export class GrowthModule {}
