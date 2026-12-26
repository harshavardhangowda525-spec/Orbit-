import { Injectable } from '@nestjs/common';
import { WorkOS } from '@workos-inc/node';
import { auth, runtime } from '../config';
import { AppError, badRequest } from '../common/errors';
import { logger } from '../logger';

export const SOCIAL = { google: 'GoogleOAuth', microsoft: 'MicrosoftOAuth', apple: 'AppleOAuth' } as const;
export type Social = keyof typeof SOCIAL;

/** Who WorkOS says signed in. */
export interface WorkosPerson { id: string; email: string; emailVerified: boolean; name: string | null }
/** Signed in, or WorkOS emailed a code that has to be typed first. */
export type SignInResult = { person: WorkosPerson } | { pending: string; email: string };
interface Caller { ip?: string; userAgent?: string }

/** Every error code in a WorkOS answer, wherever its SDK put it. */
function codesOf(e: any): string[] {
  const from = [e, e?.rawData, e?.response?.data].filter(Boolean);
  // A 422 only names its codes inside the message, one per line after a tab.
  const listed = [...String(e?.message ?? '').matchAll(/\t([a-z][a-z0-9_]*)/g)].map((m) => m[1]!);
  return listed.concat(from.flatMap((x) => [x.code, x.error, ...(Array.isArray(x.errors) ? x.errors.map((i: any) => i?.code ?? i) : [])]).filter((c): c is string => typeof c === 'string'));
}
const has = (e: unknown, re: RegExp) => codesOf(e).some((c) => re.test(c));
const statusOf = (e: any): number => Number(e?.status) || 0;

export const wrongPassword = () => new AppError(401, 'wrong_password', 'That email and password do not match. Please try again.');
export const accountExists = () => new AppError(409, 'account_exists', 'An account with this email already exists. Please log in.');
const weakPassword = () => badRequest('password_weak', 'That password is too easy to guess. Please choose a stronger one.');
export const isWeakPassword = (e: unknown) => e instanceof AppError && (e.getResponse() as any)?.error?.code === 'password_weak';

/**
 * WorkOS, the sign-in service: passwords, email codes, and Google, Microsoft and
 * Apple sign-in. Only the server talks to it (with the secret key); people stay on
 * Orbit's own login page. Its answer is turned into an Orbit session by AuthService.
 */
@Injectable()
export class WorkosService {
  private client: WorkOS | null = null;
  private clientFor = '';

  private um() {
    if (!auth.workosKey || !auth.workosClientId) {
      logger.warn('Sign-in is off: set WORKOS_API_KEY and WORKOS_CLIENT_ID on orbit-api', 'Auth');
      throw new AppError(503, 'auth_not_configured', 'Sign-in is not set up on this server yet.');
    }
    const key = `${auth.workosKey}|${auth.workosClientId}|${auth.workosApi}`;
    if (!this.client || this.clientFor !== key) {
      const u = auth.workosApi ? new URL(auth.workosApi) : null;
      this.client = new WorkOS(auth.workosKey, {
        clientId: auth.workosClientId, timeout: 15_000, maxRetries: 1,
        ...(u ? { apiHostname: u.hostname, port: Number(u.port), https: u.protocol === 'https:' } : {}),
      });
      this.clientFor = key;
    }
    return this.client.userManagement;
  }

  /** Turns WorkOS's answer into a plain message. Never logs the request (it can hold a password). */
  private explain(e: unknown, doing: string): AppError {
    if (e instanceof AppError) return e;
    if (statusOf(e) === 429) return new AppError(429, 'slow_down', 'Too many tries. Please wait a minute and try again.');
    if (has(e, /password.*(strength|weak|pwned|short|length|requirement)|(weak|pwned)_password/i)) return weakPassword();
    logger.warn(`WorkOS could not ${doing}: ${statusOf(e) || (e as Error)?.name || 'no answer'} ${codesOf(e).join(', ')}`.trim(), 'Auth');
    return new AppError(502, 'auth_unavailable', 'Sign-in is not answering right now. Please try again in a minute.');
  }

  private person(u: { id: string; email: string; emailVerified: boolean; name?: string | null; firstName: string | null; lastName: string | null }): WorkosPerson {
    const name = u.name || [u.firstName, u.lastName].filter(Boolean).join(' ').trim();
    return { id: u.id, email: u.email.toLowerCase(), emailVerified: u.emailVerified === true, name: name || null };
  }

  /** WorkOS wants the email proven first: it has sent a code, and gives a token to finish with. */
  private pending(e: any, email = ''): SignInResult | null {
    if (!has(e, /^email_verification_required$/)) return null;
    const raw = e?.rawData ?? {};
    const token = e?.pendingAuthenticationToken ?? raw.pending_authentication_token;
    return token ? { pending: String(token), email: String(raw.email ?? email) } : null;
  }

  /** Where to send the browser for Google, Microsoft or Apple. The browser keeps `state` and the PKCE verifier. */
  authorizeUrl(provider: Social, state: string, codeChallenge: string): string {
    return this.um().getAuthorizationUrl({
      provider: SOCIAL[provider], redirectUri: `${runtime.webBaseUrl}/login`, state, codeChallenge, codeChallengeMethod: 'S256',
    });
  }

  async withCode(code: string, codeVerifier: string, c: Caller): Promise<SignInResult> {
    const um = this.um();
    try {
      return { person: this.person((await um.authenticateWithCode({ code, codeVerifier, ipAddress: c.ip, userAgent: c.userAgent })).user) };
    } catch (e) {
      const p = this.pending(e);
      if (p) return p;
      if (has(e, /^invalid_grant$/)) throw badRequest('sign_in_expired', 'That sign-in took too long or was already used. Please try again.');
      throw this.explain(e, 'finish a sign-in');
    }
  }

  /** Null when the email and password do not match (or there is no such person). */
  async withPassword(email: string, password: string, c: Caller): Promise<SignInResult | null> {
    const um = this.um();
    try {
      return { person: this.person((await um.authenticateWithPassword({ email, password, ipAddress: c.ip, userAgent: c.userAgent })).user) };
    } catch (e) {
      const p = this.pending(e, email);
      if (p) return p;
      if (has(e, /^(invalid_credentials|user_not_found|entity_not_found|invalid_grant)$/) || statusOf(e) === 404) return null;
      throw this.explain(e, 'check a password');
    }
  }

  async withEmailCode(pending: string, code: string, c: Caller): Promise<WorkosPerson> {
    const um = this.um();
    try {
      return this.person((await um.authenticateWithEmailVerification({ pendingAuthenticationToken: pending, code, ipAddress: c.ip, userAgent: c.userAgent })).user);
    } catch (e) {
      if (statusOf(e) >= 400 && statusOf(e) < 500 && ![401, 429].includes(statusOf(e))) throw badRequest('code_wrong', 'That code is not right or has expired. Please try again.');
      throw this.explain(e, 'check an email code');
    }
  }

  async create(email: string, password?: string): Promise<void> {
    const um = this.um();
    try {
      await um.createUser({ email, password });
    } catch (e) {
      if (statusOf(e) === 409 || has(e, /email.*(taken|not_available|exists|unavailable)|(user|email)_already/i)) throw accountExists();
      throw this.explain(e, 'create an account');
    }
  }

  /** WorkOS emails the link. Says nothing when there is no such person. */
  async sendReset(email: string): Promise<void> {
    const um = this.um();
    try {
      await um.createPasswordReset({ email });
    } catch (e) {
      if (statusOf(e) === 404 || has(e, /not_found/)) return;
      throw this.explain(e, 'send a reset link');
    }
  }

  async reset(token: string, newPassword: string): Promise<WorkosPerson> {
    const um = this.um();
    try {
      return this.person((await um.resetPassword({ token, newPassword })).user);
    } catch (e) {
      const known = this.explain(e, 'set a new password');
      if (!isWeakPassword(known) && [400, 404, 410, 422].includes(statusOf(e))) throw badRequest('link_expired', 'That link has expired or was already used. Please ask for a new one.');
      throw known;
    }
  }

  /** True once the person is gone from WorkOS. */
  async remove(id: string): Promise<boolean> {
    try {
      await this.um().deleteUser(id);
      return true;
    } catch (e) {
      if (statusOf(e) === 404) return true;
      logger.warn(`removing a deleted sign-in failed (${statusOf(e) || 'no answer'}); will retry`, 'Account');
      return false;
    }
  }
}
