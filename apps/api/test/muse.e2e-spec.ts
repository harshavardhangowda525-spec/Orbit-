/** Muse: posts from real facts, nothing out without an OK, and safe posting (Meta mocked at the fetch level). */
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DbService } from '../src/db/db.service';
import { JobsService } from '../src/jobs/jobs.service';
import { AiService } from '../src/ai/ai.service';
import { text } from '../src/ai/fake.provider';
import { MuseService } from '../src/muse/muse.service';
import { MetaChannelsService } from '../src/channels/meta.service';
import { seal } from '../src/powers/crypto';
import { honest, numbersIn, type Idea } from '../src/muse/writer';
import { bootApp, onboard, upgrade } from './helpers';

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const pic = [{ data: JPG, name: 'p.jpg', type: 'image/jpeg' }];
const realFetch = global.fetch;
let calls: { method: string; url: string; body: any }[] = [];
let on: Record<string, () => Response | Promise<Response>> = {};
const json = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status });

function mock() {
  global.fetch = (async (input: any, init: any = {}) => {
    const url = String(input);
    if (!url.includes('graph.facebook.com')) return realFetch(input, init);
    const path = url.replace(/^https:\/\/graph\.facebook\.com\/v[\d.]+/, '');
    calls.push({ method: init.method ?? 'GET', url: path, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
    for (const [k, f] of Object.entries(on)) if (path.startsWith(k)) return f();
    if (path === '/ig1/media') return json({ id: 'box1' });
    if (path.startsWith('/box1?')) return json({ status_code: 'FINISHED' });
    if (path === '/ig1/media_publish') return json({ id: 'media1' });
    if (path === '/page1/photos') return json({ id: 'ph1', post_id: 'page1_9' });
    if (path.includes('fields=permalink')) return json({ permalink: 'https://instagram.com/p/x', permalink_url: 'https://facebook.com/x' });
    return json({ error: { message: 'not mocked' } }, 500);
  }) as typeof fetch;
}

describe('Muse', () => {
  let app: NestExpressApplication;
  let db: DbService;
  let muse: MuseService;
  let S: Awaited<ReturnType<typeof onboard>>;
  const row = (id: string) => db.withTenant(S.businessId, (tx) => tx.one(`SELECT * FROM muse_posts WHERE id = $1`, [id]));
  const sql = (q: string, p: unknown[] = []) => db.withTenant(S.businessId, (tx) => tx.q(q, p));
  const sent = (path: string) => calls.filter((c) => c.method === 'POST' && c.url === path);
  const connect = async () => {
    for (const [type, account] of [['instagram', 'ig1'], ['messenger', 'page1']]) {
      await sql(`INSERT INTO power_connections (power_type, account_label, external_account, encrypted_tokens, settings, status) VALUES ($1, 'Glow', $2, $3, '{}', 'connected')`, [type, account, seal({ token: 'tok', accountId: account, pageId: 'page1' })]);
    }
  };
  /** A fresh service post, approved and due now. */
  const approved = async (targets: string[], extra: Record<string, unknown> = {}) => {
    const s = (await sql(`SELECT id, name, price::float AS price, duration_min FROM services WHERE active AND price IS NOT NULL ORDER BY sort_order LIMIT 1`))[0];
    const p = (await sql(
      `INSERT INTO muse_posts (kind, title, why, headline, caption, words, facts, service_id, targets, scheduled_at, code)
       VALUES ('service', $1, '{"key":"muse.why.team"}', 'Hi', $2, $3, $4, $5, $6, now() + interval '1 hour', substr(md5(random()::text), 1, 6)) RETURNING id, code`,
      [JSON.stringify({ key: 'muse.title.service', params: { service: s.name } }), 'Come in. Tap the link in our bio to book.', JSON.stringify({ muse: 'Come in. Tap the link in our bio to book.' }), JSON.stringify({ service: s.name, price: s.price, minutes: s.duration_min, ...extra }), s.id, targets],
    ))[0];
    await S.api.upload(`/muse/posts/${p.id}/approve`, pic).expect(201);
    await sql(`UPDATE muse_posts SET scheduled_at = now() - interval '1 minute' WHERE id = $1`, [p.id]);
    return p as { id: string; code: string };
  };

  beforeAll(async () => {
    mock();
    app = await bootApp();
    db = app.get(DbService);
    muse = app.get(MuseService);
    S = await onboard(app, 'salon', 'Glow');
  });
  afterAll(async () => {
    global.fetch = realFetch;
    await app.close();
  });
  beforeEach(() => {
    calls = [];
    on = {};
    app.get(AiService).fake?.reset();
  });

  it('is locked on Free, and says what it would do', async () => {
    const o = (await S.api.get('/muse').expect(200)).body;
    expect(o).toMatchObject({ onPlan: false, limit: { cap: 0 } });
    expect((await S.api.post('/muse/plan').expect(201)).body.made).toBe(0);
    await S.api.upload('/muse/photos', pic).expect(402);
    expect((await S.api.get('/experience/preview/muse').expect(200)).body.plan.code).toBe('plus');
    await upgrade(app, S.businessId);
  });

  it('makes three posts from real facts on open days, and asks once in Needs you', async () => {
    expect((await S.api.post('/muse/plan').expect(201)).body.made).toBe(3);
    const o = (await S.api.get('/muse').expect(200)).body;
    expect(o).toMatchObject({ onPlan: true, enabled: true, planned: true, ready: 3 });
    expect(o.days).toHaveLength(6);
    for (const d of o.days.filter((x: any) => x.closed)) expect(d.posts).toHaveLength(0);
    expect(new Set(o.posts.map((p: any) => new Date(p.at).toDateString())).size).toBe(3);
    for (const p of o.posts) {
      expect(p.status).toBe('draft');
      expect(p.caption).toContain('Tap the link in our bio to book.');
      expect(p.caption).not.toMatch(/\{\{|undefined|muse\./);
      expect(Object.keys(p.words).sort()).toEqual(['hi', 'kn', 'muse', 'shorter', 'warmer']);
    }
    const cards = (await S.api.get('/bridge').expect(200)).body.needsYou.filter((c: any) => c.type === 'muse_posts');
    expect(cards).toHaveLength(1);
    expect(cards[0].title.params.count).toBe(3);
    // Asking again does not pile up more.
    expect((await S.api.post('/muse/plan').expect(201)).body.made).toBe(0);
    await muse.weekAll();
    expect((await S.api.get('/muse').expect(200)).body.posts).toHaveLength(3);
  });

  it('keeps the AI honest: made-up prices, offers and numbers never reach the owner', async () => {
    const biz = { name: 'Glow', currency: 'INR', timezone: 'Asia/Kolkata', language: 'en' };
    const i = { kind: 'slots', serviceId: null, at: new Date(), title: { key: 'x' }, why: { key: 'x' }, facts: { service: 'Hair spa', price: 1200, minutes: 45, day: '2026-12-24', count: 3, from: '2026-12-24T08:30:00Z' } } as Idea;
    expect(honest(biz, i, '3 free slots on Thursday from 2 pm. ₹1,200, 45 minutes.', 300)).toBe(true);
    expect(honest(biz, i, 'Only ₹999 this Thursday.', 300)).toBe(false);
    expect(honest(biz, i, 'Get 20% off on Thursday.', 300)).toBe(false);
    expect(honest(biz, i, 'Come in for a free head massage.', 300)).toBe(false);
    expect(honest(biz, i, 'गुरुवार को मुफ़्त मसाज।', 300)).toBe(false);
    expect(honest(biz, i, 'Book at https://evil.example', 300)).toBe(false);
    expect(numbersIn('₹1,200 और ३ स्लॉट, ೪೫')).toEqual(['1200', '3', '45']);

    await sql(`DELETE FROM muse_posts`);
    await sql(`DELETE FROM muse_settings`);
    app.get(AiService).fake!.script = (req) => {
      const n = JSON.parse(String(req.messages[0].content)).posts.length;
      return [text(JSON.stringify({ posts: Array.from({ length: n }, () => ({ headline: 'Your chair\nis waiting.', muse: 'Sit back, we have you.', shorter: '50% off today!', warmer: 'Only ₹77 for you.', hi: 'आइए, आपका इंतज़ार है।', kn: 'ಬನ್ನಿ.' })) }))];
    };
    await S.api.post('/muse/plan').expect(201);
    const p = (await S.api.get('/muse').expect(200)).body.posts[0];
    expect(p.headline).toBe('Your chair\nis waiting.');
    expect(p.words.muse).toBe('Sit back, we have you. Tap the link in our bio to book.');
    expect(p.words.shorter).not.toContain('50%');
    expect(p.words.warmer).not.toContain('77');
  });

  it('photos: a team photo goes to nobody else, faces are noticed, and a removed photo leaves the draft', async () => {
    app.get(AiService).fake!.seeScript = () => '{"label":"Long wavy hair","service":null,"team":false,"face":false}';
    const up = (await S.api.upload(`/muse/photos?tints=${encodeURIComponent('[{"bg":"#f4ccd5","ink":"#4a1024","full":false}]')}`, pic).expect(201)).body.ids;
    await app.get(JobsService).runDue(Date.now(), ['muse.look']);
    const ph = (await S.api.get('/muse/photos').expect(200)).body;
    expect(ph.photos[0]).toMatchObject({ label: 'Long wavy hair', face: false, tint: { bg: '#f4ccd5' } });
    expect(ph.asks.map((a: any) => a.key)).toContain('team');
    const withPhoto = async () => (await S.api.get('/muse').expect(200)).body.posts.filter((p: any) => p.photo);
    expect(await withPhoto()).toHaveLength(1);
    await S.api.upload('/muse/photos?ask=team', pic).expect(201);
    expect((await S.api.get('/muse/photos').expect(200)).body.asks.map((a: any) => a.key)).not.toContain('team');
    await S.api.delete(`/muse/photos/${up[0]}`).expect(200);
    expect(await withPhoto()).toHaveLength(0);
    await S.api.upload('/muse/photos', [{ data: Buffer.from('x'), name: 'a.pdf', type: 'application/pdf' }]).expect(400);
  });

  it('change, approve, undo, skip: each is saved, and accounts that are not connected cannot be picked', async () => {
    const [a, b, c] = (await S.api.get('/muse').expect(200)).body.posts;
    await S.api.patch(`/muse/posts/${a.id}`, { tone: 'hi' }).expect(200);
    expect((await row(a.id))!.caption).toBe(a.words.hi);
    await S.api.patch(`/muse/posts/${a.id}`, { text: 'My own words' }).expect(200);
    expect(await row(a.id)).toMatchObject({ caption: 'My own words', tone: 'own' });
    await S.api.patch(`/muse/posts/${a.id}`, { targets: ['instagram'] }).expect(400);
    await S.api.upload(`/muse/posts/${a.id}/approve`, [{ data: Buffer.from('<svg>'), name: 'x.jpg', type: 'image/jpeg' }]).expect(400);
    await S.api.upload(`/muse/posts/${a.id}/approve`, pic).expect(201);
    await S.api.patch(`/muse/posts/${a.id}`, { text: 'Changed after approval' }).expect(400);
    await S.api.post(`/muse/posts/${a.id}/undo`).expect(201);
    expect((await row(a.id))!.status).toBe('draft');
    for (const p of [a, b, c]) await S.api.post(`/muse/posts/${p.id}/skip`).expect(201);
    expect((await S.api.get('/bridge').expect(200)).body.needsYou.filter((x: any) => x.type === 'muse_posts')).toHaveLength(0);
  });

  it('nothing connected: at its time the owner is asked to share it', async () => {
    const p = await approved([]);
    await muse.due();
    expect((await row(p.id))!.status).toBe('share');
    expect(calls).toHaveLength(0);
    const n = (await S.api.get('/notifications').expect(200)).body.items[0];
    expect(n).toMatchObject({ link: `/muse/post/${p.id}` });
    const seen = (await S.api.get(`/muse/posts/${p.id}`).expect(200)).body.post;
    expect(seen.shareText).toContain(`?p=${p.code}`);
    await S.api.post(`/muse/posts/${p.id}/shared`).expect(201);
    expect((await row(p.id))!.status).toBe('posted');
  });

  it('a draft is never posted, even when its time passes', async () => {
    await connect();
    const p = await approved(['instagram']);
    await sql(`UPDATE muse_posts SET status = 'draft' WHERE id = $1`, [p.id]);
    await muse.due();
    expect((await row(p.id))!.status).toBe('expired');
    expect(calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('posts the approved picture and words once, with a booking link that is counted', async () => {
    const p = await approved(['instagram', 'facebook']);
    await Promise.all([muse.due(), muse.due()]);
    await muse.due();
    expect(sent('/ig1/media_publish')).toHaveLength(1);
    expect(sent('/page1/photos')).toHaveLength(1);
    expect(sent('/ig1/media')[0].body.caption).toBe('Come in. Tap the link in our bio to book.');
    expect(sent('/page1/photos')[0].body.caption).toBe(`Come in. Book here: https://orbit.test/${S.slug}?p=${p.code}`);
    const url = new URL(sent('/ig1/media')[0].body.image_url);
    const got = await request(app.getHttpServer()).get(url.pathname).expect(200);
    expect(got.headers['content-type']).toBe('image/jpeg');
    expect(Buffer.compare(got.body, JPG)).toBe(0);
    await request(app.getHttpServer()).get(url.pathname.replace(/.{5}\.jpg$/, 'xxxxx.jpg')).expect(404);
    expect(await row(p.id)).toMatchObject({ status: 'posted', delivery: { instagram: { state: 'posted', id: 'media1' }, facebook: { state: 'posted' } } });

    const pub = request(app.getHttpServer());
    const svc = (await pub.get(`/public/businesses/${S.slug}`)).body.services.find((s: any) => s.durationMin > 0);
    const slots = (await pub.get(`/public/businesses/${S.slug}/slots?serviceId=${svc.id}`)).body;
    for (const [n, ref] of [p.code, 'ig', 'nope99', '<bad>'].entries()) await pub.post(`/public/businesses/${S.slug}/bookings`).send({ serviceId: svc.id, start: slots[n * 8].start, name: `C${n}`, phone: `981110000${n}`, ref }).expect(201);
    const r = (await S.api.get('/muse/results').expect(200)).body;
    expect(r.bookings).toBe(2);
    expect(r.worth).toBe(2 * svc.price);
    expect(r.posts[0]).toMatchObject({ id: p.id, bookings: 2 });
  });

  it('stops when the facts changed after approval, when it is hours late, and when Muse is off', async () => {
    const price = await approved(['facebook'], { price: 1 });
    await muse.due();
    expect(await row(price.id)).toMatchObject({ status: 'held', hold_reason: 'facts' });
    const late = await approved(['facebook']);
    await sql(`UPDATE muse_posts SET scheduled_at = now() - interval '5 hours' WHERE id = $1`, [late.id]);
    await muse.due();
    expect(await row(late.id)).toMatchObject({ status: 'held', hold_reason: 'late' });
    const off = await approved(['facebook']);
    await sql(`UPDATE agents SET enabled = false WHERE agent_key = 'muse'`);
    await muse.due();
    expect((await row(off.id))!.status).toBe('held');
    await sql(`UPDATE agents SET enabled = true WHERE agent_key = 'muse'`);
    expect(sent('/page1/photos')).toHaveLength(0);
    // "Post it now" is the owner asking again.
    expect((await S.api.post(`/muse/posts/${late.id}/retry`).expect(201)).body.post.status).toBe('posted');
    expect(sent('/page1/photos')).toHaveLength(1);
  });

  it('no permission yet: the owner shares it. Busy: tried again. No answer: never sent twice', async () => {
    on['/page1/photos'] = () => json({ error: { message: 'Requires pages_manage_posts', code: 200 } }, 403);
    const no = await approved(['facebook']);
    await muse.due();
    expect(await row(no.id)).toMatchObject({ status: 'share', hold_reason: 'permission' });

    on['/page1/photos'] = () => json({ error: { message: 'busy', code: 2 } }, 500);
    const busy = await approved(['facebook']);
    await muse.due();
    expect((await row(busy.id))!.status).toBe('posting');
    on = {};
    await muse.due(new Date(Date.now() + 6 * 60_000));
    expect((await row(busy.id))!.status).toBe('posted');

    calls = [];
    on['/page1/photos'] = () => Promise.reject(new Error('socket hang up'));
    const lost = await approved(['facebook']);
    await muse.due();
    await muse.due(new Date(Date.now() + 6 * 60_000));
    expect(await row(lost.id)).toMatchObject({ status: 'failed', delivery: { facebook: { state: 'unsure' } } });
    expect(sent('/page1/photos')).toHaveLength(1);

    calls = [];
    on['/ig1/media_publish'] = () => Promise.reject(new Error('socket hang up'));
    const ig = await approved(['instagram']);
    await muse.due();
    expect((await row(ig.id))!.delivery.instagram).toMatchObject({ state: 'unsure', container: 'box1' });
  });

  it('a photo the owner sends on WhatsApp is kept for posts, not answered as a customer', async () => {
    const before = (await S.api.get('/muse/photos')).body.photos.length;
    const save = (id: string) => db.withTenant(S.businessId, (tx) => app.get(MetaChannelsService).onOwnerPhoto!(tx, { userId: S.owner.userId, sourceId: id, mime: 'image/jpeg', data: JPG }));
    expect(await save('wa:1')).toContain('Saved');
    expect(await save('wa:1')).toBe('');
    expect((await S.api.get('/muse/photos')).body.photos).toHaveLength(before + 1);
  });

  it('suggests a weekly post once a service brings in three bookings; yes and no are kept', async () => {
    await sql(`UPDATE bookings SET post_id = (SELECT id FROM muse_posts WHERE status = 'posted' AND service_id IS NOT NULL LIMIT 1)`);
    const s = (await S.api.get('/muse/results')).body.suggest;
    expect(s.on).toBe(false);
    await S.api.post('/muse/suggestion', { serviceId: s.serviceId, yes: true }).expect(201);
    expect((await S.api.get('/muse/results')).body.suggest.on).toBe(true);
    await sql(`DELETE FROM muse_posts WHERE status <> 'posted'`);
    await sql(`UPDATE muse_settings SET planned_at = NULL`);
    await S.api.post('/muse/plan').expect(201);
    expect((await S.api.get('/muse')).body.posts.some((p: any) => p.why.key === 'muse.why.weekly')).toBe(true);
    await S.api.post('/muse/suggestion', { serviceId: s.serviceId, yes: false }).expect(201);
    expect((await S.api.get('/muse/results')).body.suggest).toBeNull();
  });

  it('Plus: only a few posts a month; staff and other businesses cannot see them', async () => {
    const id = (await S.api.get('/muse')).body.posts.find((p: any) => p.status === 'draft').id;
    const other = await onboard(app, 'salon', 'Other');
    await other.api.get(`/muse/posts/${id}`).expect(404);
    await other.api.post(`/muse/posts/${id}/skip`).expect(404);
    await db.adminTx((tx) => tx.q(`UPDATE businesses SET plan_id = (SELECT id FROM plans WHERE code = 'plus') WHERE id = $1`, [S.businessId]));
    expect((await S.api.upload(`/muse/posts/${id}/approve`, pic).expect(402)).body.error.code).toBe('post_limit');
  });
});
