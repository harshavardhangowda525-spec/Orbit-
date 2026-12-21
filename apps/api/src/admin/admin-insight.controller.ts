import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { DbService } from '../db/db.service';
import { AdminGuard } from '../auth/guards';
import { buildInsight, health, type Activity, type BizFact, type Charge, type Insight } from './insight';

const TTL_MS = 5 * 60_000;

/**
 * The admin panel's Insight page and the Businesses list with health scores.
 * Read-only; every change still goes through the audited admin centre endpoints.
 */
@UseGuards(AdminGuard)
@Controller('admin/insight')
export class AdminInsightController {
  private cache: { at: number; data: Insight } | null = null;

  constructor(private readonly db: DbService) {}

  @Get()
  async insight(@Query('fresh') fresh?: string) {
    if (!fresh && this.cache && Date.now() - this.cache.at < TTL_MS) return this.cache.data;
    const { facts, charges, activity } = await this.db.adminTx(async (tx) => ({
      facts: (await tx.q(
        `SELECT b.id, b.created_at AS "createdAt", b.launched_at AS "launchedAt", b.type,
                (SELECT min(pc.created_at) FROM power_connections pc WHERE pc.business_id = b.id AND pc.power_type = 'whatsapp' AND pc.status = 'connected') AS "waConnectedAt",
                (SELECT min(bk.created_at) FROM bookings bk WHERE bk.business_id = b.id AND bk.source LIKE 'aria%') AS "firstAriaBookingAt",
                (SELECT count(*)::int FROM messages m WHERE m.business_id = b.id AND m.direction = 'out' AND m.sender NOT LIKE 'user:%' AND m.created_at <= b.created_at + interval '7 days') AS "repliesWeek1",
                (SELECT count(*)::int FROM staff s WHERE s.business_id = b.id AND s.active AND s.deleted_at IS NULL) AS staff,
                (b.applied_coupon IS NOT NULL OR EXISTS (SELECT 1 FROM coupon_redemptions r WHERE r.business_id = b.id)) AS coupon
         FROM businesses b`,
      )) as BizFact[],
      charges: (await tx.q(
        `SELECT c.business_id AS "businessId", c.charged_at AS "chargedAt", c.amount::float AS amount, COALESCE(s.billing_period, 'monthly') = 'yearly' AS yearly
         FROM subscription_charges c LEFT JOIN subscriptions s ON s.id = c.subscription_id WHERE c.currency = 'INR'`,
      )) as Charge[],
      activity: (await tx.q(
        `SELECT business_id AS "businessId", to_char(created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') AS month,
                count(DISTINCT (created_at AT TIME ZONE 'Asia/Kolkata')::date)::int AS days
         FROM (SELECT business_id, created_at FROM messages WHERE created_at >= now() - interval '13 months'
               UNION ALL SELECT business_id, created_at FROM bookings WHERE created_at >= now() - interval '13 months') x
         GROUP BY 1, 2`,
      )) as Activity[],
    }));
    const data = buildInsight(facts, charges, activity);
    this.cache = { at: Date.now(), data };
    return data;
  }

  /** Businesses with a health score and its reasons, optionally one signup month (`month=YYYY-MM`); filters: all, stuck (no WhatsApp, new), trial (ends within 7 days), risk (paying, health under 45). */
  @Get('businesses')
  async businesses(@Query('filter') filter = 'all', @Query('q') q?: string, @Query('month') month?: string) {
    const rows = await this.db.adminTx((tx) =>
      tx.q(
        `SELECT b.id, b.name, b.slug, b.type, b.status, p.code AS plan, p.name AS "planName", b.created_at AS "createdAt", b.last_active_at AS "lastActiveAt",
                b.trial_ends_at AS "trialEndsAt", b.applied_coupon AS coupon, b.ai_paused AS "aiPaused",
                EXISTS (SELECT 1 FROM power_connections pc WHERE pc.business_id = b.id AND pc.power_type = 'whatsapp' AND pc.status = 'connected') AS whatsapp,
                (SELECT count(*)::int FROM bookings bk WHERE bk.business_id = b.id AND bk.source LIKE 'aria%' AND bk.created_at > now() - interval '14 days') AS "bookings14",
                (SELECT count(DISTINCT m.conversation_id)::int FROM messages m WHERE m.business_id = b.id AND m.direction = 'out' AND m.created_at > now() - interval '14 days') AS "conversations14",
                EXISTS (SELECT 1 FROM plan_change_events e WHERE e.business_id = b.id AND e.kind = 'payment_failed' AND e.at > now() - interval '14 days') AS "failedPayment",
                s.status = 'active' AS paying,
                COALESCE(s.checkout_amount_paise / 100.0, (b.price_lock->>'INR')::numeric, (p.prices->>'INR')::numeric)::float / CASE s.billing_period WHEN 'yearly' THEN 12 ELSE 1 END AS monthly
         FROM businesses b JOIN plans p ON p.id = b.plan_id
         LEFT JOIN LATERAL (SELECT status, billing_period, checkout_amount_paise FROM subscriptions WHERE business_id = b.id AND status = 'active' ORDER BY created_at DESC LIMIT 1) s ON true
         WHERE ($1::text IS NULL OR b.name ILIKE '%' || $1 || '%' OR b.slug ILIKE '%' || $1 || '%')
           AND ($2::text IS NULL OR to_char(b.created_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM') = $2)
         ORDER BY b.created_at DESC LIMIT 2000`,
        [q?.trim().slice(0, 60) || null, month && /^\d{4}-\d{2}$/.test(month) ? month : null],
      ),
    );
    const now = new Date();
    const all = rows.map((r) => {
      const trial = !!r.trialEndsAt && +new Date(r.trialEndsAt) > now.getTime();
      const h = health({ whatsapp: r.whatsapp, bookings14: r.bookings14, conversations14: r.conversations14, lastActiveAt: r.lastActiveAt, paying: !!r.paying, trial, failedPayment: r.failedPayment }, now);
      return { ...r, paying: !!r.paying, monthly: r.paying ? Math.round(r.monthly ?? 0) : 0, trial, health: h.score, idleDays: h.idleDays, reasons: h.reasons };
    });
    const is = {
      stuck: (b: (typeof all)[number]) => !b.whatsapp && now.getTime() - +new Date(b.createdAt) <= 30 * 86_400_000,
      trial: (b: (typeof all)[number]) => b.trial && +new Date(b.trialEndsAt) - now.getTime() <= 7 * 86_400_000,
      risk: (b: (typeof all)[number]) => b.paying && b.health < 45,
    };
    const counts = { all: all.length, stuck: all.filter(is.stuck).length, trial: all.filter(is.trial).length, risk: all.filter(is.risk).length };
    const pick = filter in is ? all.filter(is[filter as keyof typeof is]) : all;
    if (filter === 'risk') pick.sort((a, b) => a.health - b.health);
    return { counts, items: pick.slice(0, 300) };
  }
}
