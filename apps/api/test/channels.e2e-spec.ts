/**
 * WhatsApp, Messenger and Instagram through Meta: connecting, signed webhooks,
 * messages landing in the inbox with Aria answering, delivery under Meta's 24-hour
 * rule, opt-outs, and isolation between businesses. Meta's API is mocked.
 */
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createHmac } from 'node:crypto';
import { splitForInstagram } from '../src/channels/meta';
import { MetaChannelsService } from '../src/channels/meta.service';
import { bootApp, onboard, api, upgrade } from './helpers';
import { JobsService } from '../src/jobs/jobs.service';
import { DbService } from '../src/db/db.service';
import { ChannelsService } from '../src/channels/channels.service';
import { AiService } from '../src/ai/ai.service';
import { text } from '../src/ai/fake.provider';
import { TranscribeService } from '../src/voice/transcribe.service';

const SECRET = 'test-meta-app-secret';
const VERIFY = 'test-verify-token';

let subscriptions: any[] = [];
describe('Meta channels (WhatsApp, Messenger, Instagram)', () => {
  let app: NestExpressApplication;
  let jobs: JobsService;
  let db: DbService;
  const realFetch = global.fetch;
  const oauthUrls: string[] = [];
  let sent: { url: string; body: any }[] = [];
  let seq = 0;
  let a: Awaited<ReturnType<typeof onboard>>;
  let b: Awaited<ReturnType<typeof onboard>>;
  const http = () => request(app.getHttpServer());

  /** Posts a webhook body signed like Meta does. */
  const hook = (body: object, secret = SECRET) => {
    const raw = JSON.stringify(body);
    const sig = `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
    return http().post('/webhooks/meta').set('content-type', 'application/json').set('x-hub-signature-256', sig).send(raw);
  };
  const waMessage = (phoneNumberId: string, from: string, id: string, body: string, name = 'Kavya') => ({
    object: 'whatsapp_business_account',
    entry: [{ id: 'waba', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: phoneNumberId }, contacts: [{ wa_id: from, profile: { name } }], messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'text', text: { body } }] } }] }],
  });
  const tenant = (businessId: string, fn: (tx: any) => Promise<any>): Promise<any> => db.withTenant(businessId, fn);

  beforeAll(async () => {
    process.env.META_APP_SECRET = SECRET;
    process.env.META_VERIFY_TOKEN = VERIFY;
    process.env.META_APP_ID = '424242';
    process.env.META_WA_CONFIG_ID = 'cfg-wa';
    process.env.META_LOGIN_CONFIG_ID = 'cfg-pages';
    global.fetch = (async (url: string, init?: any) => {
      const u = String(url);
      // Voice notes: the media file itself (WhatsApp serves it from a separate host, with the token).
      if (u.startsWith('https://lookaside.fbsbx.com/')) return new Response(new Uint8Array([0x4f, 0x67, 0x67, 0x53, 1, 2, 3, 4]), { status: 200, headers: { 'content-type': 'audio/ogg' } });
      if (!u.startsWith('https://graph.facebook.com/')) return realFetch(url as any, init);
      if (/\/MEDIA\d+$/.test(u)) return new Response(JSON.stringify({ url: 'https://lookaside.fbsbx.com/whatsapp_business/attachments/?mid=1', mime_type: 'audio/ogg; codecs=opus' }), { status: 200 });
      if (/\/424242\/subscriptions$/.test(u) && !init?.body) return new Response(JSON.stringify({ data: subscriptions }), { status: 200 });
      const body = init?.body ? JSON.parse(init.body) : null;
      if (init?.method === 'POST') sent.push({ url: u, body });
      const ok = (d: object) => new Response(JSON.stringify(d), { status: 200 });
      if (u.includes('/oauth/access_token')) oauthUrls.push(u);
      if (u.includes('/debug_token?')) return ok({ data: { granular_scopes: [{ scope: 'whatsapp_business_management', target_ids: u.includes('input_token=EAAG') ? ['8890001'] : u.includes('input_token=NOIDS') ? [] : ['8890009'] }, { scope: 'business_management' }] } });
      if (u.includes('/8890009/phone_numbers')) return ok({ data: [{ id: '7790009', display_phone_number: '+91 98450 11111' }] });
      if (u.includes('/8890001/phone_numbers')) return ok({ data: [{ id: '1110001' }] });
      if (/\/subscribed_apps$/.test(u)) return ok({ success: true });
      if (/\/messages$/.test(u)) return ok(body?.messaging_product ? { messages: [{ id: `wamid.out${++seq}` }] } : { recipient_id: body.recipient.id, message_id: `mid.out${++seq}` });
      if (/fields=display_phone_number/.test(u)) {
        if (u.includes('/999')) return new Response(JSON.stringify({ error: { message: 'Invalid OAuth access token.' } }), { status: 401 });
        return ok({ display_phone_number: '+91 98450 00000', verified_name: 'Glow' });
      }
      if (/fields=name$/.test(u)) return ok({ name: 'Glow Page' });
      if (u.includes('/oauth/access_token')) return u.includes('code=bad-code-123') ? new Response(JSON.stringify({ error: { message: 'Invalid verification code' } }), { status: 400 }) : ok({ access_token: 'BIZ-TOKEN', token_type: 'bearer' });
      if (/\/register$/.test(u)) return ok({ success: true });
      if (u.includes('/me/accounts')) return ok({ data: [{ id: '3330003', name: 'Wave Salon Page', access_token: 'PAGE-TOKEN', instagram_business_account: { id: '4440004', username: 'wavesalon' } }] });
      if (u.includes('fields=username')) return ok({ username: 'wavesalon' });
      if (/fields=first_name/.test(u)) return ok({ first_name: 'Ravi', last_name: 'Shetty' });
      return ok({});
    }) as any;
    app = await bootApp();
    jobs = app.get(JobsService);
    db = app.get(DbService);
    a = await onboard(app, 'salon', 'Wave Salon');
    b = await onboard(app, 'gym', 'Wave Gym');
    // Messaging channels are on paid plans.
    await upgrade(app, [a.businessId, b.businessId]);
  });
  afterAll(async () => {
    global.fetch = realFetch;
    delete process.env.META_APP_SECRET;
    delete process.env.META_VERIFY_TOKEN;
    delete process.env.META_APP_ID;
    delete process.env.META_WA_CONFIG_ID;
    delete process.env.META_LOGIN_CONFIG_ID;
    await app.close();
  });
  beforeEach(() => {
    sent = [];
    jobs.pending.length = 0;
  });

  it("answers Meta's webhook check only with the right verify token", async () => {
    const ok = await http().get('/webhooks/meta').query({ 'hub.mode': 'subscribe', 'hub.verify_token': VERIFY, 'hub.challenge': '12345' }).expect(200);
    expect(ok.text).toBe('12345');
    await http().get('/webhooks/meta').query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': '1' }).expect(403);
  });

  it('points Meta at this server by itself, once, and keeps what else the app listens to', async () => {
    const svc = app.get(MetaChannelsService);
    const before = process.env.API_PUBLIC_URL;
    process.env.API_PUBLIC_URL = 'https://api.orbit.example/';
    subscriptions = [{ object: 'page', callback_url: 'https://old.example/webhooks/meta', active: true, fields: [{ name: 'feed' }, { name: 'messages' }] }];
    try {
      expect((await svc.webhooks()).map((r) => [r.object, r.ok, r.changed])).toEqual([['whatsapp_business_account', true, true], ['page', true, true], ['instagram', true, true]]);
      const page = sent.find((x) => x.body?.object === 'page')!;
      expect(page.body).toMatchObject({ callback_url: 'https://api.orbit.example/webhooks/meta', fields: 'feed,messages', verify_token: VERIFY });
      sent = [];
      subscriptions = ['whatsapp_business_account', 'page', 'instagram'].map((object) => ({ object, callback_url: 'https://api.orbit.example/webhooks/meta', active: true, fields: [{ name: 'messages' }] }));
      await svc.webhooks();
      expect(sent).toEqual([]);
      // No token of our own set: Orbit makes one, and its own address accepts that one only.
      delete process.env.META_VERIFY_TOKEN;
      subscriptions = [];
      await svc.webhooks();
      const token = sent[0].body.verify_token;
      expect(token).toMatch(/^[0-9a-f]{40}$/);
      await http().get('/webhooks/meta').query({ 'hub.mode': 'subscribe', 'hub.verify_token': token, 'hub.challenge': '9' }).expect(200);
      await http().get('/webhooks/meta').query({ 'hub.mode': 'subscribe', 'hub.verify_token': '', 'hub.challenge': '9' }).expect(403);
    } finally {
      process.env.META_VERIFY_TOKEN = VERIFY;
      if (before === undefined) delete process.env.API_PUBLIC_URL; else process.env.API_PUBLIC_URL = before;
    }
  });

  it('connects WhatsApp after checking the details with Meta', async () => {
    const bad = await a.api.post('/channels/whatsapp/connect', { phoneNumberId: '99900011', accessToken: 'x'.repeat(30) });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('meta_check_failed');
    const r = await a.api.post('/channels/whatsapp/connect', { phoneNumberId: '1110001', accessToken: 'EAAG'.padEnd(40, 'x') }).expect(201);
    expect(r.body.account).toBe('Glow · +91 98450 00000');
    // Meta is told to send this account's messages to Orbit; found from the token, or asked for.
    expect(sent.some((x) => x.url.endsWith('/8890001/subscribed_apps'))).toBe(true);
    const noIds = { phoneNumberId: '1110001', accessToken: 'NOIDS'.padEnd(40, 'x') };
    expect((await a.api.post('/channels/whatsapp/connect', noIds)).body.error.code).toBe('waba_needed');
    await a.api.post('/channels/whatsapp/connect', { ...noIds, wabaId: '8890055' }).expect(201);
    expect(sent.some((x) => x.url.endsWith('/8890055/subscribed_apps'))).toBe(true);
    const powers = (await a.api.get('/powers').expect(200)).body;
    expect(powers.find((p: any) => p.type === 'whatsapp')).toMatchObject({ available: true, form: 'meta', connection: { status: 'connected', account: 'Glow · +91 98450 00000' } });
    // The token is stored encrypted, never as text.
    const row = await tenant(a.businessId, (tx) => tx.one(`SELECT encode(encrypted_tokens, 'escape') AS t FROM power_connections WHERE power_type = 'whatsapp' AND status = 'connected'`));
    expect(row.t).not.toContain('EAAG');
  });

  it('a WhatsApp message lands in the inbox, Aria answers, and the reply goes out on WhatsApp', async () => {
    await hook(waMessage('1110001', '919845011111', 'wamid.in1', 'What are your timings?')).expect(200);
    const conv = await tenant(a.businessId, (tx) =>
      tx.one(`SELECT cv.id, cv.channel, cv.external_thread_id, c.name, c.phone, c.consent FROM conversations cv JOIN customers c ON c.id = cv.customer_id WHERE cv.external_thread_id = '919845011111'`),
    );
    expect(conv).toMatchObject({ channel: 'whatsapp', name: 'Kavya', phone: '+919845011111' });
    expect(conv.consent.whatsapp).toBe(true);

    await jobs.runDue(Date.now(), ['channels.reply']);
    await jobs.runDue(Date.now(), ['powers.deliver']);
    const wa = sent.filter((s) => s.url.endsWith('/1110001/messages'));
    expect(wa).toHaveLength(1);
    expect(wa[0].body).toMatchObject({ messaging_product: 'whatsapp', to: '919845011111', type: 'text' });
    const out = await tenant(a.businessId, (tx) => tx.one(`SELECT delivery_status, channel_message_id FROM messages WHERE conversation_id = $1 AND direction = 'out' ORDER BY created_at DESC LIMIT 1`, [conv.id]));
    expect(out).toMatchObject({ delivery_status: 'sent' });

    // Meta reports delivery; the same message delivered twice is stored once.
    const wamid = out.channel_message_id.replace(/^wa:/, '');
    await hook({ object: 'whatsapp_business_account', entry: [{ changes: [{ value: { metadata: { phone_number_id: '1110001' }, statuses: [{ id: wamid, status: 'delivered' }] } }] }] }).expect(200);
    expect((await tenant(a.businessId, (tx) => tx.one(`SELECT delivery_status FROM messages WHERE channel_message_id = $1`, [out.channel_message_id]))).delivery_status).toBe('delivered');
    await hook(waMessage('1110001', '919845011111', 'wamid.in1', 'What are your timings?')).expect(200);
    const n = await tenant(a.businessId, (tx) => tx.one(`SELECT count(*)::int AS n FROM messages WHERE channel_message_id = 'wa:wamid.in1'`));
    expect(n.n).toBe(1);
  });

  it('a photo from the owner on WhatsApp is saved for Muse, once; the same photo from a customer is not', async () => {
    await upgrade(app, a.businessId);
    await tenant(a.businessId, (tx) => tx.q(`UPDATE agents SET enabled = true WHERE agent_key = 'muse'`));
    await db.adminTx((tx) => tx.q(`UPDATE users SET phone = '+919845011223' WHERE id = $1`, [a.owner.userId]));
    const photo = (id: string, from: string) => ({
      object: 'whatsapp_business_account',
      entry: [{ id: 'waba', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '1110001' }, contacts: [{ wa_id: from, profile: { name: 'X' } }], messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'image', image: { id: 'MEDIA9', mime_type: 'image/jpeg' } }] } }] }],
    });
    const count = () => tenant(a.businessId, async (tx) => (await tx.one(`SELECT (SELECT count(*)::int FROM muse_photos) AS photos, (SELECT count(*)::int FROM conversations) AS chats`)));
    const before = await count();
    await hook(photo('wamid.p1', '919845011223')).expect(200);
    await hook(photo('wamid.p1', '919845011223')).expect(200);
    expect(await count()).toEqual({ photos: before.photos + 1, chats: before.chats });
    await hook(photo('wamid.p2', '919845099887')).expect(200);
    expect((await count()).photos).toBe(before.photos + 1);
  });

  describe('voice notes', () => {
    const voice = (id: string, from: string, media: string) => ({
      object: 'whatsapp_business_account',
      entry: [{ id: 'waba', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '1110001' }, contacts: [{ wa_id: from, profile: { name: 'Lakshmi' } }], messages: [{ from, id, timestamp: String(Math.floor(Date.now() / 1000)), type: 'audio', audio: { id: media, mime_type: 'audio/ogg; codecs=opus', voice: true } }] } }] }],
    });
    const stt = () => app.get(TranscribeService).fake!;
    const lastIn = (from: string) => tenant(a.businessId, (tx) => tx.one(`SELECT m.body, m.meta, m.language FROM messages m JOIN conversations cv ON cv.id = m.conversation_id WHERE cv.external_thread_id = $1 AND m.direction = 'in' ORDER BY m.created_at DESC LIMIT 1`, [from]));

    it('a Hindi voice note is kept as audio and understood as text; Aria answers it like a message', async () => {
      stt().queue.push({ text: 'कल शाम को हेयरकट का टाइम है क्या?', language: 'hi', confidence: 0.91 });
      await hook(voice('wamid.v1', '919845077777', 'MEDIA1')).expect(200);
      const m = await lastIn('919845077777');
      expect(m.body).toBe('कल शाम को हेयरकट का टाइम है क्या?');
      expect(m.language).toBe('hi');
      expect(m.meta.voice).toMatchObject({ heard: true, language: 'hi', confidence: 0.91, fileId: expect.any(String) });
      const f = await tenant(a.businessId, (tx) => tx.one(`SELECT purpose, mime FROM files WHERE id = $1`, [m.meta.voice.fileId]));
      expect(f).toEqual({ purpose: 'voice', mime: 'audio/ogg' });
      // The owner can play it in the inbox.
      const audio = await a.api.get(`/files/${m.meta.voice.fileId}`).expect(200);
      expect(audio.headers['content-type']).toBe('audio/ogg');
      const ai = app.get(AiService).fake!;
      ai.reset();
      await jobs.runDue(Date.now(), ['channels.reply']);
      expect(ai.calls[0].tools.map((t: any) => t.name)).toContain('create_booking');
    });

    it('not sure what was said: Aria checks with one question and changes nothing', async () => {
      stt().queue.push({ text: 'cancel my... tomorrow', language: 'en', confidence: 0.31 });
      await hook(voice('wamid.v2', '919845088888', 'MEDIA2')).expect(200);
      const ai = app.get(AiService).fake!;
      ai.reset();
      ai.script = () => [text('Just to check: do you want to cancel your booking tomorrow?')];
      await jobs.runDue(Date.now(), ['channels.reply']);
      const names = ai.calls[0].tools.map((t: any) => t.name);
      expect(names).not.toContain('cancel_booking');
      expect(names).not.toContain('create_booking');
      expect(JSON.stringify(ai.calls[0].messages)).toContain('the transcript may be wrong');
    });

    it('could not be heard at all: asks the customer to send it again or type it', async () => {
      stt().queue.push({ text: '' });
      await hook(voice('wamid.v3', '919845099999', 'MEDIA3')).expect(200);
      expect((await lastIn('919845099999')).meta.voice).toMatchObject({ heard: false });
      await jobs.runDue(Date.now(), ['channels.reply']);
      const out = await tenant(a.businessId, (tx) => tx.one(`SELECT m.body FROM messages m JOIN conversations cv ON cv.id = m.conversation_id WHERE cv.external_thread_id = '919845099999' AND m.direction = 'out' ORDER BY m.created_at DESC LIMIT 1`));
      expect(out.body).toMatch(/could not hear your voice note/);
    });
  });

  it('rejects webhooks without a valid signature', async () => {
    await hook(waMessage('1110001', '919845022222', 'wamid.forged', 'hi'), 'not-the-secret').expect(401);
    await http().post('/webhooks/meta').send(waMessage('1110001', '919845022222', 'wamid.forged2', 'hi')).expect(401);
    const n = await tenant(a.businessId, (tx) => tx.one(`SELECT count(*)::int AS n FROM conversations WHERE external_thread_id = '919845022222'`));
    expect(n.n).toBe(0);
  });

  it("follows WhatsApp's 24-hour rule: free text inside, approved template after, a clear reason otherwise", async () => {
    await hook(waMessage('1110001', '919845033333', 'wamid.old', 'Hello')).expect(200);
    const conv = await tenant(a.businessId, async (tx) => {
      const c = await tx.one(`SELECT id FROM conversations WHERE external_thread_id = '919845033333'`);
      await tx.q(`UPDATE messages SET created_at = now() - interval '2 days' WHERE conversation_id = $1`, [c.id]);
      return c;
    });
    const owner = api(app, a.owner.token, a.businessId);
    await owner.post(`/inbox/${conv.id}/reply`, { body: 'Hi Kavya, your appointment is tomorrow' }).expect(201);
    await jobs.runDue(Date.now(), ['powers.deliver']);
    const failed = await tenant(a.businessId, (tx) => tx.one(`SELECT delivery_status, delivery_error FROM messages WHERE conversation_id = $1 AND direction = 'out' ORDER BY created_at DESC LIMIT 1`, [conv.id]));
    expect(failed.delivery_status).toBe('failed');
    expect(failed.delivery_error).toMatch(/24 hours.*template/);

    // With an approved template set up, the message goes out as that template.
    await a.api.post('/channels/whatsapp/connect', { phoneNumberId: '1110001', accessToken: 'EAAG'.padEnd(40, 'x'), templateName: 'orbit_update', templateLanguage: 'en' }).expect(201);
    await owner.post(`/inbox/${conv.id}/reply`, { body: 'Hi Kavya, your appointment is tomorrow' }).expect(201);
    await jobs.runDue(Date.now(), ['powers.deliver']);
    const tpl = sent.find((s) => s.body?.type === 'template');
    expect(tpl?.body.template).toMatchObject({ name: 'orbit_update', language: { code: 'en' }, components: [{ type: 'body', parameters: [{ type: 'text', text: 'Hi Kavya, your appointment is tomorrow' }] }] });
  });

  it('STOP opts the customer out (confirmed, no Aria reply), and Orbit then never messages them there', async () => {
    await hook(waMessage('1110001', '919845044444', 'wamid.stop', 'STOP')).expect(200);
    expect(jobs.pending.filter((j) => j.name === 'channels.reply')).toHaveLength(0);
    const c = await tenant(a.businessId, (tx) => tx.one(`SELECT id, name, phone, email, consent, opted_out_at FROM customers WHERE phone = '+919845044444'`));
    expect(c.opted_out_at.whatsapp).toBeTruthy();
    const r = await tenant(a.businessId, (tx) => app.get(ChannelsService).deliver(tx, 'whatsapp', { customer: c, body: 'Offer!', agent: 'spark' }));
    expect(r.channel).not.toBe('whatsapp');
  });

  it('Orbit can start a WhatsApp conversation (reminders, the owner asking Orbit)', async () => {
    const c = await tenant(a.businessId, (tx) => tx.one(`INSERT INTO customers (name, phone, consent) VALUES ('Nisha', '+919845055555', '{"whatsapp": true}') RETURNING id, name, phone, email, consent, opted_out_at`));
    const r = await tenant(a.businessId, (tx) => app.get(ChannelsService).deliver(tx, 'whatsapp', { customer: c, body: 'See you at 4 pm today!', agent: 'nudge' }));
    expect(r).toMatchObject({ delivered: true, channel: 'whatsapp' });
    await jobs.runDue(Date.now(), ['powers.deliver']);
    // Nobody has written in 24 hours, so it goes as the approved template.
    expect(sent.find((s) => s.body?.to === '919845055555')?.body.type).toBe('template');
  });

  it('Messenger: a new person becomes a customer with their name; replies follow the 24-hour and 7-day rules', async () => {
    await a.api.post('/channels/messenger/connect', { pageId: '2220002', accessToken: 'EAAG'.padEnd(40, 'p') }).expect(201);
    expect(sent.some((s) => s.url.endsWith('/2220002/subscribed_apps'))).toBe(true);
    const msg = (id: string, t: string) => ({ object: 'page', entry: [{ id: '2220002', messaging: [{ sender: { id: 'psid-77' }, recipient: { id: '2220002' }, timestamp: Date.now(), message: { mid: id, text: t } }] }] });
    await hook(msg('m_1', 'Do you do bridal makeup?')).expect(200);
    const conv = await tenant(a.businessId, (tx) =>
      tx.one(`SELECT cv.id, c.name FROM conversations cv JOIN customers c ON c.id = cv.customer_id JOIN customer_identities i ON i.customer_id = c.id WHERE i.channel = 'messenger' AND i.external_id = 'psid-77'`),
    );
    expect(conv.name).toBe('Ravi Shetty');
    // Echoes of the page's own messages are ignored.
    await hook({ object: 'page', entry: [{ id: '2220002', messaging: [{ sender: { id: '2220002' }, recipient: { id: 'psid-77' }, message: { mid: 'm_echo', text: 'echo', is_echo: true } }] }] }).expect(200);

    const owner = api(app, a.owner.token, a.businessId);
    await owner.post(`/inbox/${conv.id}/reply`, { body: 'Yes we do!' }).expect(201);
    await jobs.runDue(Date.now(), ['powers.deliver']);
    expect(sent.find((s) => s.url.endsWith('/2220002/messages'))?.body).toMatchObject({ recipient: { id: 'psid-77' }, messaging_type: 'RESPONSE' });

    // After 24 hours only a person may reply, tagged HUMAN_AGENT.
    await tenant(a.businessId, (tx) => tx.q(`UPDATE messages SET created_at = now() - interval '3 days' WHERE conversation_id = $1 AND direction = 'in'`, [conv.id]));
    sent = [];
    await owner.post(`/inbox/${conv.id}/reply`, { body: 'Following up' }).expect(201);
    await jobs.runDue(Date.now(), ['powers.deliver']);
    expect(sent[0].body).toMatchObject({ messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' });
  });

  it("keeps businesses apart: one business's number cannot be claimed by another, and its messages never reach it", async () => {
    const r = await b.api.post('/channels/whatsapp/connect', { phoneNumberId: '1110001', accessToken: 'EAAG'.padEnd(40, 'y') });
    expect(r.status).toBe(409);
    await hook(waMessage('1110001', '919845066666', 'wamid.iso', 'hello')).expect(200);
    const inB = await tenant(b.businessId, (tx) => tx.one(`SELECT count(*)::int AS n FROM conversations WHERE external_thread_id = '919845066666'`));
    const inA = await tenant(a.businessId, (tx) => tx.one(`SELECT count(*)::int AS n FROM conversations WHERE external_thread_id = '919845066666'`));
    expect([inA.n, inB.n]).toEqual([1, 0]);
    // A number nobody connected is dropped quietly (Meta still gets a 200).
    await hook(waMessage('5550005', '919845077777', 'wamid.nobody', 'hello')).expect(200);
  });

  it('disconnecting stops routing: later messages are ignored', async () => {
    const powers = (await a.api.get('/powers').expect(200)).body;
    const id = powers.find((p: any) => p.type === 'messenger').connection.id;
    await a.api.delete(`/powers/${id}`).expect(200);
    await hook({ object: 'page', entry: [{ id: '2220002', messaging: [{ sender: { id: 'psid-88' }, recipient: { id: '2220002' }, timestamp: Date.now(), message: { mid: 'm_after', text: 'hi' } }] }] }).expect(200);
    const n = await tenant(a.businessId, (tx) => tx.one(`SELECT count(*)::int AS n FROM messages WHERE channel_message_id = 'fbm:m_after'`));
    expect(n.n).toBe(0);
  });

  it('Aria still answers on WhatsApp when the AI is scripted (sanity check of the reply job)', async () => {
    const fake = app.get(AiService).fake!;
    fake.script = () => [text('Namaste! We are open 10 to 8.')];
    try {
      await hook(waMessage('1110001', '919845088888', 'wamid.aria', 'Namaste')).expect(200);
      await jobs.runDue(Date.now(), ['channels.reply']);
      await jobs.runDue(Date.now(), ['powers.deliver']);
      expect(sent.find((s) => s.body?.to === '919845088888')?.body.text.body).toBe('Namaste! We are open 10 to 8.');
    } finally {
      fake.reset();
    }
  });

  it('one-click WhatsApp: the code from Meta\'s popup becomes a connection with no tokens typed', async () => {
    const setup = (await b.api.get('/channels/meta/setup').expect(200)).body;
    expect(setup).toMatchObject({ oneClick: { whatsapp: true, pages: true }, appId: '424242', whatsappConfigId: 'cfg-wa', loginConfigId: 'cfg-pages' });
    const bad = await b.api.post('/channels/whatsapp/signup', { code: 'bad-code-123', phoneNumberId: '7770007', wabaId: '8880008' });
    expect(bad.body.error.code).toBe('meta_check_failed');
    const r = await b.api.post('/channels/whatsapp/signup', { code: 'good-code-123', phoneNumberId: '7770007', wabaId: '8880008' }).expect(201);
    expect(r.body.account).toBe('Glow · +91 98450 00000');
    expect(sent.some((x) => x.url.endsWith('/8880008/subscribed_apps'))).toBe(true);
    const reg = sent.find((x) => x.url.endsWith('/7770007/register'));
    expect(reg?.body).toMatchObject({ messaging_product: 'whatsapp' });
    expect(reg?.body.pin).toMatch(/^\d{6}$/);
    // Messages to that number now reach business B.
    await hook(waMessage('7770007', '919845099999', 'wamid.oneclick', 'hi')).expect(200);
    const n = await tenant(b.businessId, (tx) => tx.one(`SELECT count(*)::int AS n FROM conversations WHERE external_thread_id = '919845099999'`));
    expect(n.n).toBe(1);
    // The reminder template can be set afterwards.
    await b.api.post('/channels/whatsapp/settings', { templateName: 'orbit_update', templateLanguage: 'en' }).expect(201);
  });

  it('one-click WhatsApp on a phone: back from Meta\'s sign-in page, Orbit finds the number itself', async () => {
    const back = 'https://orbit.example/connect/meta';
    // Only Orbit's own return page is accepted as the address Meta came back to.
    for (const bad of ['https://evil.example/steal', 'http://orbit.example/connect/meta', `${back}?x=1`]) {
      expect((await a.api.post('/channels/whatsapp/signup', { code: 'good-code-789', redirectUri: bad })).body.error.code).toBe('invalid_input');
    }
    const r = await a.api.post('/channels/whatsapp/signup', { code: 'good-code-789', redirectUri: back }).expect(201);
    expect(r.body.ok).toBe(true);
    // The code is swapped with the same return address, as Meta requires for a redirect sign-in.
    expect(new URL(oauthUrls[oauthUrls.length - 1]).searchParams.get('redirect_uri')).toBe(back);
    expect(sent.some((x) => x.url.endsWith('/8890009/subscribed_apps'))).toBe(true);
    expect(sent.some((x) => x.url.endsWith('/7790009/register'))).toBe(true);
    const powers = (await a.api.get('/powers').expect(200)).body;
    expect(powers.find((p: any) => p.type === 'whatsapp').connection).toMatchObject({ status: 'connected' });
    // Facebook sign-in by redirect works the same way.
    const login = (await a.api.post('/channels/pages/login', { code: 'good-code-790', redirectUri: back }).expect(201)).body;
    expect(login.pages[0]).toMatchObject({ id: '3330003' });
  });

  describe("Instagram's own login (no Facebook)", () => {
    const IG = '17840000000000001';
    const calls: { url: URL; method: string; body: any; auth: string }[] = [];
    let threads: Record<string, any[]> = {};
    let subscribeOk = true;
    let expired = false;
    let outer: typeof fetch;
    const now = () => new Date(Date.now() + 1000).toISOString();
    const theirs = (id: string, message: string, from = 'igsid-77') => ({ id, created_time: now(), message, from: { id: from, username: 'priya.k' } });
    const sweep = async () => { await app.get(MetaChannelsService).instagramSweep(); await jobs.runDue(Date.now() + 1000); };
    const row = () => tenant(a.businessId, (tx) => tx.one(`SELECT * FROM power_connections WHERE power_type = 'instagram' AND status <> 'disconnected'`));
    const replies = () => calls.filter((c) => c.url.pathname.endsWith('/messages') && c.method === 'POST');
    beforeAll(() => {
      process.env.INSTAGRAM_APP_ID = '515151';
      process.env.INSTAGRAM_APP_SECRET = 'ig-secret';
      outer = global.fetch;
      global.fetch = (async (input: string, init?: any) => {
        if (!/^https:\/\/(api|graph)\.instagram\.com\//.test(String(input))) return outer(input as any, init);
        const url = new URL(String(input));
        const body = init?.body instanceof URLSearchParams ? Object.fromEntries(init.body) : init?.body ? JSON.parse(init.body) : null;
        calls.push({ url, method: init?.method ?? 'GET', body, auth: init?.headers?.authorization ?? '' });
        const ok = (d: object, status = 200) => new Response(JSON.stringify(d), { status });
        if (expired) return ok({ error: { message: 'Session has expired', code: 190 } }, 400);
        const p = url.pathname.replace(/^\/v[\d.]+/, '');
        if (p === '/oauth/access_token') return body.code === 'bad-code-12345' ? ok({ error_type: 'OAuthException', code: 400, error_message: 'Matching code was not found or was already used' }, 400) : ok({ access_token: 'IG-SHORT', user_id: 1, permissions: body.code === 'no-messages-12' ? 'instagram_business_basic' : 'instagram_business_basic,instagram_business_manage_messages' });
        if (p === '/access_token') return ok({ access_token: 'IG-LONG', token_type: 'bearer', expires_in: 5183944 });
        if (p === '/refresh_access_token') return ok({ access_token: 'IG-FRESH', expires_in: 5183944 });
        if (p === '/me') return ok({ user_id: IG, username: 'orbit_bingo', id: '999' });
        if (p === `/${IG}/subscribed_apps`) return subscribeOk ? ok({ success: true }) : ok({ error: { message: 'App must be published', code: 10 } }, 400);
        if (p === '/me/conversations') return ok({ data: Object.keys(threads).map((id) => ({ id, updated_time: now() })) });
        if (p === '/igsid-77') return ok({ name: 'Priya K', username: 'priya.k' });
        if (p === `/${IG}/messages`) return ok({ recipient_id: body.recipient.id, message_id: `igout${++seq}` });
        if (threads[p.slice(1)]) return ok({ id: p.slice(1), messages: { data: [...threads[p.slice(1)]].reverse().map(({ id, created_time }) => ({ id, created_time })) } });
        const m = Object.values(threads).flat().find((x) => x.id === p.slice(1));
        return m ? ok(m) : ok({ error: { message: `unexpected ${p}` } }, 404);
      }) as any;
    });
    afterAll(() => { global.fetch = outer; delete process.env.INSTAGRAM_APP_ID; delete process.env.INSTAGRAM_APP_SECRET; });
    beforeEach(() => { calls.length = 0; expired = false; });

    it('signs in on Instagram and connects; the browser never sees a token', async () => {
      const setup = (await a.api.get('/channels/meta/setup').expect(200)).body;
      expect(setup).toMatchObject({ instagramAppId: '515151', oneClick: { instagram: true } });
      expect(JSON.stringify(setup)).not.toContain('ig-secret');
      const redirectUri = 'https://orbit.example/connect/meta';
      const bad = await a.api.post('/channels/instagram/login', { code: 'bad-code-12345', redirectUri });
      expect(bad.body.error.message).toContain('already used');
      const no = await a.api.post('/channels/instagram/login', { code: 'no-messages-12', redirectUri });
      expect(no.body.error.message).toContain('manage messages');
      subscribeOk = false; // The app is not published yet: still connects.
      const r = await a.api.post('/channels/instagram/login', { code: 'good-code-789#_', redirectUri }).expect(201);
      expect(r.body.account).toBe('@orbit_bingo');
      expect(JSON.stringify(r.body)).not.toContain('IG-LONG');
      const swap = calls.filter((c) => c.url.hostname === 'api.instagram.com').at(-1)!;
      expect(swap.body).toEqual({ client_id: '515151', client_secret: 'ig-secret', grant_type: 'authorization_code', redirect_uri: redirectUri, code: 'good-code-789' });
      const c = await row();
      expect(c.external_account).toBe(IG);
      expect(new Date(c.token_expires_at).getTime()).toBeGreaterThan(Date.now() + 59 * 86400_000);
    });

    it('fetches new messages until Meta sends them; Aria answers once, on Instagram', async () => {
      threads = { t1: [{ ...theirs('old1', 'From last week'), created_time: new Date(Date.now() - 7 * 86400_000).toISOString() }, theirs('m1', 'What are your timings?')] };
      subscribeOk = true;
      await sweep();
      expect(replies()).toHaveLength(1);
      expect(replies()[0].auth).toBe('Bearer IG-LONG');
      expect(replies()[0].body.recipient).toEqual({ id: 'igsid-77' });
      expect(Buffer.byteLength(replies()[0].body.message.text)).toBeLessThanOrEqual(1000);
      const got = await tenant(a.businessId, (tx) => tx.q(`SELECT m.body, c.name FROM messages m JOIN conversations v ON v.id = m.conversation_id JOIN customers c ON c.id = v.customer_id WHERE v.channel = 'instagram' AND m.direction = 'in'`));
      expect(got).toEqual([{ body: 'What are your timings?', name: 'Priya K' }]);
      // Aria's own reply shows up in the thread: never answered, and nothing goes out twice.
      threads.t1.push({ id: `igout${seq}`, created_time: now(), message: 'We open at 9', from: { id: 'other-kind-of-id', username: 'orbit_bingo' } });
      calls.length = 0;
      await sweep();
      expect(replies()).toHaveLength(0);
      expect((await row()).settings.subscribed).toBe(true);
    });

    it('stays quiet when the owner already replied from the Instagram app, but keeps the message', async () => {
      threads.t1.push(theirs('m2', 'Is parking free?'), { id: 'phone1', created_time: new Date(Date.now() + 5000).toISOString(), message: 'Yes it is', from: { id: IG, username: 'orbit_bingo' } });
      await sweep();
      expect(replies()).toHaveLength(0);
      expect(await tenant(a.businessId, (tx) => tx.one(`SELECT 1 AS ok FROM messages WHERE channel_message_id = 'ig:m2'`))).toEqual({ ok: 1 });
    });

    it("once Meta sends messages (signed with the Instagram app's secret), Orbit stops fetching", async () => {
      const body = { object: 'instagram', entry: [{ id: IG, messaging: [{ sender: { id: 'igsid-77' }, recipient: { id: IG }, timestamp: Date.now(), message: { mid: 'm3', text: 'Thanks!' } }] }] };
      await hook(body, 'someone-else').expect(401);
      await hook(body, 'ig-secret').expect(200);
      expect((await row()).settings.pushed).toBe(true);
      calls.length = 0;
      await app.get(MetaChannelsService).instagramSweep();
      expect(calls).toHaveLength(0);
    });

    it('renews the token before it runs out, and asks to reconnect when Instagram ended it', async () => {
      await tenant(a.businessId, (tx) => tx.q(`UPDATE power_connections SET token_expires_at = now() + interval '20 days', created_at = now() - interval '40 days' WHERE power_type = 'instagram' AND status = 'connected'`));
      await app.get(MetaChannelsService).instagramSweep();
      expect(calls.map((c) => c.url.pathname)).toEqual(['/refresh_access_token']);
      expect(new Date((await row()).token_expires_at).getTime()).toBeGreaterThan(Date.now() + 59 * 86400_000);
      await tenant(a.businessId, (tx) => tx.q(`UPDATE power_connections SET token_expires_at = now() + interval '5 days' WHERE power_type = 'instagram' AND status = 'connected'`));
      expired = true;
      await app.get(MetaChannelsService).instagramSweep();
      expect(await row()).toMatchObject({ status: 'error', error: 'token_expired' });
    });

    it("connects by hand with only a token from Meta's dashboard", async () => {
      const r = await a.api.post('/channels/instagram/connect', { accessToken: 'IGAA-from-the-dashboard-123', pageId: '', instagramId: '' }).expect(201);
      expect(r.body.account).toBe('@orbit_bingo');
      expect(calls[0].auth).toBe('Bearer IGAA-from-the-dashboard-123');
    });

    it('cuts long replies to what Instagram takes, without losing a letter', () => {
      const long = 'ನಮಸ್ಕಾರ ನಿಮಗೆ ಸ್ವಾಗತ '.repeat(60).trim();
      const parts = splitForInstagram(long);
      expect(parts.length).toBeGreaterThan(1);
      for (const x of parts) expect(Buffer.byteLength(x)).toBeLessThanOrEqual(1000);
      expect(parts.join(' ')).toBe(long);
    });
  });

  describe("Instagram through Meta's Unified login (no Page)", () => {
    const IG = '17840000000000055';
    let c: Awaited<ReturnType<typeof onboard>>;
    let calls: { path: string; url: URL; method: string; body: any; auth: string }[] = [];
    let accounts = [{ id: IG, username: 'orbit_shop' }];
    let inboxOpen = true;
    let strict = false;
    let threads: any[] = [];
    let outer: typeof fetch;
    const redirectUri = 'https://orbit.example/connect/meta';
    const now = () => new Date(Date.now() + 1000).toISOString();
    const row = () => tenant(c.businessId, (tx) => tx.one(`SELECT * FROM power_connections WHERE power_type = 'instagram' AND status <> 'disconnected'`));
    const replies = () => calls.filter((x) => x.path === `/${IG}/messages` && x.method === 'POST');
    beforeAll(async () => {
      process.env.META_IG_CONFIG_ID = '606060';
      c = await onboard(app, 'salon', 'Unified Shop');
      await upgrade(app, c.businessId, 'pro');
      outer = global.fetch;
      global.fetch = (async (input: string, init?: any) => {
        if (!String(input).startsWith('https://graph.facebook.com/')) return outer(input as any, init);
        const url = new URL(String(input));
        const path = url.pathname.replace(/^\/v[\d.]+/, '');
        const body = init?.body ? JSON.parse(init.body) : null;
        calls.push({ path, url, method: init?.method ?? 'GET', body, auth: init?.headers?.authorization ?? '' });
        const ok = (d: object, status = 200) => new Response(JSON.stringify(d), { status });
        if (path === '/oauth/access_token') return strict && url.searchParams.has('redirect_uri') ? ok({ error: { message: 'redirect_uri is not expected' } }, 400) : ok({ access_token: 'EAA-UNIFIED' });
        if (path === '/debug_token') return ok({ data: { expires_at: Math.floor(Date.now() / 1000) + 50 * 86400 } });
        if (path === '/me/permissions') return ok({ data: [{ permission: 'instagram_manage_messages', status: init.headers.authorization.includes('NOMSG') ? 'declined' : 'granted' }] });
        if (path === '/me/assigned_instagram_accounts') return ok({ data: accounts });
        if (path === `/${IG}/conversations`) return inboxOpen ? ok({ data: threads.length ? [{ id: 'ut1', updated_time: now() }] : [] }) : ok({ error: { message: '(#200) The account owner has disabled access to Instagram Direct Messaging Outside of Instagram App.', code: 200 } }, 403);
        if (path === '/17840000000000066/conversations') return ok({ data: [] });
        if (path.endsWith('/subscribed_apps')) return ok({ success: true });
        if (path === '/ut1') return ok({ messages: { data: threads.map(({ id, created_time }) => ({ id, created_time })) } });
        if (path === '/igsid-90') return ok({ name: 'Ravi', username: 'ravi' });
        if (path === `/${IG}/messages`) return ok({ message_id: `uout${++seq}` });
        const m = threads.find((x) => x.id === path.slice(1));
        return m ? ok(m) : ok({ error: { message: `unexpected ${path}` } }, 404);
      }) as any;
    });
    afterAll(() => { global.fetch = outer; delete process.env.META_IG_CONFIG_ID; });
    beforeEach(() => { calls = []; });

    it('one tap: no Instagram keys, no Page; the browser never sees a token', async () => {
      const setup = (await c.api.get('/channels/meta/setup').expect(200)).body;
      expect(setup).toMatchObject({ instagramConfigId: '606060', instagramAppId: null, oneClick: { instagram: true } });
      const r = await c.api.post('/channels/instagram/unified', { code: 'code-from-meta-1', redirectUri }).expect(201);
      expect(r.body).toMatchObject({ ok: true, account: '@orbit_shop' });
      expect(JSON.stringify(r.body)).not.toContain('EAA-UNIFIED');
      expect(calls.find((x) => x.path === '/oauth/access_token')!.url.searchParams.get('client_id')).toBe('424242');
      expect(calls.find((x) => x.path === `/${IG}/subscribed_apps`)!.auth).toBe('Bearer EAA-UNIFIED');
      expect(calls.some((x) => x.path.includes('unified') || x.auth.includes('unified:'))).toBe(false);
      const conn = await row();
      expect(conn.external_account).toBe(IG);
      expect(new Date(conn.token_expires_at).getTime()).toBeGreaterThan(Date.now() + 49 * 86400_000);
    });

    it('fetches messages until Meta sends them, and Aria answers from the Instagram account itself', async () => {
      threads = [{ id: 'u1', created_time: now(), message: 'Are you open today?', from: { id: 'igsid-90', username: 'ravi' } }];
      await app.get(MetaChannelsService).instagramSweep();
      await jobs.runDue(Date.now() + 1000);
      expect(replies()).toHaveLength(1);
      expect(replies()[0]).toMatchObject({ auth: 'Bearer EAA-UNIFIED', body: { recipient: { id: 'igsid-90' } } });
      calls = [];
      const body = { object: 'instagram', entry: [{ id: IG, messaging: [{ sender: { id: 'igsid-90' }, recipient: { id: IG }, timestamp: Date.now(), message: { mid: 'u2', text: 'And tomorrow?' } }] }] };
      await hook(body).expect(200);
      await jobs.runDue(Date.now() + 1000);
      expect(replies()).toHaveLength(1);
      expect((await row()).settings.pushed).toBe(true);
      calls = [];
      await app.get(MetaChannelsService).instagramSweep();
      expect(calls).toHaveLength(0);
    });

    it('asks to reconnect once the sign-in has ended', async () => {
      await tenant(c.businessId, (tx) => tx.q(`UPDATE power_connections SET token_expires_at = now() - interval '1 minute' WHERE power_type = 'instagram' AND status = 'connected'`));
      await app.get(MetaChannelsService).instagramSweep();
      expect(await row()).toMatchObject({ status: 'error', error: 'token_expired' });
    });

    it("connects by hand with only the token from Meta's Unified login page", async () => {
      const no = await c.api.post('/channels/instagram/connect', { accessToken: 'EAA-NOMSG-dashboard-token', pageId: '', instagramId: '' });
      expect(no.body.error.message).toContain('manage messages');
      const r = await c.api.post('/channels/instagram/connect', { accessToken: 'EAA-from-the-dashboard-123', pageId: '', instagramId: '' }).expect(201);
      expect(r.body.account).toBe('@orbit_shop');
      inboxOpen = false;
      const shut = await c.api.post('/channels/instagram/connect', { accessToken: 'EAA-from-the-dashboard-123', pageId: '', instagramId: '' });
      expect(shut.body.error.message).toContain('Allow access to messages');
      expect(await row()).toMatchObject({ status: 'connected' }); // the working connection is kept
      inboxOpen = true;
    });

    it('several accounts shared: the owner picks one', async () => {
      accounts = [{ id: IG, username: 'orbit_shop' }, { id: '17840000000000066', username: 'orbit_two' }];
      strict = true; // Meta refusing the return address in the swap is not the end.
      const r = (await c.api.post('/channels/instagram/unified', { code: 'code-from-meta-2', redirectUri }).expect(201)).body;
      expect(r).toMatchObject({ only: 'instagram', pages: [{ name: '@orbit_shop' }, { name: '@orbit_two' }] });
      expect(JSON.stringify(r)).not.toContain('EAA-UNIFIED');
      const stolen = await a.api.post('/channels/pages/connect', { selection: r.selection, pageId: '17840000000000066', messenger: false, instagram: true });
      expect(stolen.body.error.code).toBe('expired');
      const done = await c.api.post('/channels/pages/connect', { selection: r.selection, pageId: '17840000000000066', messenger: false, instagram: true }).expect(201);
      expect(done.body.connected).toEqual({ instagram: '@orbit_two' });
      accounts = [];
      expect((await c.api.post('/channels/instagram/unified', { code: 'code-from-meta-3', redirectUri })).body.error.code).toBe('no_instagram');
    });
  });

  it('one-click Facebook: pick a Page, connect Messenger and Instagram together', async () => {
    const login = (await b.api.post('/channels/pages/login', { code: 'good-code-456' }).expect(201)).body;
    expect(login.pages).toEqual([{ id: '3330003', name: 'Wave Salon Page', instagram: { id: '4440004', username: 'wavesalon' } }]);
    expect(JSON.stringify(login)).not.toContain('PAGE-TOKEN'); // the browser never sees Page tokens
    // Another business cannot reuse this selection.
    const stolen = await a.api.post('/channels/pages/connect', { selection: login.selection, pageId: '3330003', messenger: true, instagram: false });
    expect(stolen.body.error.code).toBe('expired');
    const r = await b.api.post('/channels/pages/connect', { selection: login.selection, pageId: '3330003', messenger: true, instagram: true }).expect(201);
    expect(r.body.connected).toEqual({ messenger: 'Wave Salon Page', instagram: '@wavesalon' });
    const ig = { object: 'instagram', entry: [{ id: '4440004', messaging: [{ sender: { id: 'igsid-1' }, recipient: { id: '4440004' }, timestamp: Date.now(), message: { mid: 'ig_1', text: 'Price for haircut?' } }] }] };
    await hook(ig).expect(200);
    const n = await tenant(b.businessId, (tx) => tx.one(`SELECT count(*)::int AS n FROM messages WHERE channel_message_id = 'ig:ig_1'`));
    expect(n.n).toBe(1);
  });
});
