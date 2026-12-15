/**
 * The admin console signs in on its own, apart from the business app: email + password,
 * then the authenticator code unless the computer was remembered (30 days).
 */
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { bootApp, signIn, api, SEED, SEED_PASSWORD, TEST_PASSWORD } from './helpers';
import { DbService } from '../src/db/db.service';
import { codeAt, stepAt } from '../src/admin/totp';

describe('Admin console sign-in', () => {
  let app: NestExpressApplication;
  let db: DbService;
  const http = () => request(app.getHttpServer());
  const login = (b: object) => http().post('/admin-auth/login').send(b);

  beforeAll(async () => {
    app = await bootApp();
    db = app.get(DbService);
  });
  afterAll(() => app.close());

  it('password, then the code once; a remembered computer needs only the password; forgetting it asks again', async () => {
    const me = await signIn(app, SEED.admin);
    await db.adminTx((tx: any) => tx.q(`UPDATE admin_users SET totp_secret = NULL, totp_enabled_at = NULL, last_totp_step = NULL WHERE user_id = $1`, [me.userId]));

    // Wrong password and an ordinary owner get the same answer.
    const wrong = await login({ email: SEED.admin, password: 'not-it-123' }).expect(401);
    const plain = await signIn(app);
    const notAdmin = await login({ email: plain.email, password: TEST_PASSWORD }).expect(401);
    expect(notAdmin.body.error.message).toBe(wrong.body.error.message);

    // First time: the setup QR code with a short-lived ticket (not a sign-in of any kind).
    const first = (await login({ email: SEED.admin, password: SEED_PASSWORD }).expect(201)).body;
    expect(first).toMatchObject({ needCode: true, setup: true });
    expect(first.qrSvg).toContain('<svg');
    expect((await api(app, first.ticket).get('/auth/me')).status).toBe(401);
    await http().post('/admin-auth/login/code').send({ ticket: first.ticket, code: '000000' }).expect(401);

    const opened = (await http().post('/admin-auth/login/code').send({ ticket: first.ticket, code: codeAt(first.secret, stepAt()), remember: true }).expect(201)).body;
    expect(opened.device).toBeTruthy();
    expect(opened.deviceDays).toBe(30);
    await http().get('/admin/overview').set('authorization', `Bearer ${opened.token}`).set('x-admin-session', opened.adminSession).expect(200);
    // The remembered-computer token is not a sign-in either.
    expect((await api(app, opened.device).get('/auth/me')).status).toBe(401);

    // Same computer: just the password.
    const again = (await login({ email: SEED.admin, password: SEED_PASSWORD, device: opened.device }).expect(201)).body;
    expect(again).toMatchObject({ needCode: false, role: 'owner' });
    await http().get('/admin/overview').set('authorization', `Bearer ${again.token}`).set('x-admin-session', again.adminSession).expect(200);
    // A remembered computer never stands in for the password.
    await login({ email: SEED.admin, password: 'not-it-123', device: opened.device }).expect(401);

    // Another computer (no device): the code, no QR this time.
    const other = (await login({ email: SEED.admin, password: SEED_PASSWORD }).expect(201)).body;
    expect(other).toMatchObject({ needCode: true, setup: false });
    expect(other.secret).toBeUndefined();

    // Someone else's remembered computer does not work for this account.
    const stranger = (await login({ email: plain.email, password: TEST_PASSWORD, device: opened.device })).status;
    expect(stranger).toBe(401);

    // Forget the computer: the code is asked again.
    await http().post('/admin-auth/forget').send({ device: opened.device }).expect(201);
    expect((await login({ email: SEED.admin, password: SEED_PASSWORD, device: opened.device }).expect(201)).body.needCode).toBe(true);

    const audit: any[] = await db.adminTx((tx: any) => tx.q(`SELECT action FROM audit_log WHERE actor_id = $1 AND action LIKE 'admin.%' ORDER BY at DESC LIMIT 10`, [me.userId]));
    expect(audit.map((a: any) => a.action)).toEqual(expect.arrayContaining(['admin.device_forgotten', 'admin.login', 'admin.2fa_enabled', 'admin.login_failed']));
  });
});
