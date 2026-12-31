import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { NestExpressApplication } from '@nestjs/platform-express';
import WebSocket from 'ws';
import { api, bootApp, onboard, signIn } from './helpers';
import { DbService } from '../src/db/db.service';
import { attachWebSockets } from '../src/realtime/ws.gateway';
import { RealtimeService } from '../src/realtime/realtime.service';

/** Every GET address in the API, read from the controllers, so a new one is covered the day it is written. */
function getRoutes(dir = join(__dirname, '../src')): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return getRoutes(p);
    if (!p.endsWith('.ts')) return [];
    let base = '';
    return readFileSync(p, 'utf8').split('\n').flatMap((l) => {
      const c = l.match(/@Controller\((?:'([^']*)')?\)/);
      if (c) base = c[1] ?? '';
      const g = l.match(/^\s*@Get\((?:'([^']*)')?/);
      return g ? ['/' + [base, g[1]].filter(Boolean).join('/')] : [];
    });
  });
}

describe('What a staff login can reach', () => {
  let app: NestExpressApplication;
  let shop: any;
  let staff: any;
  let token: string;
  beforeAll(async () => {
    app = await bootApp();
    shop = await onboard(app, 'salon', 'Staff Access Salon');
    const u = await signIn(app);
    await app.get(DbService).adminTx((tx: any) => tx.q(`INSERT INTO memberships (user_id, business_id, role) VALUES ($1, $2, 'staff')`, [u.userId, shop.businessId]));
    staff = api(app, u.token, shop.businessId);
    token = u.token;
    await shop.api.post('/customers', { name: 'Private Person', phone: '9845012399' }).expect(201);
  });
  afterAll(() => app.close());

  it('staff keep their own day, alerts and adding a bill', async () => {
    await staff.get('/team/day').expect(200);
    await staff.get('/push/settings').expect(200);
    await staff.post('/khata/bills', { vendorName: 'Milk', billDate: new Date().toISOString().slice(0, 10), category: 'food', total: 60 }).expect(201);
  });

  it('staff cannot read customers, chats, bookings of others, invoices or the plan; the owner can', async () => {
    for (const p of ['/customers', '/conversations', '/bookings', '/inbox', '/ledger/invoices', '/ledger/summary', '/billing', '/bridge', '/knowledge', '/powers']) {
      expect([p, (await staff.get(p)).status]).toEqual([p, 403]);
      expect([p, (await shop.api.get(p)).status]).toEqual([p, 200]);
    }
    await staff.post('/customers', { name: 'X', phone: '9845012398' }).expect(403);
  });

  it('no address in the whole API answers a staff login with business data unless it is on the short list', async () => {
    const own = /^\/(team\/day|push\/|link\/|auth\/|me$|health|status|public|join|account|onboarding\/types|onboarding\/business|khata\/categories|\?*$|teach\/)/;
    const open: string[] = [];
    const routes = [...new Set(getRoutes())];
    expect(routes.length).toBeGreaterThan(80);
    for (const r of routes) {
      if (own.test(r)) continue;
      const res = await staff.get(r.replace(/:\w+/g, '00000000-0000-4000-8000-000000000000'));
      if (res.status === 200 && JSON.stringify(res.body).match(/Private Person|Staff Access Salon|98450 ?12399/)) open.push(r);
    }
    expect(open).toEqual([]);
  });

  it('live updates tell staff that the day changed, never what a customer wrote', async () => {
    await app.listen(0);
    attachWebSockets(app, app.getHttpServer());
    const { port } = app.getHttpServer().address() as { port: number };
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${token}&business=${shop.businessId}`);
    const got: any[] = [];
    await new Promise<void>((ok, no) => { ws.on('message', (m) => { got.push(JSON.parse(String(m))); if (got.length === 1) ok(); }); ws.on('error', no); });
    const rt = app.get(RealtimeService) as any;
    rt.publish(`biz:${shop.businessId}`, { type: 'message.new', body: 'my private question' });
    rt.publish(`biz:${shop.businessId}`, { type: 'booking.changed', customer: 'Private Person' });
    await new Promise((r) => setTimeout(r, 400));
    ws.close();
    expect(got).toEqual([{ type: 'hello' }, { type: 'booking.changed' }]);
  });
});
