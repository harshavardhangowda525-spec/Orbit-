import { Body, Controller, Delete, Get, Global, Injectable, Module, OnModuleInit, Patch, Post, UseGuards } from '@nestjs/common';
import webpush from 'web-push';
import { z } from 'zod';
import { localParts, renderSentence, type Sentence } from '@orbit/shared';
import { DbService, type Tx } from '../db/db.service';
import { JobsService } from '../jobs/jobs.service';
import { CurrentTenant, TenantGuard } from '../auth/guards';
import type { Tenant } from '../auth/types';
import { ZodPipe } from '../common/zod.pipe';
import { runtime } from '../config';
import { logger } from '../logger';

export const PUSH_KINDS = ['bookings', 'payments', 'needsYou', 'morning'] as const;
export type PushPrefs = Record<(typeof PUSH_KINDS)[number], boolean>;
const DEFAULT_PREFS: PushPrefs = { bookings: true, payments: true, needsYou: true, morning: false };

/** Is this local hour inside quiet hours (e.g. 21 → 9 wraps past midnight)? */
export function isQuiet(hour: number, start: number, end: number): boolean {
  if (start === end) return false;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

interface Sent { endpoint: string; payload: string }

/**
 * Phone alerts (Web Push). Alerts are queued by database triggers (new booking,
 * payment, a Needs You card, the daily summary) and sent here to everyone on the
 * team who turned them on, in their language, never during their quiet hours.
 */
@Injectable()
export class PushService implements OnModuleInit {
  private keys: { publicKey: string; privateKey: string } | null = null;
  /** Tests: alerts are recorded here instead of being sent. */
  readonly fake: Sent[] | null = process.env.PUSH_PROVIDER === 'fake' ? [] : null;

  constructor(private readonly db: DbService, private readonly jobs: JobsService) {}

  onModuleInit() {
    this.jobs.register('push.send', () => this.sendDue());
  }

  /** VAPID keys: from the environment, else made once and kept in platform settings. */
  async vapid() {
    if (this.keys) return this.keys;
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
      this.keys = { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY };
      return this.keys;
    }
    this.keys = await this.db.adminTx(async (tx) => {
      const row = await tx.one(`SELECT value FROM platform_settings WHERE key = 'push.vapid'`);
      if (row?.value?.publicKey) return row.value;
      const k = webpush.generateVAPIDKeys();
      await tx.q(`INSERT INTO platform_settings (key, value, updated_at) VALUES ('push.vapid', $1, now()) ON CONFLICT (key) DO NOTHING`, [JSON.stringify(k)]);
      return (await tx.one(`SELECT value FROM platform_settings WHERE key = 'push.vapid'`)).value;
    });
    return this.keys!;
  }

  async subscribe(t: Tenant, s: { endpoint: string; keys: { p256dh: string; auth: string } }, ua: string | null) {
    return this.db.withTenant(t.businessId, async (tx) => {
      await tx.q(
        `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, user_agent) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (business_id, endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, failures = 0`,
        [t.userId, s.endpoint, s.keys.p256dh, s.keys.auth, ua?.slice(0, 200) ?? null],
      );
      return { ok: true };
    }, t.userId);
  }

  async unsubscribe(t: Tenant, endpoint: string) {
    return this.db.withTenant(t.businessId, async (tx) => {
      await tx.q(`DELETE FROM push_subscriptions WHERE endpoint = $1 AND user_id = $2`, [endpoint, t.userId]);
      return { ok: true };
    }, t.userId);
  }

  async settings(t: Tenant) {
    const [prefs, devices] = await Promise.all([
      this.db.withTenant(t.businessId, (tx) => tx.one(`SELECT push, quiet_start, quiet_end FROM notification_preferences WHERE user_id = $1`, [t.userId])),
      this.db.withTenant(t.businessId, (tx) => tx.one(`SELECT count(*)::int AS n FROM push_subscriptions WHERE user_id = $1`, [t.userId])),
    ]);
    return {
      publicKey: (await this.vapid()).publicKey,
      devices: devices?.n ?? 0,
      prefs: { ...DEFAULT_PREFS, ...(prefs?.push ?? {}) },
      quiet: { start: prefs?.quiet_start ?? 21, end: prefs?.quiet_end ?? 9 },
    };
  }

  async saveSettings(t: Tenant, b: { prefs?: Partial<PushPrefs>; quiet?: { start: number; end: number } }) {
    await this.db.withTenant(t.businessId, async (tx) => {
      const cur = await tx.one(`SELECT push FROM notification_preferences WHERE user_id = $1`, [t.userId]);
      const push = { ...DEFAULT_PREFS, ...(cur?.push ?? {}), ...(b.prefs ?? {}) };
      await tx.q(
        `INSERT INTO notification_preferences (user_id, push, quiet_start, quiet_end) VALUES ($1, $2, COALESCE($3, 21), COALESCE($4, 9))
         ON CONFLICT (user_id) DO UPDATE SET push = EXCLUDED.push, quiet_start = COALESCE($3, notification_preferences.quiet_start), quiet_end = COALESCE($4, notification_preferences.quiet_end), updated_at = now()`,
        [t.userId, JSON.stringify(push), b.quiet?.start ?? null, b.quiet?.end ?? null],
      );
    }, t.userId);
    return this.settings(t);
  }

  /** A test alert to this person's phones, right now (ignores quiet hours: they just asked for it). */
  async test(t: Tenant) {
    const subs = await this.db.withTenant(t.businessId, (tx) => tx.q(`SELECT s.*, COALESCE(u.language, 'en') AS language FROM push_subscriptions s JOIN users u ON u.id = s.user_id WHERE s.user_id = $1`, [t.userId]));
    let sent = 0;
    for (const s of subs) {
      const lang = s.language;
      if (await this.deliver(s, { title: renderSentence(lang, { key: 'push.test.title', params: {} }), body: renderSentence(lang, { key: 'push.test.body', params: {} }), url: '/bridge' })) sent++;
    }
    return { sent };
  }

  /** Every few seconds: send what is waiting. Alerts older than an hour are dropped (stale news). */
  async sendDue(now = new Date()) {
    const due = await this.db.adminTx((tx) =>
      tx.q(
        `UPDATE push_outbox SET sent_at = $1 WHERE id IN (SELECT id FROM push_outbox WHERE sent_at IS NULL ORDER BY created_at LIMIT 200 FOR UPDATE SKIP LOCKED)
         RETURNING id, business_id, kind, title, body, link, agent, user_id, created_at`,
        [now],
      ),
    );
    let sent = 0;
    const byBiz = new Map<string, any[]>();
    for (const d of due) {
      if (now.getTime() - new Date(d.created_at).getTime() > 3_600_000) continue;
      byBiz.set(d.business_id, [...(byBiz.get(d.business_id) ?? []), d]);
    }
    for (const [businessId, items] of byBiz) {
      try {
        sent += await this.db.withTenant(businessId, async (tx) => this.sendForBusiness(tx, items, now));
      } catch (e) {
        logger.error(`push send failed: ${(e as Error).message}`, (e as Error).stack, 'Push');
      }
    }
    return sent;
  }

  private async sendForBusiness(tx: Tx, items: any[], now: Date) {
    const biz = await tx.one(`SELECT name, timezone FROM businesses WHERE id = app_current_business()`);
    const hour = localParts(now, biz.timezone).hour;
    const subs = await tx.q(
      `SELECT s.id, s.endpoint, s.p256dh, s.auth, s.user_id, m.role, COALESCE(u.language, 'en') AS language,
              COALESCE(np.push, '{}') AS push, COALESCE(np.quiet_start, 21) AS quiet_start, COALESCE(np.quiet_end, 9) AS quiet_end
       FROM push_subscriptions s JOIN users u ON u.id = s.user_id
       JOIN memberships m ON m.user_id = s.user_id AND m.business_id = s.business_id AND m.status = 'active'
       LEFT JOIN notification_preferences np ON np.user_id = s.user_id`,
    );
    const names = Object.fromEntries((await tx.q(`SELECT agent_key, display_name FROM agents`)).map((a) => [a.agent_key, a.display_name]));
    let sent = 0;
    for (const it of items) {
      for (const s of subs) {
        if (it.user_id ? s.user_id !== it.user_id : !['owner', 'manager'].includes(s.role)) continue;
        if (!it.user_id && ({ ...DEFAULT_PREFS, ...s.push } as any)[it.kind] === false) continue;
        if (isQuiet(hour, Number(s.quiet_start), Number(s.quiet_end))) continue;
        const body: Sentence | null = it.body ? { ...it.body, params: { agent: names[it.agent] ?? '', ...(it.body.params ?? {}) } } : null;
        const opts = { timeZone: biz.timezone };
        const ok = await this.deliver(s, {
          title: renderSentence(s.language, { ...it.title, params: { business: biz.name, ...(it.title.params ?? {}) } }, opts),
          body: body ? renderSentence(s.language, body, opts) : '',
          url: it.link,
          tag: it.kind,
        });
        if (ok) sent++;
      }
    }
    return sent;
  }

  /** Send one alert to one phone. Phones that are gone (404/410) are forgotten. */
  private async deliver(s: { id: string; endpoint: string; p256dh: string; auth: string }, msg: { title: string; body: string; url: string; tag?: string }) {
    const payload = JSON.stringify({ ...msg, url: msg.url.startsWith('http') ? msg.url : `${runtime.webBaseUrl}${msg.url}` });
    if (this.fake) {
      this.fake.push({ endpoint: s.endpoint, payload });
      return true;
    }
    const keys = await this.vapid();
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
        TTL: 3600, urgency: msg.tag === 'needsYou' ? 'high' : 'normal',
        vapidDetails: { subject: process.env.VAPID_SUBJECT || 'mailto:support@orbit.app', publicKey: keys.publicKey, privateKey: keys.privateKey },
      });
      await this.db.adminTx((tx) => tx.q(`UPDATE push_subscriptions SET last_ok_at = now(), failures = 0 WHERE id = $1`, [s.id]));
      return true;
    } catch (e: any) {
      const gone = e?.statusCode === 404 || e?.statusCode === 410;
      await this.db.adminTx((tx) =>
        gone ? tx.q(`DELETE FROM push_subscriptions WHERE id = $1`, [s.id]) : tx.q(`UPDATE push_subscriptions SET failures = failures + 1 WHERE id = $1`, [s.id]),
      );
      if (!gone) logger.warn(`push failed (${e?.statusCode ?? '?'}): ${e?.body ?? e?.message}`, 'Push');
      return false;
    }
  }
}

const Sub = z.object({ endpoint: z.string().url().max(1000), keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }) });
const Prefs = z.object({
  prefs: z.object({ bookings: z.boolean(), payments: z.boolean(), needsYou: z.boolean(), morning: z.boolean() }).partial().optional(),
  quiet: z.object({ start: z.number().int().min(0).max(23), end: z.number().int().min(0).max(23) }).optional(),
});

@UseGuards(TenantGuard)
@Controller('push')
export class PushController {
  constructor(private readonly push: PushService) {}

  @Get('settings')
  settings(@CurrentTenant() t: Tenant) {
    return this.push.settings(t);
  }

  @Patch('settings')
  save(@CurrentTenant() t: Tenant, @Body(new ZodPipe(Prefs)) b: z.infer<typeof Prefs>) {
    return this.push.saveSettings(t, b);
  }

  @Post('subscriptions')
  subscribe(@CurrentTenant() t: Tenant, @Body(new ZodPipe(Sub.extend({ userAgent: z.string().max(300).optional() }))) b: z.infer<typeof Sub> & { userAgent?: string }) {
    return this.push.subscribe(t, b, b.userAgent ?? null);
  }

  @Delete('subscriptions')
  unsubscribe(@CurrentTenant() t: Tenant, @Body(new ZodPipe(z.object({ endpoint: z.string().url().max(1000) }))) b: { endpoint: string }) {
    return this.push.unsubscribe(t, b.endpoint);
  }

  @Post('test')
  test(@CurrentTenant() t: Tenant) {
    return this.push.test(t);
  }
}

@Global()
@Module({ controllers: [PushController], providers: [PushService], exports: [PushService] })
export class PushModule {}
