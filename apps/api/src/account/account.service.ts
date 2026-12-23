import { Body, Controller, Get, Injectable, Module, OnModuleInit, Post, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { CurrentUser } from '../auth/guards';
import type { AuthUser } from '../auth/types';
import { BillingModule, BillingService } from '../billing/billing.service';
import { AppError, forbidden } from '../common/errors';
import { ZodPipe } from '../common/zod.pipe';
import { DbService } from '../db/db.service';
import { FilesService } from '../files/files.service';
import { JobsService } from '../jobs/jobs.service';
import { logger } from '../logger';
import { PowersModule, PowersService } from '../powers/powers.service';

const EXPORT_TABLES = ['business_profiles', 'services', 'staff', 'customers', 'leads', 'conversations', 'messages', 'calls', 'bookings', 'invoices', 'payments', 'reviews', 'knowledge_items', 'muse_posts'];

/**
 * The owner's own account: a copy of their data, and deleting everything.
 * Deleting is immediate and complete: paid plans stop first (nothing is deleted
 * if that fails, so nobody is charged for an account they cannot reach), then
 * connections are cut, then the businesses, customers and the person go.
 */
@Injectable()
export class AccountService implements OnModuleInit {
  constructor(
    private readonly db: DbService,
    private readonly auth: AuthService,
    private readonly billing: BillingService,
    private readonly powers: PowersService,
    private readonly files: FilesService,
    private readonly jobs: JobsService,
    private readonly audit: AuditService,
  ) {}

  onModuleInit() {
    this.jobs.register('account.logins', () => this.removeLogins());
  }

  /** Businesses that go with this person (nobody else owns them), and ones they only leave. */
  private async scope(userId: string) {
    const rows = await this.db.adminTx((tx) =>
      tx.q<{ id: string; name: string | null; goes: boolean; paid: boolean; team: number }>(
        `SELECT b.id, b.name,
                m.role = 'owner' AND NOT EXISTS (SELECT 1 FROM memberships o WHERE o.business_id = b.id AND o.user_id <> $1 AND o.role = 'owner' AND o.status = 'active') AS goes,
                EXISTS (SELECT 1 FROM subscriptions s WHERE s.business_id = b.id AND s.status IN ('authenticated', 'active', 'pending')) AS paid,
                (SELECT count(*)::int FROM memberships o WHERE o.business_id = b.id AND o.user_id <> $1 AND o.status = 'active') AS team
         FROM memberships m JOIN businesses b ON b.id = m.business_id
         WHERE m.user_id = $1 AND m.status = 'active' ORDER BY m.created_at`,
        [userId],
      ),
    );
    return { goes: rows.filter((r) => r.goes), leaves: rows.filter((r) => !r.goes) };
  }

  async preview(userId: string) {
    const s = await this.scope(userId);
    return {
      deletes: s.goes.map(({ id, name, paid, team }) => ({ id, name, paid, team })),
      leaves: s.leaves.map(({ id, name }) => ({ id, name })),
    };
  }

  /** Everything Orbit holds for the businesses this person owns, as one file. */
  async export(userId: string) {
    const user = await this.db.one(`SELECT name, email, phone, language, created_at, terms_version, terms_accepted_at FROM users WHERE id = $1`, [userId]);
    const owned = await this.db.q<{ id: string; name: string }>(`SELECT b.id, b.name FROM memberships m JOIN businesses b ON b.id = m.business_id WHERE m.user_id = $1 AND m.role = 'owner' AND m.status = 'active'`, [userId]);
    const businesses = [];
    for (const b of owned) {
      const data: Record<string, unknown> = { name: b.name };
      // Read as the business itself, so row-level security limits it to that business.
      await this.db.withTenant(b.id, async (tx) => {
        for (const t of EXPORT_TABLES) data[t] = await tx.q(`SELECT * FROM ${t}`);
      }, userId);
      businesses.push(data);
    }
    await this.audit.write({ actorId: userId, action: 'account.export', entity: 'user', entityId: userId });
    return { exportedAt: new Date().toISOString(), account: user, businesses };
  }

  async delete(userId: string) {
    const admin = await this.db.adminTx((tx) => tx.one(`SELECT 1 FROM users u WHERE u.id = $1 AND (u.is_platform_admin OR EXISTS (SELECT 1 FROM admin_users a WHERE a.user_id = u.id))`, [userId]));
    if (admin) throw new AppError(409, 'admin_account', 'This account runs the Orbit admin console, so it cannot be deleted here.');
    const { goes } = await this.scope(userId);
    const ids = goes.map((b) => b.id);

    // 1. Stop paying first. If Razorpay cannot be reached, nothing is deleted.
    for (const id of ids) await this.billing.stopNow(id);

    // 2. Cut connections, so Google and others drop Orbit's access. The stored tokens go with the data either way.
    for (const id of ids) {
      const conns = await this.db.withTenant(id, (tx) => tx.q<{ id: string }>(`SELECT id FROM power_connections WHERE status <> 'disconnected'`));
      for (const c of conns) {
        await this.powers.disconnect({ businessId: id, role: 'owner', userId }, c.id).catch((e) => logger.warn(`disconnect before delete: ${(e as Error).message}`, 'Account'));
      }
    }

    // 3. The data and the person, together or not at all.
    const { paths, uid } = await this.db.adminTx(async (tx) => {
      const u = await tx.one<{ supabase_uid: string | null }>(`SELECT supabase_uid FROM users WHERE id = $1 FOR UPDATE`, [userId]);
      const paths = (await tx.q<{ path: string }>(`SELECT path FROM files WHERE business_id = ANY($1) AND storage = 'supabase' AND path IS NOT NULL`, [ids])).map((f) => f.path);
      await tx.q(
        `UPDATE audit_log SET business_id = CASE WHEN business_id = ANY($1) THEN NULL ELSE business_id END,
                actor_id = CASE WHEN actor_id = $2 THEN NULL ELSE actor_id END, before = NULL, after = NULL, ip = NULL
         WHERE business_id = ANY($1) OR actor_id = $2`,
        [ids, userId],
      );
      await tx.q(`DELETE FROM businesses WHERE id = ANY($1)`, [ids]);
      await tx.q(`DELETE FROM users WHERE id = $1`, [userId]);
      if (u?.supabase_uid) await tx.q(`INSERT INTO deleted_logins (supabase_uid) VALUES ($1) ON CONFLICT (supabase_uid) DO UPDATE SET deleted_at = now(), removed_at = NULL`, [u.supabase_uid]);
      return { paths, uid: u?.supabase_uid ?? null };
    });
    this.auth.forgetUser(userId);
    await this.audit.write({ action: 'account.delete', entity: 'user', after: { businesses: ids.length } });

    // 4. What lives outside the database: uploaded photos and the sign-in itself.
    await this.files.removeStored(paths);
    if (uid) await this.removeLogins();
    return { ok: true };
  }

  /** Removes deleted people's sign-ins from Supabase Auth. Runs right away and again hourly until each one is gone. */
  async removeLogins() {
    const url = (process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
    await this.db.q(`DELETE FROM deleted_logins WHERE removed_at < now() - interval '2 days'`);
    // Someone who came back and started again keeps their sign-in.
    const due = await this.db.q<{ supabase_uid: string }>(`SELECT supabase_uid FROM deleted_logins d WHERE removed_at IS NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.supabase_uid::text = d.supabase_uid) LIMIT 100`);
    if (!due.length) return;
    if (!url || !key) {
      logger.warn(`${due.length} deleted account(s) still have a sign-in: set SUPABASE_SERVICE_ROLE_KEY on orbit-api to remove them`, 'Account');
      return;
    }
    for (const d of due) {
      const r = await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(d.supabase_uid)}`, { method: 'DELETE', headers: { authorization: `Bearer ${key}`, apikey: key }, signal: AbortSignal.timeout(15_000) }).catch(() => null);
      if (r?.ok || r?.status === 404) await this.db.q(`UPDATE deleted_logins SET removed_at = now() WHERE supabase_uid = $1`, [d.supabase_uid]);
      else logger.warn(`removing a deleted sign-in failed (${r?.status ?? 'no answer'}); will retry`, 'Account');
    }
  }
}

const DeleteBody = z.object({ confirm: z.literal(true) });
const ownPersonOnly = (user: AuthUser) => {
  if (user.impersonation) throw forbidden('Only the account owner can do this.');
};

@Controller('account')
export class AccountController {
  constructor(private readonly account: AccountService) {}

  @Get('delete-preview')
  preview(@CurrentUser() user: AuthUser) {
    ownPersonOnly(user);
    return this.account.preview(user.id);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Get('export')
  async export(@CurrentUser() user: AuthUser, @Res() res: Response) {
    ownPersonOnly(user);
    const data = await this.account.export(user.id);
    res.setHeader('content-type', 'application/json');
    res.setHeader('content-disposition', 'attachment; filename="orbit-my-data.json"');
    res.send(JSON.stringify(data, null, 1));
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('delete')
  delete(@CurrentUser() user: AuthUser, @Body(new ZodPipe(DeleteBody)) _body: z.infer<typeof DeleteBody>) {
    ownPersonOnly(user);
    return this.account.delete(user.id);
  }
}

@Module({ imports: [BillingModule, PowersModule], controllers: [AccountController], providers: [AccountService] })
export class AccountModule {}
