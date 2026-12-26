/** Sign-in through WorkOS: Google/Microsoft/Apple, email + password, codes, resets, and moving old accounts over. */
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createHash, randomBytes } from 'node:crypto';
import { DbService } from '../src/db/db.service';
import { AuthService } from '../src/auth/auth.service';
import { api, bootApp, newEmail, onboard, signIn, TEST_PASSWORD } from './helpers';
import { FakeWorkos } from './workos-fake';

const GOOD = 'mango-train-river-42';

describe('sign-in with WorkOS', () => {
  let app: NestExpressApplication;
  const wos = new FakeWorkos();
  const post = (path: string, body: object) => request(app.getHttpServer()).post(path).send(body);
  const pkce = () => {
    const verifier = randomBytes(32).toString('base64url');
    return { verifier, challenge: createHash('sha256').update(verifier).digest('base64url'), state: randomBytes(16).toString('base64url') };
  };
  const row = (email: string) => app.get(DbService).one(`SELECT * FROM users WHERE email = $1`, [email]);
  const social = async (email: string, verified = true, first?: string) => {
    const k = pkce();
    return post('/auth/social/finish', { code: wos.allow(email, k.challenge, verified, first), verifier: k.verifier });
  };
  const me = (token: string) => request(app.getHttpServer()).get('/auth/me').set('authorization', `Bearer ${token}`);
  const hosted = () => { process.env.AUTH_PROVIDER = 'workos'; };
  const own = () => { process.env.AUTH_PROVIDER = 'orbit'; };

  beforeAll(async () => {
    await wos.start();
    process.env.WORKOS_API_URL = wos.url;
    process.env.WORKOS_API_KEY = 'sk_test_fake';
    process.env.WORKOS_CLIENT_ID = 'client_fake';
    app = await bootApp();
    hosted();
  });
  afterAll(async () => {
    own();
    for (const k of ['WORKOS_API_URL', 'WORKOS_API_KEY', 'WORKOS_CLIENT_ID']) delete process.env[k];
    await app.close();
    await wos.stop();
  });

  it('sends each button to its own provider, back to the login page, with PKCE', async () => {
    for (const [name, provider] of [['google', 'GoogleOAuth'], ['microsoft', 'MicrosoftOAuth'], ['apple', 'AppleOAuth']]) {
      const k = pkce();
      const u = new URL((await post('/auth/social/start', { provider: name, state: k.state, challenge: k.challenge }).expect(201)).body.url);
      expect(Object.fromEntries(u.searchParams)).toMatchObject({ provider, client_id: 'client_fake', state: k.state, code_challenge: k.challenge, code_challenge_method: 'S256', response_type: 'code' });
      expect(u.searchParams.get('redirect_uri')).toMatch(/\/login$/);
      expect(u.toString()).not.toContain('sk_test_fake');
    }
    await post('/auth/social/start', { provider: 'github', state: pkce().state, challenge: pkce().challenge }).expect(400);
  });

  it('a new person signs in with Google; again is the same person', async () => {
    const r = (await social('new.owner@example.com', true, 'Asha')).body;
    expect(r).toMatchObject({ isNew: true, user: { email: 'new.owner@example.com', name: 'Asha' } });
    const m = (await me(r.token).expect(200)).body;
    expect(m.businesses).toEqual([]);
    const again = (await social('new.owner@example.com')).body;
    expect(again).toMatchObject({ isNew: false, user: { id: m.user.id } });
  });

  it('a stolen or used code is worthless without the browser that asked for it', async () => {
    const k = pkce();
    const code = wos.allow('victim@example.com', k.challenge);
    expect((await post('/auth/social/finish', { code, verifier: pkce().verifier }).expect(400)).body.error.code).toBe('sign_in_expired');
    await post('/auth/social/finish', { code, verifier: k.verifier }).expect(400);
  });

  it('an existing owner keeps their businesses, only once the email is proven', async () => {
    own();
    const s = await onboard(app, 'salon', 'Kept Salon');
    hosted();
    const r = await social(s.owner.email, false);
    expect(r.body.token).toBeUndefined();
    expect(r.body.verify.email).toBe(s.owner.email);
    expect((await row(s.owner.email)).workos_id).toBeNull();
    await post('/auth/verify-email', { pending: r.body.verify.pending, code: '000000' }).expect(400);
    const ok = (await post('/auth/verify-email', { pending: r.body.verify.pending, code: wos.lastCode(s.owner.email) }).expect(201)).body;
    expect(ok.user.id).toBe(s.owner.userId);
    expect((await me(ok.token)).body.businesses.map((b: any) => b.id)).toEqual([s.businessId]);
    await api(app, ok.token, s.businessId).get('/bridge').expect(200);
  });

  it('never accepts an unproven email, even if WorkOS were set to allow it', async () => {
    await expect(app.get(AuthService).userForWorkos({ id: 'user_x', email: 'admin@orbit.test', emailVerified: false, name: null })).rejects.toMatchObject({ response: { error: { code: 'email_not_verified' } } });
  });

  it('sign up with a password: a code to the inbox, then in; wrong passwords and doubles are refused', async () => {
    const email = newEmail();
    expect((await post('/auth/signup', { email, password: 'password123' }).expect(400)).body.error.code).toBe('password_weak');
    const v = (await post('/auth/signup', { email, password: GOOD }).expect(201)).body.verify;
    expect(await row(email)).toBeFalsy();
    const r = (await post('/auth/verify-email', { pending: v.pending, code: wos.lastCode(email) }).expect(201)).body;
    expect(r.isNew).toBe(true);
    expect((await post('/auth/login', { email, password: 'nope-nope-nope' }).expect(401)).body.error.code).toBe('wrong_password');
    expect((await post('/auth/login', { email: email.toUpperCase(), password: GOOD }).expect(201)).body.user.id).toBe(r.user.id);
    await post('/auth/signup', { email, password: GOOD }).expect(409);
    expect((await row(email)).password_hash).toBeNull();
  });

  it('left before typing the code: logging in sends a new one', async () => {
    const email = newEmail();
    await post('/auth/signup', { email, password: GOOD }).expect(201);
    await post('/auth/signup', { email, password: GOOD }).expect(409);
    const v = (await post('/auth/login', { email, password: GOOD }).expect(201)).body.verify;
    await post('/auth/verify-email', { pending: v.pending, code: wos.lastCode(email) }).expect(201);
  });

  it("an old Orbit password still works: checked once, moved to WorkOS, and the email is proven", async () => {
    own();
    const old = await signIn(app, newEmail(), GOOD);
    const weak = await signIn(app, newEmail(), TEST_PASSWORD);
    hosted();
    await post('/auth/login', { email: old.email, password: 'not-the-password' }).expect(401);
    expect(wos.by(old.email)).toBeUndefined();
    const v = (await post('/auth/login', { email: old.email, password: GOOD }).expect(201)).body.verify;
    const r = (await post('/auth/verify-email', { pending: v.pending, code: wos.lastCode(old.email) }).expect(201)).body;
    expect(r.user.id).toBe(old.userId);
    expect((await post('/auth/login', { email: old.email, password: GOOD }).expect(201)).body.token).toBeTruthy();
    // An old password WorkOS finds too weak: a link to set a new one.
    expect((await post('/auth/login', { email: weak.email, password: TEST_PASSWORD }).expect(409)).body.error.code).toBe('password_upgrade');
    const set = (await post('/auth/reset', { token: wos.lastToken(weak.email), password: GOOD }).expect(201)).body;
    expect(set.user.id).toBe(weak.userId);
  });

  it('forgot password: same answer for strangers; one use; ends sessions opened before', async () => {
    const email = newEmail();
    expect((await post('/auth/forgot', { email: 'stranger@example.com' }).expect(201)).body).toEqual({ ok: true });
    const first = (await social(email)).body;
    await me(first.token).expect(200);
    await post('/auth/forgot', { email }).expect(201);
    const token = wos.lastToken(email);
    await new Promise((r) => setTimeout(r, 1100));
    expect((await post('/auth/reset', { token, password: 'password123' }).expect(400)).body.error.code).toBe('password_weak');
    const r = (await post('/auth/reset', { token, password: GOOD }).expect(201)).body;
    await me(r.token).expect(200);
    await me(first.token).expect(401);
    expect((await post('/auth/reset', { token, password: GOOD }).expect(400)).body.error.code).toBe('link_expired');
  });

  it('says so plainly when WorkOS is down or not set up, and never opens the old door', async () => {
    wos.down = true;
    expect((await post('/auth/login', { email: 'a@example.com', password: GOOD }).expect(502)).body.error.code).toBe('auth_unavailable');
    wos.down = false;
    await post('/auth/google', { idToken: 'abcdefghijk' }).expect(404);
    process.env.AUTH_PROVIDER = 'supabase'; // a site whose settings were not changed yet
    delete process.env.WORKOS_API_KEY;
    expect((await post('/auth/signup', { email: newEmail(), password: GOOD }).expect(503)).body.error.code).toBe('auth_not_configured');
    process.env.WORKOS_API_KEY = 'sk_test_fake';
    hosted();
  });

  it("Supabase tokens no longer open anything", async () => {
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    await me(`${part({ alg: 'HS256' })}.${part({ iss: 'https://x.supabase.co/auth/v1', sub: 'x', role: 'authenticated' })}.abc`).expect(401);
  });
});
