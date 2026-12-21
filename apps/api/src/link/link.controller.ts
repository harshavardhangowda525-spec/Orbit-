import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
import { Body, Controller, Delete, Get, Headers, Module, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { DbService } from '../db/db.service';
import { AuthService } from '../auth/auth.service';
import { AuditService } from '../audit/audit.service';
import { ClientIp, CurrentTenant, CurrentUser, Public, TenantGuard } from '../auth/guards';
import type { AuthUser, Tenant } from '../auth/types';
import { runtime } from '../config';
import { ZodPipe } from '../common/zod.pipe';
import { AppError, badRequest, forbidden, notFound } from '../common/errors';

/** Letters and digits that can't be mistaken for each other when typed (no 0/O, 1/I/L). */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LIFE_MS = 3 * 60_000;
const Code = z.string().trim().toUpperCase().regex(/^[A-Z0-9]{6}$/);
const Poll = z.object({ code: Code, secret: z.string().min(20).max(100) });
const Peek = z.object({ code: Code });
const Approve = z.object({ code: Code, allow: z.boolean() });

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const sameHash = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** "Chrome on Windows" from a browser's user agent. */
export function deviceLabel(ua?: string | null): string {
  const s = ua ?? '';
  const browser = /Edg\//.test(s) ? 'Edge' : /OPR\/|Opera/.test(s) ? 'Opera' : /Firefox\//.test(s) ? 'Firefox' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : 'Browser';
  const os = /Windows/.test(s) ? 'Windows' : /Mac OS X|Macintosh/.test(s) ? 'Mac' : /CrOS/.test(s) ? 'Chromebook' : /Android/.test(s) ? 'Android' : /iPhone|iPad/.test(s) ? 'iPhone' : /Linux/.test(s) ? 'Linux' : 'computer';
  return `${browser} on ${os}`;
}

/**
 * Open Orbit on a computer without a password: the computer shows a code, the
 * phone you already use Orbit on approves it, and the computer signs in by itself.
 * Each linked computer can be logged out from the phone at any time.
 */
@Controller('link')
export class LinkController {
  constructor(private readonly db: DbService, private readonly auth: AuthService, private readonly audit: AuditService) {}

  /** The computer asks for a code (and keeps the secret that proves it asked). */
  @Public()
  @Throttle({ default: { limit: 12, ttl: 60_000 } })
  @Post('start')
  async start(@ClientIp() ip: string, @Headers('user-agent') ua?: string) {
    await this.db.q(`DELETE FROM device_links WHERE expires_at < now() - interval '1 hour'`);
    const secret = randomBytes(24).toString('base64url');
    for (let tries = 0; tries < 5; tries++) {
      const code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
      const row = await this.db.one<{ expires_at: Date }>(
        `INSERT INTO device_links (code, secret_hash, user_agent, ip, expires_at) VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))
         ON CONFLICT (code) DO NOTHING RETURNING expires_at`,
        [code, sha(secret), (ua ?? '').slice(0, 300), ip, LIFE_MS / 1000],
      );
      if (!row) continue;
      const url = `${runtime.webBaseUrl}/link?c=${code}`;
      const qrSvg = await QRCode.toString(url, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
      return { code, secret, url, expiresAt: row.expires_at, qrSvg };
    }
    throw new AppError(503, 'busy', 'Please try again.');
  }

  /** The computer asks every few seconds: has the phone said yes? */
  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('poll')
  async poll(@Body(new ZodPipe(Poll)) b: z.infer<typeof Poll>) {
    return this.db.tx(async (tx) => {
      const l = await tx.one(`SELECT * FROM device_links WHERE code = $1 FOR UPDATE`, [b.code]);
      if (!l || !sameHash(l.secret_hash, sha(b.secret))) throw notFound();
      if (l.status === 'denied') return { status: 'denied' };
      if (l.status === 'used') return { status: 'expired' };
      if (l.status === 'pending') return { status: new Date(l.expires_at) < new Date() ? 'expired' : 'pending' };
      // Approved: hand over the computer's own sign-in, once.
      const d = await tx.one(`SELECT user_id FROM linked_devices WHERE id = $1 AND revoked_at IS NULL`, [l.device_id]);
      await tx.q(`UPDATE device_links SET status = 'used' WHERE code = $1`, [b.code]);
      if (!d) return { status: 'denied' };
      return { status: 'approved', token: this.auth.issue({ sub: d.user_id, lnk: l.device_id }, '30d'), businessId: l.opens_business };
    });
  }

  /** The phone, after scanning: which computer is asking? */
  @Post('peek')
  async peek(@CurrentUser() _u: AuthUser, @Body(new ZodPipe(Peek)) b: z.infer<typeof Peek>) {
    const l = await this.db.one(`SELECT user_agent, created_at, status, expires_at FROM device_links WHERE code = $1`, [b.code]);
    if (!l || l.status !== 'pending' || new Date(l.expires_at) < new Date()) throw badRequest('code_expired', 'That code has run out. Ask the computer for a new one.');
    return { label: deviceLabel(l.user_agent), at: l.created_at };
  }

  /** The phone says yes (or "Not me"). Only for the person signed in on it, never while viewing as support. */
  @UseGuards(TenantGuard)
  @Post('approve')
  async approve(@CurrentUser() u: AuthUser, @CurrentTenant() t: Tenant, @Body(new ZodPipe(Approve)) b: z.infer<typeof Approve>, @ClientIp() ip: string) {
    if (u.impersonation) throw forbidden('Support cannot sign in a computer for the owner.');
    return this.db.tx(async (tx) => {
      const l = await tx.one(`SELECT * FROM device_links WHERE code = $1 FOR UPDATE`, [b.code]);
      if (!l || l.status !== 'pending' || new Date(l.expires_at) < new Date()) throw badRequest('code_expired', 'That code has run out. Ask the computer for a new one.');
      if (!b.allow) {
        await tx.q(`UPDATE device_links SET status = 'denied' WHERE code = $1`, [b.code]);
        return { ok: true };
      }
      const label = deviceLabel(l.user_agent);
      const d = await tx.one<{ id: string }>(`INSERT INTO linked_devices (user_id, label, user_agent) VALUES ($1, $2, $3) RETURNING id`, [u.id, label, l.user_agent]);
      await tx.q(`UPDATE device_links SET status = 'approved', device_id = $2, opens_business = $3 WHERE code = $1`, [b.code, d!.id, t.businessId]);
      await this.audit.write({ businessId: t.businessId, actorId: u.id, actorKind: 'user', action: 'auth.computer_linked', entity: 'linked_device', entityId: d!.id, after: { label }, ip });
      return { ok: true, label };
    });
  }

  /** The computers signed in from this person's phone. */
  @Get('devices')
  devices(@CurrentUser() u: AuthUser) {
    return this.db.q(
      `SELECT id, label, created_at AS "createdAt", last_seen_at AS "lastSeenAt" FROM linked_devices WHERE user_id = $1 AND revoked_at IS NULL ORDER BY last_seen_at DESC`,
      [u.id],
    );
  }

  /** Log a computer out. Its sign-in stops working within a minute. */
  @Delete('devices/:id')
  async revoke(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @ClientIp() ip: string) {
    const r = await this.db.one(`UPDATE linked_devices SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL RETURNING id`, [id, u.id]);
    if (!r) throw notFound();
    this.auth.forgetLink(id);
    await this.audit.write({ actorId: u.id, actorKind: 'user', action: 'auth.computer_logged_out', entity: 'linked_device', entityId: id, ip });
    return { ok: true };
  }
}

@Module({ controllers: [LinkController] })
export class LinkModule {}
