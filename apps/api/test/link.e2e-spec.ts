/**
 * Open Orbit on a computer from the phone: code, approve, the computer signs in,
 * and logging it out from the phone ends that sign-in.
 */
import request from 'supertest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AuthService } from '../src/auth/auth.service';
import { api, bootApp, onboard, signIn } from './helpers';

describe('Use on computer', () => {
  let app: NestExpressApplication;
  let B: Awaited<ReturnType<typeof onboard>>;
  const raw = () => request(app.getHttpServer());
  const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

  beforeAll(async () => {
    app = await bootApp();
    B = await onboard(app, 'salon', 'Link Salon');
  });
  afterAll(() => app.close());

  it('a computer gets a code, the phone approves, and the computer signs in as the owner', async () => {
    const s = (await raw().post('/link/start').set('user-agent', UA).expect(201)).body;
    expect(s.code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    expect(s.url).toContain(`/link?c=${s.code}`);
    expect(s.qrSvg).toContain('<svg');
    expect((await raw().post('/link/poll').send({ code: s.code, secret: s.secret }).expect(201)).body.status).toBe('pending');
    // A wrong secret learns nothing.
    await raw().post('/link/poll').send({ code: s.code, secret: 'x'.repeat(32) }).expect(404);
    // Only a signed-in person can see which computer is asking.
    await raw().post('/link/peek').send({ code: s.code }).expect(401);
    expect((await B.api.post('/link/peek', { code: s.code }).expect(201)).body.label).toBe('Chrome on Windows');
    await B.api.post('/link/approve', { code: s.code, allow: true }).expect(201);

    const done = (await raw().post('/link/poll').send({ code: s.code, secret: s.secret }).expect(201)).body;
    expect(done.status).toBe('approved');
    expect(done.businessId).toBe(B.businessId);
    // The token is handed over once only.
    expect((await raw().post('/link/poll').send({ code: s.code, secret: s.secret }).expect(201)).body.status).toBe('expired');

    const pc = api(app, done.token, B.businessId);
    const me = (await pc.get('/auth/me').expect(200)).body;
    expect(me.user.id).toBe(B.owner.userId);
    await pc.get('/bridge').expect(200);

    // The phone lists it and can log it out; the computer's sign-in then stops working.
    const list = (await B.api.get('/link/devices').expect(200)).body;
    expect(list).toHaveLength(1);
    expect(list[0].label).toBe('Chrome on Windows');
    // Someone else can't log out this owner's computer.
    const other = await signIn(app);
    await api(app, other.token).delete(`/link/devices/${list[0].id}`).expect(404);
    await B.api.delete(`/link/devices/${list[0].id}`).expect(200);
    await pc.get('/auth/me').expect(401);
    expect((await B.api.get('/link/devices').expect(200)).body).toHaveLength(0);
  });

  it('"Not me" turns the computer away, and a used or unknown code cannot be approved', async () => {
    const s = (await raw().post('/link/start').expect(201)).body;
    await B.api.post('/link/approve', { code: s.code, allow: false }).expect(201);
    expect((await raw().post('/link/poll').send({ code: s.code, secret: s.secret }).expect(201)).body.status).toBe('denied');
    await B.api.post('/link/approve', { code: s.code, allow: true }).expect(400);
    await B.api.post('/link/approve', { code: 'ZZZZZZ', allow: true }).expect(400);
  });

  it('a revoked computer stays out even within the one-minute check window', async () => {
    const s = (await raw().post('/link/start').expect(201)).body;
    await B.api.post('/link/approve', { code: s.code, allow: true }).expect(201);
    const { token } = (await raw().post('/link/poll').send({ code: s.code, secret: s.secret }).expect(201)).body;
    await api(app, token).get('/auth/me').expect(200); // now cached as active
    const [d] = (await B.api.get('/link/devices').expect(200)).body;
    await B.api.delete(`/link/devices/${d.id}`).expect(200);
    await api(app, token).get('/auth/me').expect(401);
    expect(app.get(AuthService)).toBeDefined();
  });
});
