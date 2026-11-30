/**
 * Growth & ease: phone alerts, staff "My day", counter QR kit, invite a friend,
 * Google Maps setup, welcome guides.
 */
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { localParts } from '@orbit/shared';
import { DbService } from '../src/db/db.service';
import { PushService, isQuiet } from '../src/push/push.service';
import { GrowthService } from '../src/growth/growth.service';
import { hoursFromPeriods, nameFromMapsUrl } from '../src/onboarding/places.service';
import { upiLink } from '../src/team/team.service';
import { api, bootApp, onboard, signIn, upgrade } from './helpers';

type Biz = Awaited<ReturnType<typeof onboard>>;
const SUB = (n: number) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/test-${n}-${Date.now()}`, keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } });

describe('Growth & ease', () => {
  let app: NestExpressApplication;
  let db: DbService;
  let S: Biz;
  const http = () => request(app.getHttpServer());
  const push = () => app.get(PushService);
  const tenant = (fn: (tx: any) => Promise<any>, b = S): Promise<any> => db.withTenant(b.businessId, fn);
  const quietOff = (userId: string) => db.adminTx((tx: any) => tx.q(`INSERT INTO notification_preferences (user_id, quiet_start, quiet_end) VALUES ($1, 0, 0) ON CONFLICT (user_id) DO UPDATE SET quiet_start = 0, quiet_end = 0`, [userId]));
  const book = async (b: Biz, name: string, staffId?: string) => {
    const svc = (await tenant((tx) => tx.one(`SELECT id FROM services WHERE active AND duration_min > 0 ORDER BY sort_order LIMIT 1`), b)).id;
    const slots = (await http().get(`/public/businesses/${b.slug}/slots?serviceId=${svc}${staffId ? `&staffId=${staffId}` : ''}`).expect(200)).body;
    const list = slots.slots ?? slots;
    const r = await http().post(`/public/businesses/${b.slug}/bookings`).send({ serviceId: svc, start: list[0].start, name, phone: `98450${Math.floor(10000 + Math.random() * 89999)}`, ...(staffId ? { staffId } : {}) }).expect(201);
    return r.body.booking?.id ?? r.body.id;
  };

  beforeAll(async () => {
    app = await bootApp();
    db = app.get(DbService);
    S = await onboard(app, 'salon', 'Growth Salon');
    await upgrade(app, S.businessId, 'pro');
  });
  afterAll(() => app.close());

  describe('phone alerts', () => {
    it('quiet hours wrap past midnight', () => {
      expect(isQuiet(23, 21, 9)).toBe(true);
      expect(isQuiet(3, 21, 9)).toBe(true);
      expect(isQuiet(12, 21, 9)).toBe(false);
      expect(isQuiet(12, 0, 0)).toBe(false);
    });

    it('a new booking reaches the owner’s phone in their language; off in settings or quiet hours = no alert', async () => {
      const s = await S.api.get('/push/settings').expect(200);
      expect(s.body).toMatchObject({ publicKey: expect.any(String), devices: 0, prefs: { bookings: true, payments: true, needsYou: true, morning: false } });
      const sub = SUB(1);
      await S.api.post('/push/subscriptions', sub).expect(201);
      await quietOff(S.owner.userId);
      push().fake!.length = 0;
      await book(S, 'Ravi Kumar');
      expect(await push().sendDue()).toBeGreaterThanOrEqual(1);
      const sent = push().fake!.filter((x) => x.endpoint === sub.endpoint).map((x) => JSON.parse(x.payload));
      expect(sent[0]).toMatchObject({ title: 'New booking · Growth Salon', tag: 'bookings', url: expect.stringMatching(/\/bridge$/) });
      expect(sent[0].body).toMatch(/Ravi/);

      // Bookings switched off: nothing.
      await S.api.patch('/push/settings', { prefs: { bookings: false } }).expect(200);
      push().fake!.length = 0;
      await book(S, 'Meena S');
      await push().sendDue();
      expect(push().fake!.filter((x) => x.endpoint === sub.endpoint)).toHaveLength(0);
      await S.api.patch('/push/settings', { prefs: { bookings: true }, quiet: { start: 0, end: 23 } }).expect(200);
      // Quiet hours (almost all day here): nothing either, unless it's the 23:00 hour.
      push().fake!.length = 0;
      await book(S, 'Kiran R');
      await push().sendDue();
      const hour = localParts(new Date(), 'Asia/Kolkata').hour;
      expect(push().fake!.filter((x) => x.endpoint === sub.endpoint)).toHaveLength(hour === 23 ? 1 : 0);
      await quietOff(S.owner.userId);
    });

    it('a Needs You card alerts the owner; test alert; unsubscribing stops it', async () => {
      const sub = SUB(2);
      await S.api.post('/push/subscriptions', sub).expect(201);
      push().fake!.length = 0;
      await tenant((tx) => tx.q(`INSERT INTO approval_cards (agent_key, type, title, options, default_option, expires_at) VALUES ('aria', 'handover', '{"key":"card.handover","params":{"customer":"Kavya"}}', '[]', 'none', now() + interval '1 day')`));
      await push().sendDue();
      expect(push().fake!.some((x) => x.endpoint === sub.endpoint && JSON.parse(x.payload).tag === 'needsYou')).toBe(true);
      push().fake!.length = 0;
      expect((await S.api.post('/push/test').expect(201)).body.sent).toBeGreaterThanOrEqual(2);
      await S.api.delete('/push/subscriptions').send({ endpoint: sub.endpoint }).expect(200);
      expect((await S.api.get('/push/settings').expect(200)).body.devices).toBe(1);
    });
  });

  describe('team and My day', () => {
    let staffUser: { token: string; userId: string };
    let staffApi: ReturnType<typeof api>;
    let ashaId: string;

    it('the owner invites by link; the person signs in and joins as staff, linked to their staff entry', async () => {
      ashaId = (await tenant((tx) => tx.one(`SELECT id FROM staff WHERE name = 'Asha'`))).id;
      const inv = (await S.api.post('/team/invites', { role: 'staff', staffId: ashaId }).expect(201)).body;
      expect(inv.link).toMatch(/\/join\/[A-Za-z0-9_-]{20,}$/);
      expect(inv.whatsapp).toMatch(/^https:\/\/wa\.me\/\?text=/);
      expect(inv.message).toContain('Growth Salon');
      const token = inv.link.split('/join/')[1];
      expect((await http().get(`/join/${token}`).expect(200)).body).toMatchObject({ business: 'Growth Salon', role: 'staff', name: 'Asha', valid: true });
      staffUser = await signIn(app);
      const j = (await api(app, staffUser.token).post(`/join/${token}`).expect(201)).body;
      expect(j).toMatchObject({ businessId: S.businessId, already: false });
      // The link works once.
      const other = await signIn(app);
      expect((await api(app, other.token).post(`/join/${token}`)).status).toBe(400);
      staffApi = api(app, staffUser.token, S.businessId);
      const team = (await S.api.get('/team').expect(200)).body;
      expect(team.members.find((m: any) => m.userId === staffUser.userId)).toMatchObject({ role: 'staff', staffId: ashaId });
    });

    it('staff see only their own bookings, mark arrived and done, and get paid by UPI; the owner gets the payment alert', async () => {
      await S.api.patch('/growth/upi', { upiId: 'growthsalon@okaxis', upiName: 'Growth Salon' }).expect(200);
      const mine = await book(S, 'Anita Rao', ashaId);
      const dayOf = async (id: string) => (await tenant((tx) => tx.one(`SELECT to_char(start_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS d FROM bookings WHERE id = $1`, [id]))).d;
      const date = await dayOf(mine);
      const day = (await staffApi.get(`/team/day?date=${date}`).expect(200)).body;
      expect(day.me).toMatchObject({ linked: true, staffId: ashaId });
      expect(day.upiReady).toBe(true);
      expect(day.bookings.every((b: any) => b.staff === 'Asha')).toBe(true);
      expect(day.bookings.map((b: any) => b.id)).toContain(mine);

      const upi = (await staffApi.get(`/team/bookings/${mine}/upi`).expect(200)).body;
      expect(upi.link).toMatch(/^upi:\/\/pay\?pa=growthsalon%40okaxis&pn=Growth%20Salon&cu=INR&am=\d+\.00/);
      expect(upi.qrSvg).toContain('<svg');
      await staffApi.post(`/team/bookings/${mine}/arrived`).expect(201);
      const sub = SUB(3);
      await S.api.post('/push/subscriptions', sub).expect(201);
      push().fake!.length = 0;
      const done = (await staffApi.post(`/team/bookings/${mine}/done`, { paid: 'upi' }).expect(201)).body;
      expect(done.amount).toBeGreaterThan(0);
      const pay = await tenant((tx) => tx.one(`SELECT provider, method, status, collected_by FROM payments WHERE booking_id = $1`, [mine]));
      expect(pay).toEqual({ provider: 'counter_upi', method: 'upi', status: 'paid', collected_by: staffUser.userId });
      // Collected counts money taken today (the payment is recorded now, whatever the booking's date).
      expect((await staffApi.get('/team/day').expect(200)).body.collected).toBe(done.amount);
      await push().sendDue();
      expect(push().fake!.some((x) => x.endpoint === sub.endpoint && JSON.parse(x.payload).tag === 'payments')).toBe(true);
      // Staff never get owner alerts, and can't reach owner screens.
      expect((await staffApi.get('/team')).status).toBe(403);
      expect((await staffApi.get('/growth/referral')).status).toBe(403);
      expect((await staffApi.get('/khata/summary')).status).toBe(403);
    });

    it('staff cannot act on someone else’s booking; no-show works on their own', async () => {
      const otherStaff = (await tenant((tx) => tx.one(`INSERT INTO staff (name) VALUES ('Ravi Stylist') RETURNING id`))).id;
      const theirs = await book(S, 'Neha Joshi', otherStaff);
      expect((await staffApi.post(`/team/bookings/${theirs}/done`, { paid: 'cash' })).status).toBe(403);
      const mine = await book(S, 'Pooja M', ashaId);
      await staffApi.post(`/team/bookings/${mine}/no-show`).expect(201);
      expect((await tenant((tx) => tx.one(`SELECT status FROM bookings WHERE id = $1`, [mine]))).status).toBe('no_show');
    });

    it('the owner removes a team member; they lose access', async () => {
      await S.api.delete(`/team/members/${staffUser.userId}`).expect(200);
      expect((await staffApi.get('/team/day')).status).toBe(403);
      expect((await S.api.delete(`/team/members/${S.owner.userId}`)).status).toBe(400);
    });
  });

  describe('counter QR kit', () => {
    it('the scan page shows the four buttons; Pay makes a UPI link for the typed amount', async () => {
      const kit = (await S.api.get('/growth/qr-kit').expect(200)).body;
      expect(kit.url).toBe(`https://orbit.test/s/${S.slug}`);
      expect(kit.qrSvg).toContain('<svg');
      expect(kit.checks.upi).toBe(true);
      const page = (await http().get(`/public/businesses/${S.slug}/scan`).expect(200)).body;
      expect(page).toMatchObject({ name: 'Growth Salon', bookUrl: `https://orbit.test/${S.slug}`, pay: { ready: true } });
      expect(page.chatUrl).toMatch(/^https:\/\/wa\.me\/\d+$/);
      const pay = (await http().post(`/public/businesses/${S.slug}/scan/pay`).send({ amount: 450 }).expect(201)).body;
      expect(pay.link).toContain('am=450.00');
      expect(upiLink({ upiId: 'a@b', name: 'X Y', amount: 0 })).toBe('upi://pay?pa=a%40b&pn=X%20Y&cu=INR');
      expect((await S.api.patch('/growth/upi', { upiId: 'not a upi' })).status).toBe(400);
      await S.api.patch('/growth/upi', { upiId: null }).expect(200);
      expect((await http().post(`/public/businesses/${S.slug}/scan/pay`).send({ amount: 450 })).status).toBe(400);
      expect((await http().get(`/public/businesses/no-such-shop/scan`)).status).toBe(404);
    });
  });

  describe('invite a friend', () => {
    it('both sides get a month of Plus once the invited business takes a real booking (never for self-referral)', async () => {
      const ref = (await S.api.get('/growth/referral').expect(200)).body;
      expect(ref.code).toMatch(/^GROWTH[A-Z0-9]{2,3}$/);
      expect(ref.link).toBe(`https://orbit.test/r/${ref.code}`);
      expect(ref.message).toContain(ref.link);
      expect((await http().get(`/public/referrals/${ref.code}`).expect(200)).body).toMatchObject({ business: 'Growth Salon', days: 30 });
      expect((await S.api.get('/growth/referral').expect(200)).body.stats.opened).toBe(1);

      // The owner can't refer their own second business.
      const self = await api(app, S.owner.token).post('/onboarding/business', { type: 'gym', language: 'en', referralCode: ref.code }).expect(201);
      expect(await db.adminTx((tx: any) => tx.one(`SELECT 1 FROM business_referrals WHERE referred_id = $1`, [self.body.businessId]))).toBeFalsy();

      // A friend signs up with the code.
      const friend = await signIn(app);
      const created = await api(app, friend.token).post('/onboarding/business', { type: 'gym', language: 'en', referralCode: ref.code.toLowerCase() }).expect(201);
      const F = created.body.businessId as string;
      await db.adminTx((tx: any) => tx.q(`UPDATE businesses SET status = 'live', slug = 'friend-gym-' || substr(md5(random()::text), 1, 6) WHERE id = $1`, [F]));
      expect(await app.get(GrowthService).checkReferrals()).toBe(0); // no booking yet
      // An owner-typed booking doesn't count; a real one does.
      const svc: any = await db.withTenant(F, (tx: any) => tx.one(`SELECT id, price FROM services ORDER BY sort_order LIMIT 1`));
      const cust: any = await db.withTenant(F, (tx: any) => tx.one(`INSERT INTO customers (name, phone) VALUES ('Raj', '+919845099911') RETURNING id`));
      const at = new Date(Date.now() + 86_400_000);
      await db.withTenant(F, (tx: any) => tx.q(`INSERT INTO bookings (service_id, customer_id, start_at, end_at, status, source) VALUES ($1, $2, $3, $4, 'confirmed', 'owner')`, [svc.id, cust.id, at, new Date(at.getTime() + 1_800_000)]));
      expect(await app.get(GrowthService).checkReferrals()).toBe(0);
      await db.withTenant(F, (tx: any) => tx.q(`INSERT INTO bookings (service_id, customer_id, start_at, end_at, status, source) VALUES ($1, $2, $3, $4, 'confirmed', 'aria:whatsapp')`, [svc.id, cust.id, new Date(at.getTime() + 7_200_000), new Date(at.getTime() + 9_000_000)]));
      expect(await app.get(GrowthService).checkReferrals()).toBe(1);
      // The friend (on Free) is on Plus for 30 days, then back to Free.
      const fb: any = await db.adminTx((tx: any) => tx.one(`SELECT p.code, b.trial_ends_at, b.trial_return_plan FROM businesses b JOIN plans p ON p.id = b.plan_id WHERE b.id = $1`, [F]));
      expect(fb).toMatchObject({ code: 'plus', trial_return_plan: 'free' });
      expect(new Date(fb.trial_ends_at).getTime() - Date.now()).toBeGreaterThan(29 * 86_400_000);
      // The referrer already pays for Pro: a month of Plus as wallet credit instead.
      const sb: any = await db.adminTx((tx: any) => tx.one(`SELECT p.code, b.ai_wallet_balance::float AS wallet FROM businesses b JOIN plans p ON p.id = b.plan_id WHERE b.id = $1`, [S.businessId]));
      expect(sb).toMatchObject({ code: 'pro', wallet: 999 });
      expect((await S.api.get('/growth/referral').expect(200)).body.invites[0]).toMatchObject({ status: 'rewarded' });
      expect(await app.get(GrowthService).checkReferrals()).toBe(0); // only once
    });
  });

  describe('Google Maps setup', () => {
    it('reads names from Maps links and turns Google hours into weekly hours', () => {
      expect(nameFromMapsUrl('https://www.google.com/maps/place/Glow+Studio/@12.9716,77.6411,17z/data=x')).toEqual({ name: 'Glow Studio', lat: 12.9716, lng: 77.6411 });
      expect(nameFromMapsUrl('https://maps.google.com/?q=Iron+Core+Gym')).toMatchObject({ name: 'Iron Core Gym' });
      const h = hoursFromPeriods([
        { open: { day: 1, hour: 10, minute: 0 }, close: { day: 1, hour: 13, minute: 30 } },
        { open: { day: 1, hour: 15, minute: 0 }, close: { day: 1, hour: 21, minute: 0 } },
        { open: { day: 0, hour: 9, minute: 0 } },
      ])!;
      expect(h.mon).toEqual({ open: true, ranges: [{ from: '10:00', to: '13:30' }, { from: '15:00', to: '21:00' }] });
      expect(h.sun).toEqual({ open: true, ranges: [{ from: '09:00', to: '24:00' }] });
      expect(h.tue).toEqual({ open: false, ranges: [] });
    });

    it('is offered only when the Places key is set; with it, search and import fill everything in', async () => {
      expect((await S.api.get('/onboarding/google').expect(200)).body).toEqual({ available: false });
      expect((await S.api.post('/onboarding/google/search', { query: 'Glow Studio' })).status).toBe(400);
      const realFetch = global.fetch;
      process.env.GOOGLE_PLACES_API_KEY = 'test-key';
      global.fetch = (async (url: string, init?: any) => {
        const u = String(url);
        if (!u.startsWith('https://places.googleapis.com/')) return realFetch(url as any, init);
        expect(init.headers['X-Goog-Api-Key']).toBe('test-key');
        const ok = (d: object) => new Response(JSON.stringify(d), { status: 200 });
        if (u.endsWith('/places:searchText')) return ok({ places: [{ id: 'ChIJ_test_place_123', displayName: { text: 'Glow Studio' }, formattedAddress: '12 CMH Road, Indiranagar, Bengaluru', rating: 4.6, userRatingCount: 212, primaryTypeDisplayName: { text: 'Beauty salon' } }] });
        if (u.includes('/media?')) return ok({ photoUri: 'https://lh3.googleusercontent.com/p/photo1' });
        return ok({
          id: 'ChIJ_test_place_123', displayName: { text: 'Glow Studio' }, formattedAddress: '12 CMH Road, Indiranagar, Bengaluru',
          addressComponents: [{ longText: 'Bengaluru', types: ['locality', 'political'] }], internationalPhoneNumber: '+91 98450 12345', websiteUri: 'https://glow.example',
          regularOpeningHours: { periods: [{ open: { day: 2, hour: 10, minute: 0 }, close: { day: 2, hour: 20, minute: 0 } }] },
          rating: 4.6, userRatingCount: 212, photos: [{ name: 'places/ChIJ_test_place_123/photos/abc' }], googleMapsUri: 'https://maps.google.com/?cid=1',
        });
      }) as any;
      try {
        expect((await S.api.get('/onboarding/google').expect(200)).body).toEqual({ available: true });
        const found = (await S.api.post('/onboarding/google/search', { query: 'Glow Studio Indiranagar' }).expect(201)).body.places;
        expect(found[0]).toEqual({ placeId: 'ChIJ_test_place_123', name: 'Glow Studio', address: '12 CMH Road, Indiranagar, Bengaluru', rating: 4.6, reviews: 212, category: 'Beauty salon' });
        const d = (await S.api.post('/onboarding/google/place', { placeId: 'ChIJ_test_place_123' }).expect(201)).body;
        expect(d).toMatchObject({ name: 'Glow Studio', city: 'Bengaluru', phone: '+919845012345', website: 'https://glow.example', photos: ['https://lh3.googleusercontent.com/p/photo1'], reviewUrl: 'https://search.google.com/local/writereview?placeid=ChIJ_test_place_123' });
        expect(d.hours.tue).toEqual({ open: true, ranges: [{ from: '10:00', to: '20:00' }] });
        // Saving the import keeps the Google review link for Nudge.
        await S.api.put('/onboarding/import', { fields: { reviewUrl: d.reviewUrl, photos: d.photos, website: d.website } }).expect(200);
        expect((await tenant((tx) => tx.one(`SELECT review_url FROM business_profiles`))).review_url).toBe(d.reviewUrl);
      } finally {
        global.fetch = realFetch;
        delete process.env.GOOGLE_PLACES_API_KEY;
      }
    });
  });

  describe('welcome and guides', () => {
    it('remembers the video, the tour and each guide, per person', async () => {
      const g = (await S.api.get('/guides').expect(200)).body;
      expect(g.state).toMatchObject({ videoSeen: false, tourDone: false, done: [] });
      expect(g.video).toBeNull();
      await S.api.patch('/guides', { videoSeen: true, tourDone: true }).expect(200);
      await S.api.patch('/guides', { guide: 'bill' }).expect(200);
      const after = (await S.api.patch('/guides', { guide: 'bill' }).expect(200)).body.state;
      expect(after).toMatchObject({ videoSeen: true, tourDone: true, done: ['bill'] });
      expect((await S.api.patch('/guides', { guide: 'nope' })).status).toBe(400);
      await db.adminTx((tx: any) => tx.q(`INSERT INTO platform_settings (key, value, updated_at) VALUES ('welcome.video', '{"url":"https://cdn.example/orbit-welcome.mp4"}', now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`));
      expect((await S.api.get('/guides').expect(200)).body.video).toMatchObject({ url: 'https://cdn.example/orbit-welcome.mp4' });
      await db.adminTx((tx: any) => tx.q(`DELETE FROM platform_settings WHERE key = 'welcome.video'`));
    });
  });
});
