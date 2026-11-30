import { Body, Controller, Delete, Get, Global, Injectable, Module, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { z } from 'zod';
import { localParts, renderSentence } from '@orbit/shared';
import { DbService, type Tx } from '../db/db.service';
import { BookingsService } from '../bookings/bookings.service';
import { CurrentTenant, CurrentUser, Public, Roles, TenantGuard } from '../auth/guards';
import type { AuthUser, Tenant } from '../auth/types';
import { ZodPipe } from '../common/zod.pipe';
import { badRequest, forbidden, notFound } from '../common/errors';
import { postFeed } from '../common/feed';
import { liveToBusiness } from '../realtime/live';
import { hashToken } from '../realtime/hash';
import { runtime } from '../config';

/** A UPI ID: name@bank (letters, digits, dot, dash, underscore before the @). */
export const UPI_ID = /^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/;

/** "upi://pay?..." link any Indian UPI app opens, for the shop's own UPI ID. */
export function upiLink(p: { upiId: string; name: string; amount?: number | null; note?: string | null }) {
  const q = new URLSearchParams({ pa: p.upiId, pn: p.name.slice(0, 50), cu: 'INR' });
  if (p.amount && p.amount > 0) q.set('am', p.amount.toFixed(2));
  if (p.note) q.set('tn', p.note.slice(0, 60));
  return `upi://pay?${q.toString().replace(/\+/g, '%20')}`;
}

/**
 * The team: invite links the owner shares on WhatsApp, and each person's "My day":
 * their own bookings, Arrived / Done / No-show, and getting paid at the counter
 * by UPI or cash. Staff never see totals, profit or other people's customers.
 */
@Injectable()
export class TeamService {
  constructor(private readonly db: DbService, private readonly bookings: BookingsService) {}

  async list(t: Tenant) {
    return this.db.withTenant(t.businessId, async (tx) => ({
      members: await tx.q(
        `SELECT m.user_id AS "userId", u.name, u.email, u.phone, m.role, m.created_at AS "since", s.id AS "staffId", s.name AS "staffName"
         FROM memberships m JOIN users u ON u.id = m.user_id LEFT JOIN staff s ON s.user_id = m.user_id AND s.deleted_at IS NULL
         WHERE m.business_id = app_current_business() AND m.status = 'active' ORDER BY m.role = 'owner' DESC, m.created_at`,
      ),
      invites: await tx.q(
        `SELECT id, name, role, staff_id AS "staffId", created_at AS "createdAt", expires_at AS "expiresAt" FROM team_invites
         WHERE accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now() ORDER BY created_at DESC`,
      ),
      staff: await tx.q(`SELECT id, name, user_id AS "userId" FROM staff WHERE active AND deleted_at IS NULL ORDER BY created_at`),
    }), t.userId);
  }

  /** A link for one person; works once, for 7 days. The token is shown now and never again (only its hash is kept). */
  async invite(t: Tenant, b: { role: 'manager' | 'staff'; staffId?: string | null; name?: string | null }) {
    if (b.role === 'manager' && t.role !== 'owner') throw forbidden('Only the owner can add a manager.');
    const token = randomBytes(18).toString('base64url');
    return this.db.withTenant(t.businessId, async (tx) => {
      if (b.staffId && !(await tx.one(`SELECT 1 FROM staff WHERE id = $1 AND deleted_at IS NULL`, [b.staffId]))) throw notFound('That team member is not in your staff list.');
      const staffName = b.staffId ? (await tx.one(`SELECT name FROM staff WHERE id = $1`, [b.staffId]))?.name : null;
      const r = await tx.one(
        `INSERT INTO team_invites (token_hash, role, staff_id, name, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING id, expires_at`,
        [hashToken(token), b.role, b.staffId ?? null, b.name ?? staffName ?? null, t.userId],
      );
      const biz = await tx.one(`SELECT b.name, COALESCE(u.language, b.default_language, 'en') AS lang FROM businesses b, users u WHERE b.id = app_current_business() AND u.id = $1`, [t.userId]);
      const link = `${runtime.webBaseUrl}/join/${token}`;
      const message = renderSentence(['hi', 'kn'].includes(biz.lang) ? biz.lang : 'en', { key: 'team.invite.message', params: { name: (b.name ?? staffName ?? '').split(' ')[0] || '', business: biz.name, link } });
      return { id: r.id, link, message, whatsapp: `https://wa.me/?text=${encodeURIComponent(message)}`, expiresAt: r.expires_at };
    }, t.userId);
  }

  async revoke(t: Tenant, id: string) {
    return this.db.withTenant(t.businessId, async (tx) => {
      await tx.q(`UPDATE team_invites SET revoked_at = now() WHERE id = $1 AND accepted_at IS NULL`, [id]);
      return { ok: true };
    }, t.userId);
  }

  /** The owner removes someone (never themselves, never another owner). */
  async remove(t: Tenant, userId: string) {
    if (userId === t.userId) throw badRequest('self', 'You cannot remove yourself.');
    return this.db.withTenant(t.businessId, async (tx) => {
      const m = await tx.one(`SELECT role FROM memberships WHERE user_id = $1 AND business_id = app_current_business() AND status = 'active'`, [userId]);
      if (!m) throw notFound();
      if (m.role === 'owner') throw forbidden('An owner cannot be removed here.');
      if (m.role === 'manager' && t.role !== 'owner') throw forbidden('Only the owner can remove a manager.');
      await tx.q(`UPDATE memberships SET status = 'removed', updated_at = now() WHERE user_id = $1 AND business_id = app_current_business()`, [userId]);
      await tx.q(`UPDATE staff SET user_id = NULL WHERE user_id = $1`, [userId]);
      await tx.q(`DELETE FROM push_subscriptions WHERE user_id = $1`, [userId]);
      return { ok: true };
    }, t.userId);
  }

  /** What the invite page shows before signing in (business name, who invited, still valid?). */
  async preview(token: string) {
    const r = await this.db.adminTx((tx) =>
      tx.one(
        `SELECT i.role, i.name, i.expires_at, i.accepted_at, i.revoked_at, b.name AS business, b.type, u.name AS inviter
         FROM team_invites i JOIN businesses b ON b.id = i.business_id LEFT JOIN users u ON u.id = i.created_by WHERE i.token_hash = $1`,
        [hashToken(token)],
      ),
    );
    if (!r) throw notFound('This invite link is not valid.');
    const valid = !r.accepted_at && !r.revoked_at && new Date(r.expires_at) > new Date();
    return { business: r.business, type: r.type, role: r.role, name: r.name, inviter: (r.inviter ?? '').split(' ')[0] || null, valid };
  }

  /** The signed-in person joins the business. Linked to their staff entry if the owner picked one. */
  async join(user: AuthUser, token: string) {
    if (user.impersonation) throw badRequest('not_allowed', 'This is not available while viewing as a business.');
    const inv = await this.db.adminTx((tx) => tx.one(`SELECT * FROM team_invites WHERE token_hash = $1 FOR UPDATE`, [hashToken(token)]));
    if (!inv) throw notFound('This invite link is not valid.');
    if (inv.accepted_by === user.id) return { businessId: inv.business_id, already: true };
    if (inv.accepted_at || inv.revoked_at || new Date(inv.expires_at) < new Date()) throw badRequest('invite_used', 'This invite link has expired or was already used. Ask for a new one.');
    return this.db.withTenant(inv.business_id, async (tx) => {
      const existing = await tx.one(`SELECT role, status FROM memberships WHERE user_id = $1 AND business_id = app_current_business()`, [user.id]);
      if (existing?.status === 'active') {
        await tx.q(`UPDATE team_invites SET accepted_by = $2, accepted_at = now() WHERE id = $1`, [inv.id, user.id]);
        return { businessId: inv.business_id, already: true };
      }
      await tx.q(
        `INSERT INTO memberships (user_id, business_id, role, status, invited_by) VALUES ($1, app_current_business(), $2, 'active', $3)
         ON CONFLICT (user_id, business_id) DO UPDATE SET role = EXCLUDED.role, status = 'active', invited_by = EXCLUDED.invited_by, updated_at = now()`,
        [user.id, inv.role, inv.created_by],
      );
      if (inv.staff_id) await tx.q(`UPDATE staff SET user_id = $2 WHERE id = $1 AND user_id IS NULL`, [inv.staff_id, user.id]);
      await tx.q(`UPDATE team_invites SET accepted_by = $2, accepted_at = now() WHERE id = $1`, [inv.id, user.id]);
      const who = await tx.one(`SELECT name FROM users WHERE id = $1`, [user.id]);
      await tx.q(`INSERT INTO notifications (user_id, type, title, link) VALUES ($1, 'team_joined', $2, '/bridge?view=team')`, [
        inv.created_by, JSON.stringify({ key: 'notify.team.joined', params: { name: (who?.name ?? inv.name ?? '').split(' ')[0] || '—' } }),
      ]);
      liveToBusiness(tx, { type: 'notification.new' });
      return { businessId: inv.business_id, already: false };
    });
  }

  // ------------------------------------------------------------ My day

  /** This person's bookings for a day. Linked to a staff entry: theirs; not linked (small shops): everyone's. */
  async day(t: Tenant, date?: string) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const biz = await tx.one(`SELECT b.name, b.timezone, b.currency, p.upi_id FROM businesses b JOIN business_profiles p ON p.business_id = b.id WHERE b.id = app_current_business()`);
      const me = await tx.one(`SELECT s.id, s.name FROM staff s WHERE s.user_id = $1 AND s.deleted_at IS NULL`, [t.userId]);
      const user = await tx.one(`SELECT name FROM users WHERE id = $1`, [t.userId]);
      const day = date ?? localParts(new Date(), biz.timezone).date;
      const rows = await tx.q(
        `SELECT bk.id, bk.start_at AS "start", bk.end_at AS "end", bk.status, bk.price::float AS price, bk.arrived_at AS "arrivedAt", bk.late_minutes AS "lateMinutes",
                bk.customer_confirmed_at IS NOT NULL AS confirmed, s.name AS service, st.name AS staff, c.name AS customer, c.phone,
                (SELECT count(*)::int FROM bookings b2 WHERE b2.customer_id = bk.customer_id AND b2.status = 'completed') AS visits,
                (SELECT p.method FROM payments p WHERE p.booking_id = bk.id AND p.status = 'paid' LIMIT 1) AS "paidBy"
         FROM bookings bk JOIN services s ON s.id = bk.service_id LEFT JOIN staff st ON st.id = bk.staff_id LEFT JOIN customers c ON c.id = bk.customer_id
         WHERE bk.deleted_at IS NULL AND bk.status IN ('pending', 'confirmed', 'completed', 'no_show')
           AND (bk.start_at AT TIME ZONE $1)::date = $2::date AND ($3::uuid IS NULL OR bk.staff_id = $3)
         ORDER BY bk.start_at`,
        [biz.timezone, day, me?.id ?? null],
      );
      const collected = await tx.one(
        `SELECT COALESCE(sum(amount), 0)::float AS total FROM payments WHERE collected_by = $1 AND status = 'paid' AND (paid_at AT TIME ZONE $2)::date = $3::date`,
        [t.userId, biz.timezone, day],
      );
      return {
        date: day, timezone: biz.timezone, currency: biz.currency, business: biz.name,
        me: { name: (me?.name ?? user?.name ?? '').split(' ')[0] || null, staffId: me?.id ?? null, linked: !!me },
        upiReady: !!biz.upi_id,
        collected: collected.total,
        bookings: rows.map((r) => ({ ...r, firstVisit: r.visits === 0 })),
      };
    }, t.userId);
  }

  private async mine(tx: Tx, t: Tenant, bookingId: string) {
    const me = await tx.one(`SELECT id FROM staff WHERE user_id = $1 AND deleted_at IS NULL`, [t.userId]);
    const bk = await tx.one(
      `SELECT bk.*, s.name AS service, c.name AS customer FROM bookings bk JOIN services s ON s.id = bk.service_id LEFT JOIN customers c ON c.id = bk.customer_id WHERE bk.id = $1 AND bk.deleted_at IS NULL`,
      [bookingId],
    );
    if (!bk) throw notFound();
    // Staff linked to a staff entry only act on their own bookings; owners and managers on any.
    if (t.role === 'staff' && me && bk.staff_id && bk.staff_id !== me.id) throw forbidden('This booking is with someone else.');
    return bk;
  }

  async arrived(t: Tenant, id: string) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const bk = await this.mine(tx, t, id);
      if (!['pending', 'confirmed'].includes(bk.status)) throw badRequest('closed', 'This booking is already finished.');
      await tx.q(`UPDATE bookings SET arrived_at = COALESCE(arrived_at, now()) WHERE id = $1`, [id]);
      liveToBusiness(tx, { type: 'booking.changed', data: { id } });
      return { ok: true };
    }, t.userId);
  }

  /** Done, and how it was paid: UPI to the shop's QR, cash, or later (an invoice/link from the owner). */
  async done(t: Tenant, id: string, b: { paid: 'upi' | 'cash' | 'later'; amount?: number | null }) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const bk = await this.mine(tx, t, id);
      if (!['pending', 'confirmed'].includes(bk.status)) throw badRequest('closed', 'This booking is already finished.');
      await this.bookings.complete(tx, id, 'completed');
      await tx.q(`UPDATE bookings SET completed_by = $2, arrived_at = COALESCE(arrived_at, start_at) WHERE id = $1`, [id, t.userId]);
      const amount = b.amount ?? Number(bk.price ?? 0);
      if (b.paid !== 'later' && amount > 0) {
        await tx.q(
          `INSERT INTO payments (provider, method, amount, status, paid_at, booking_id, collected_by, created_by) VALUES ($1, $2, $3, 'paid', now(), $4, $5, $5)`,
          [b.paid === 'upi' ? 'counter_upi' : 'cash', b.paid, amount, id, t.userId],
        );
        const biz = await tx.one(`SELECT currency FROM businesses WHERE id = app_current_business()`);
        const who = await tx.one(`SELECT name FROM users WHERE id = $1`, [t.userId]);
        await postFeed(tx, 'orbit', 'counter_payment', {
          key: 'feed.orbit.counter_payment',
          params: { amount: `~m:${biz.currency}:${amount}`, customer: (bk.customer ?? '').split(' ')[0] || '—', mode: `@khata.mode.${b.paid}`, staff: (who?.name ?? '').split(' ')[0] || '—' },
        }, { entityType: 'booking', entityId: id, valueAmount: 0 });
      }
      liveToBusiness(tx, { type: 'stats.changed' });
      return { ok: true, amount };
    }, t.userId);
  }

  async noShow(t: Tenant, id: string) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const bk = await this.mine(tx, t, id);
      if (!['pending', 'confirmed'].includes(bk.status)) throw badRequest('closed', 'This booking is already finished.');
      await this.bookings.complete(tx, id, 'no_show');
      return { ok: true };
    }, t.userId);
  }

  /** The UPI QR for this booking's amount (paid straight into the shop's own UPI ID). */
  async upi(t: Tenant, id: string) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const bk = await this.mine(tx, t, id);
      const p = await tx.one(`SELECT p.upi_id, COALESCE(p.upi_name, b.name) AS name FROM business_profiles p JOIN businesses b ON b.id = p.business_id WHERE b.id = app_current_business()`);
      if (!p?.upi_id) return { ready: false };
      const link = upiLink({ upiId: p.upi_id, name: p.name, amount: Number(bk.price ?? 0), note: bk.service });
      return { ready: true, amount: Number(bk.price ?? 0), link, qrSvg: await QRCode.toString(link, { type: 'svg', margin: 1, width: 240 }) };
    }, t.userId);
  }
}

const Invite = z.object({ role: z.enum(['manager', 'staff']).default('staff'), staffId: z.string().uuid().nullable().optional(), name: z.string().trim().max(60).nullable().optional() });
const Done = z.object({ paid: z.enum(['upi', 'cash', 'later']), amount: z.number().nonnegative().max(10_000_000).nullable().optional() });

@UseGuards(TenantGuard)
@Controller('team')
export class TeamController {
  constructor(private readonly team: TeamService) {}

  @Roles('owner', 'manager')
  @Get()
  list(@CurrentTenant() t: Tenant) {
    return this.team.list(t);
  }

  @Roles('owner', 'manager')
  @Post('invites')
  invite(@CurrentTenant() t: Tenant, @Body(new ZodPipe(Invite)) b: z.infer<typeof Invite>) {
    return this.team.invite(t, b);
  }

  @Roles('owner', 'manager')
  @Delete('invites/:id')
  revoke(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string) {
    return this.team.revoke(t, id);
  }

  @Roles('owner', 'manager')
  @Delete('members/:userId')
  remove(@CurrentTenant() t: Tenant, @Param('userId', ParseUUIDPipe) userId: string) {
    return this.team.remove(t, userId);
  }

  @Get('day')
  day(@CurrentTenant() t: Tenant, @Query('date') date?: string) {
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw badRequest('date', 'Use a date like 2026-12-01.');
    return this.team.day(t, date);
  }

  @Post('bookings/:id/arrived')
  arrived(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string) {
    return this.team.arrived(t, id);
  }

  @Post('bookings/:id/done')
  done(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(Done)) b: z.infer<typeof Done>) {
    return this.team.done(t, id, b);
  }

  @Post('bookings/:id/no-show')
  noShow(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string) {
    return this.team.noShow(t, id);
  }

  @Get('bookings/:id/upi')
  upi(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string) {
    return this.team.upi(t, id);
  }
}

/** Opening an invite link: preview without signing in, then join once signed in. */
@Controller('join')
export class JoinController {
  constructor(private readonly team: TeamService) {}

  @Public()
  @Get(':token')
  preview(@Param('token') token: string) {
    if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) throw notFound('This invite link is not valid.');
    return this.team.preview(token);
  }

  @Post(':token')
  join(@CurrentUser() user: AuthUser, @Param('token') token: string) {
    if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) throw notFound('This invite link is not valid.');
    return this.team.join(user, token);
  }
}

@Global()
@Module({ controllers: [TeamController, JoinController], providers: [TeamService], exports: [TeamService] })
export class TeamModule {}
