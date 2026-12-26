import { Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { TERMS_VERSION } from '@orbit/shared';
import { auth } from '../config';
import { DbService } from '../db/db.service';
import { AppError, badRequest } from '../common/errors';
import { AuditService } from '../audit/audit.service';
import { checkPassword, hashPassword, PASSWORD_MAX, PASSWORD_MIN } from './password';
import { GOOGLE_VERIFIER, type GoogleVerifier } from './google';
import type { JwtPayload } from './types';
import { accountExists, isWeakPassword, wrongPassword, WorkosService, type SignInResult, type Social, type WorkosPerson } from './workos';

interface Caller { ip?: string; userAgent?: string }

export const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s) && s.length <= 254;

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DbService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
    private readonly workos: WorkosService,
    @Inject(GOOGLE_VERIFIER) private readonly google: GoogleVerifier,
  ) {}

  private normEmail(raw: string) {
    const email = raw.trim().toLowerCase();
    if (!isEmail(email)) throw badRequest('invalid_email', 'That email address does not look right. Please check it.');
    return email;
  }

  private checkLength(password: string) {
    if (password.length < PASSWORD_MIN) throw badRequest('password_short', `Your password needs at least ${PASSWORD_MIN} characters.`);
    if (password.length > PASSWORD_MAX) throw badRequest('password_long', `Your password can have at most ${PASSWORD_MAX} characters.`);
  }

  /** Orbit's own sign-up (local development; hosted sites use WorkOS). */
  async signUp(rawEmail: string, password: string, ip?: string) {
    const email = this.normEmail(rawEmail);
    this.checkLength(password);
    const exists = await this.db.one(`SELECT 1 FROM users WHERE email = $1`, [email]);
    if (exists) throw accountExists();
    const user = await this.db.one(
      `INSERT INTO users (email, password_hash, auth_providers, is_platform_admin, last_login_at) VALUES ($1, $2, '[{"provider":"password"}]', $3, now()) RETURNING *`,
      [email, await hashPassword(password), auth.adminEmails.includes(email)],
    );
    await this.audit.write({ actorId: user.id, action: 'auth.sign_up', entity: 'user', entityId: user.id, after: { method: 'password' }, ip });
    return { token: this.issue({ sub: user.id }), user: publicUser(user), isNew: true };
  }

  async logIn(rawEmail: string, password: string, ip?: string) {
    const email = this.normEmail(rawEmail);
    const row = await this.db.one<{ id: string; password_hash: string | null }>(`SELECT id, password_hash FROM users WHERE email = $1`, [email]);
    if (!(await checkPassword(password, row?.password_hash))) {
      throw wrongPassword();
    }
    const user = await this.db.one(`UPDATE users SET last_login_at = now(), is_platform_admin = is_platform_admin OR $2 WHERE id = $1 RETURNING *`, [row!.id, auth.adminEmails.includes(email)]);
    await this.audit.write({ actorId: user.id, action: 'auth.sign_in', entity: 'user', entityId: user.id, after: { method: 'password' }, ip });
    return { token: this.issue({ sub: user.id }), user: publicUser(user), isNew: false };
  }

  async signInWithGoogle(idToken: string, ip?: string) {
    const g = await this.google.verify(idToken);
    let user = await this.db.one(`SELECT * FROM users WHERE google_sub = $1 OR email = $2 ORDER BY (google_sub = $1) DESC LIMIT 1`, [g.sub, g.email]);
    const isNew = !user;
    if (user) {
      user = await this.db.one(
        `UPDATE users SET google_sub = $2, last_login_at = now(), name = COALESCE(name, $3),
           auth_providers = CASE WHEN auth_providers @> '[{"provider":"google"}]' THEN auth_providers
                                 ELSE auth_providers || '[{"provider":"google"}]' END
         WHERE id = $1 RETURNING *`,
        [user.id, g.sub, g.name ?? null],
      );
    } else {
      user = await this.db.one(
        `INSERT INTO users (email, name, google_sub, auth_providers, last_login_at)
         VALUES ($1, $2, $3, '[{"provider":"google"}]', now()) RETURNING *`,
        [g.email, g.name ?? null, g.sub],
      );
    }
    await this.audit.write({ actorId: user.id, action: 'auth.sign_in', entity: 'user', entityId: user.id, after: { method: 'google' }, ip });
    return { token: this.issue({ sub: user.id }), user: publicUser(user), isNew };
  }

  // ---------- WorkOS (hosted sites) ----------

  /** An Orbit session for someone WorkOS signed in, or the token to finish with once they type the emailed code. */
  private async finish(r: SignInResult, method: string, c: Caller) {
    if ('pending' in r) return { verify: { pending: r.pending, email: r.email } };
    return this.sessionFor(r.person, method, c.ip);
  }

  private async sessionFor(p: WorkosPerson, method: string, ip?: string) {
    const { user, isNew } = await this.userForWorkos(p);
    await this.audit.write({ actorId: user.id, action: isNew ? 'auth.sign_up' : 'auth.sign_in', entity: 'user', entityId: user.id, after: { method }, ip });
    return { token: this.issue({ sub: user.id }), user: publicUser(user), isNew };
  }

  /**
   * The Orbit user for a WorkOS person: by WorkOS id, then by email (so people who
   * already have an account keep their businesses), otherwise a new one. Nobody gets
   * in, or takes over an account, with an email they have not proven is theirs.
   */
  async userForWorkos(p: WorkosPerson): Promise<{ user: any; isNew: boolean }> {
    if (!p.emailVerified) throw new AppError(403, 'email_not_verified', 'Please confirm your email first. Check your inbox for the code.');
    const isAdmin = auth.adminEmails.includes(p.email);
    const linked = await this.db.one(
      `UPDATE users SET last_login_at = now(), name = COALESCE(name, $2) WHERE workos_id = $1 RETURNING *`, [p.id, p.name]);
    if (linked) return { user: linked, isNew: false };
    // The same email with another WorkOS id: that sign-in was removed at WorkOS and made again. The email is proven, so it follows.
    const existing = await this.db.one(
      `UPDATE users SET workos_id = $2, name = COALESCE(name, $3), is_platform_admin = is_platform_admin OR $4, last_login_at = now(),
         auth_providers = CASE WHEN auth_providers @> '[{"provider":"workos"}]' THEN auth_providers ELSE auth_providers || '[{"provider":"workos"}]' END
       WHERE email = $1 RETURNING *`,
      [p.email, p.id, p.name, isAdmin],
    );
    if (existing) return { user: existing, isNew: false };
    const user = await this.db.one(
      `INSERT INTO users (workos_id, email, name, is_platform_admin, auth_providers, last_login_at)
       VALUES ($1, $2, $3, $4, '[{"provider":"workos"}]', now())
       ON CONFLICT (workos_id) DO UPDATE SET last_login_at = now() RETURNING *`,
      [p.id, p.email, p.name, isAdmin],
    );
    return { user, isNew: true };
  }

  socialUrl(provider: Social, state: string, challenge: string) {
    return { url: this.workos.authorizeUrl(provider, state, challenge) };
  }

  async socialFinish(code: string, verifier: string, c: Caller) {
    return this.finish(await this.workos.withCode(code, verifier, c), 'social', c);
  }

  async hostedSignUp(rawEmail: string, password: string, c: Caller) {
    const email = this.normEmail(rawEmail);
    this.checkLength(password);
    // Someone from before WorkOS logs in instead, which moves their password over.
    if (await this.db.one(`SELECT 1 FROM users WHERE email = $1`, [email])) throw accountExists();
    await this.workos.create(email, password);
    const r = await this.workos.withPassword(email, password, c);
    if (!r) throw wrongPassword();
    return this.finish(r, 'password', c);
  }

  async hostedLogIn(rawEmail: string, password: string, c: Caller) {
    const email = this.normEmail(rawEmail);
    const r = await this.workos.withPassword(email, password, c);
    if (r) return this.finish(r, 'password', c);
    // Not known to WorkOS yet: an account from before the move, checked against Orbit's own record and then moved over.
    const old = await this.db.one<{ workos_id: string | null; password_hash: string | null }>(`SELECT workos_id, password_hash FROM users WHERE email = $1`, [email]);
    const right = await checkPassword(password, old?.workos_id ? null : old?.password_hash);
    if (!right) throw wrongPassword();
    try {
      await this.workos.create(email, password);
    } catch (e) {
      if (!isWeakPassword(e)) throw wrongPassword();
      await this.workos.create(email);
      await this.workos.sendReset(email);
      throw new AppError(409, 'password_upgrade', 'Your old password is too easy to guess. We emailed you a link to set a new one.');
    }
    const moved = await this.workos.withPassword(email, password, c);
    if (!moved) throw wrongPassword();
    return this.finish(moved, 'password', c);
  }

  async verifyEmail(pending: string, code: string, c: Caller) {
    return this.sessionFor(await this.workos.withEmailCode(pending, code, c), 'email_code', c.ip);
  }

  async forgot(rawEmail: string) {
    const email = this.normEmail(rawEmail);
    // An account from before the move has no WorkOS sign-in to reset yet.
    if (await this.db.one(`SELECT 1 FROM users WHERE email = $1 AND workos_id IS NULL`, [email])) {
      await this.workos.create(email).catch((e) => { if (!(e instanceof AppError && e.getStatus() === 409)) throw e; });
    }
    await this.workos.sendReset(email);
    return { ok: true };
  }

  /** A new password also ends every session opened before it. */
  async resetPassword(token: string, password: string, c: Caller) {
    this.checkLength(password);
    const p = await this.workos.reset(token, password);
    await this.db.q(`UPDATE users SET sessions_after = date_trunc('second', now()) WHERE workos_id = $1 OR email = $2`, [p.id, p.email]);
    this.sessions.clear();
    const r = await this.workos.withPassword(p.email, password, c);
    if (!r) throw wrongPassword();
    return this.finish(r, 'reset', c);
  }

  private sessions = new Map<string, { after: number; at: number }>();
  /** Was this session opened after the last password reset? Looked up at most once a minute per person. */
  async sessionCounts(userId: string, issuedAt: number): Promise<boolean> {
    let hit = this.sessions.get(userId);
    if (!hit || Date.now() - hit.at > 60_000) {
      const u = await this.db.one<{ after: Date | null }>(`SELECT sessions_after AS after FROM users WHERE id = $1`, [userId]);
      hit = { after: u?.after ? u.after.getTime() / 1000 : 0, at: Date.now() };
      if (this.sessions.size > 5000) this.sessions.clear();
      this.sessions.set(userId, hit);
    }
    return issuedAt >= hit.after;
  }

  /** People who deleted their account: their open sign-ins stop at once. */
  private readonly deleted = new Set<string>();
  forgetUser(id: string) {
    this.deleted.add(id);
  }
  isDeleted(id: string) {
    return this.deleted.has(id);
  }

  private links = new Map<string, number>();
  /** Is this linked computer still allowed (not logged out from the phone)? Checked at most once a minute. */
  async linkActive(id: string, userId: string): Promise<boolean> {
    const at = this.links.get(id);
    if (at && Date.now() - at < 60_000) return true;
    const r = await this.db.one(`UPDATE linked_devices SET last_seen_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL RETURNING id`, [id, userId]);
    if (!r) {
      this.links.delete(id);
      return false;
    }
    if (this.links.size > 5000) this.links.clear();
    this.links.set(id, Date.now());
    return true;
  }
  forgetLink(id: string) {
    this.links.delete(id);
  }

  issue(payload: JwtPayload, expiresIn: string | number = '30d') {
    return this.jwt.sign(payload, { expiresIn: expiresIn as any });
  }

  async me(userId: string) {
    const user = await this.db.one(`SELECT * FROM users WHERE id = $1`, [userId]);
    if (!user) throw new AppError(401, 'unauthorized', 'Please sign in again.');
    const businesses = await this.db.q(
      `SELECT b.id, b.name, b.slug, b.type, b.status, b.onboarding_step, b.default_language, m.role
       FROM memberships m JOIN businesses b ON b.id = m.business_id
       WHERE m.user_id = $1 AND m.status = 'active' ORDER BY m.created_at`,
      [userId],
    );
    return { user: publicUser(user), businesses };
  }

  /** Records that the owner agreed to the current Terms (append-only history + latest on the user). */
  async acceptTerms(userId: string, a: { version: string; customerConsent: boolean; aiAcknowledged: boolean; marketing: boolean; ip?: string; userAgent?: string }) {
    if (a.version !== TERMS_VERSION) throw new AppError(409, 'terms_outdated', 'The Terms have changed. Please read the new version.');
    if (!a.customerConsent || !a.aiAcknowledged) throw new AppError(400, 'terms_incomplete', 'Please tick the three boxes to continue.');
    await this.db.one(
      `INSERT INTO terms_acceptances (user_id, version, customer_consent, ai_acknowledged, marketing_opt_in, ip, user_agent) VALUES ($1, $2, true, true, $3, $4, $5) RETURNING id`,
      [userId, a.version, a.marketing, a.ip ?? null, (a.userAgent ?? '').slice(0, 300) || null],
    );
    const user = await this.db.one(
      `UPDATE users SET terms_version = $2, terms_accepted_at = now(), marketing_opt_in = $3 WHERE id = $1 RETURNING *`,
      [userId, a.version, a.marketing],
    );
    return publicUser(user);
  }

  async updateMe(userId: string, patch: { name?: string; language?: string }) {
    const user = await this.db.one(
      `UPDATE users SET name = COALESCE($2, name), language = COALESCE($3, language) WHERE id = $1 RETURNING *`,
      [userId, patch.name ?? null, patch.language ?? null],
    );
    return publicUser(user);
  }
}

export function publicUser(u: any) {
  return {
    id: u.id, phone: u.phone, email: u.email, name: u.name, language: u.language, isPlatformAdmin: u.is_platform_admin,
    termsVersion: u.terms_version ?? null, termsAcceptedAt: u.terms_accepted_at ?? null,
  };
}
