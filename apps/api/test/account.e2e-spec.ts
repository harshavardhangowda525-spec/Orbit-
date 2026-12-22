/** Deleting your own account: stops billing first, removes everything, and leaves other businesses alone. */
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DbService } from '../src/db/db.service';
import { AccountService } from '../src/account/account.service';
import { AuthService } from '../src/auth/auth.service';
import { api, bootApp, onboard, signIn, SEED, upgrade } from './helpers';

const realFetch = global.fetch;

describe('Delete my account', () => {
  let app: NestExpressApplication;
  let db: DbService;
  let calls: string[] = [];
  let rzpDown = false;
  let authDown = false;
  beforeAll(async () => {
    app = await bootApp();
    db = app.get(DbService);
    global.fetch = (async (input: any, init: any = {}) => {
      const url = String(input);
      if (url.includes('api.razorpay.com')) {
        calls.push(`${init.method} ${url.split('/v1')[1]}`);
        return rzpDown ? new Response('{}', { status: 503 }) : new Response(JSON.stringify({ status: 'cancelled' }));
      }
      if (url.includes('testref.supabase.co')) {
        calls.push(`${init.method} ${new URL(url).pathname}`);
        return new Response('{}', { status: authDown ? 500 : 200 });
      }
      return realFetch(input, init);
    }) as typeof fetch;
  });
  afterEach(() => { calls = []; rzpDown = false; authDown = false; });
  afterAll(async () => {
    global.fetch = realFetch;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    await app.close();
  });
  const admin = <T = any>(sql: string, p: unknown[] = []) => db.adminTx((tx) => tx.one<any>(sql, p)) as Promise<T>;

  it('stops the paid plan, then removes the business, its customers and the person', async () => {
    const s = await onboard(app, 'salon', 'Goes Away Salon');
    const other = await onboard(app, 'salon', 'Stays Salon');
    await upgrade(app, s.businessId);
    await db.withTenant(s.businessId, async (tx) => {
      const c = await tx.one(`INSERT INTO customers (name, phone) VALUES ('Ravi', '+919800000001') RETURNING id`);
      await tx.q(`INSERT INTO invoices (customer_id, status, number, total) VALUES ($1, 'sent', 'INV-1', 500)`, [c.id]);
      await tx.q(`INSERT INTO subscriptions (plan_code, provider_subscription_id, status) VALUES ('pro', 'sub_del1', 'active')`);
    });
    // The person also works at someone else's business: they leave it, it stays.
    await db.q(`INSERT INTO memberships (business_id, user_id, role, status) VALUES ($1, $2, 'staff', 'active')`, [other.businessId, s.owner.userId]);
    const me = api(app, s.owner.token);

    const p = await me.get('/account/delete-preview').expect(200);
    expect(p.body.deletes).toEqual([{ id: s.businessId, name: 'Goes Away Salon', paid: true, team: 0 }]);
    expect(p.body.leaves).toEqual([{ id: other.businessId, name: 'Stays Salon' }]);
    const file = await me.get('/account/export').expect(200);
    expect(file.body.businesses).toHaveLength(1);
    expect(file.body.businesses[0].customers.map((c: any) => c.name)).toContain('Ravi');

    await me.post('/account/delete', {}).expect(400);
    rzpDown = true;
    const refused = await me.post('/account/delete', { confirm: true }).expect(502);
    expect(refused.body.message ?? refused.body.error?.message).toMatch(/nothing was deleted/);
    expect(await admin(`SELECT 1 FROM businesses WHERE id = $1`, [s.businessId])).toBeTruthy();

    rzpDown = false;
    calls = [];
    await me.post('/account/delete', { confirm: true }).expect(201);
    expect(calls).toEqual(['POST /subscriptions/sub_del1/cancel']);
    for (const [t, col, id] of [['businesses', 'id', s.businessId], ['customers', 'business_id', s.businessId], ['invoices', 'business_id', s.businessId], ['users', 'id', s.owner.userId], ['memberships', 'user_id', s.owner.userId], ['audit_log', 'actor_id', s.owner.userId]] as const) {
      expect([t, (await admin(`SELECT count(*)::int AS n FROM ${t} WHERE ${col} = $1`, [id])).n]).toEqual([t, 0]);
    }
    expect(await admin(`SELECT 1 FROM businesses WHERE id = $1`, [other.businessId])).toBeTruthy();
    await me.get('/auth/me').expect(401);
    await other.api.get('/bridge').expect(200);
  });

  it('leaves a business that has another owner', async () => {
    const s = await onboard(app, 'salon', 'Two Owners');
    const second = await signIn(app);
    await db.q(`INSERT INTO memberships (business_id, user_id, role, status) VALUES ($1, $2, 'owner', 'active')`, [s.businessId, second.userId]);
    await api(app, s.owner.token).post('/account/delete', { confirm: true }).expect(201);
    await api(app, second.token, s.businessId).get('/bridge').expect(200);
  });

  it('an admin console account is refused', async () => {
    const a = await signIn(app, SEED.admin);
    await api(app, a.token).post('/account/delete', { confirm: true }).expect(409);
  });

  it('removes the Supabase sign-in, retrying when it fails, and old tokens cannot bring the account back', async () => {
    process.env.SUPABASE_URL = 'https://testref.supabase.co';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key';
    const uid = '7b0c9a52-6f0e-4c55-9d0b-0a6a3c1f9e11';
    const o = await signIn(app);
    await db.q(`UPDATE users SET supabase_uid = $2 WHERE id = $1`, [o.userId, uid]);
    authDown = true;
    await api(app, o.token).post('/account/delete', { confirm: true }).expect(201);
    expect((await admin(`SELECT removed_at FROM deleted_logins WHERE supabase_uid = $1`, [uid])).removed_at).toBeNull();
    const claims = { sub: uid, email: o.email, phone: null, name: null, verified: true, issuedAt: Math.floor(Date.now() / 1000) - 60 };
    await expect(app.get(AuthService).userForSupabase(claims)).rejects.toMatchObject({ response: { error: { code: 'account_deleted' } } });
    authDown = false;
    calls = [];
    await app.get(AccountService).removeLogins();
    expect(calls).toEqual([`DELETE /auth/v1/admin/users/${uid}`]);
    expect((await admin(`SELECT removed_at FROM deleted_logins WHERE supabase_uid = $1`, [uid])).removed_at).not.toBeNull();
  });

  it('the audit log still cannot be rewritten', async () => {
    await expect(admin(`UPDATE audit_log SET action = 'x' WHERE id = (SELECT id FROM audit_log LIMIT 1)`)).rejects.toThrow(/append-only/);
    await expect(admin(`UPDATE audit_log SET after = '{"a":1}', actor_id = NULL WHERE id = (SELECT id FROM audit_log WHERE actor_id IS NOT NULL LIMIT 1)`)).rejects.toThrow(/append-only/);
  });
});
