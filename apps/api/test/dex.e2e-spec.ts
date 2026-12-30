/** Dex end to end on the server: connecting a laptop, a job with a fake Groq and a fake laptop, asking, stopping, limits, billing, privacy. */
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { DbService } from '../src/db/db.service';
import { DexService } from '../src/dex/dex.service';
import { fit, wakeModels } from '../src/dex/brain';
import { smallTalk } from '../src/dex/talk';
import { BillingService } from '../src/billing/billing.service';
import { api, bootApp, onboard, signIn } from './helpers';
import { FakeGroq, tool, words } from './fake-groq';

const SHOT = `/9j/${Buffer.from('a picture of the screen').toString('base64')}`;
const steps = (s = 'doing') => tool('set_steps', { title: 'Bills to the sheet', doing: 'Filling in the bills sheet', note: 'Bill 1 of 3', steps: [{ t: 'Find the bills', s }] });
type Shop = Awaited<ReturnType<typeof onboard>>;

describe('Dex', () => {
  let app: NestExpressApplication;
  let db: DbService;
  const groq = new FakeGroq();
  const saved = { ...process.env };

  beforeAll(async () => {
    process.env.GROQ_BASE_URL = await groq.start();
    process.env.GROQ_API_KEY = 'test';
    process.env.ORBIT_BILLING_MODE = 'test';
    app = await bootApp();
    db = app.get(DbService);
  });
  afterAll(async () => {
    for (const k of ['GROQ_BASE_URL', 'GROQ_API_KEY', 'ORBIT_BILLING_MODE']) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    await app.close();
    await groq.stop();
  });
  beforeEach(() => { groq.calls = []; groq.answers = []; groq.status = 200; groq.delay = 0; wakeModels(); });
  afterEach(() => expect(groq.wrong).toEqual([]));

  const post = (path: string, body: object, key?: string) => {
    const r = request(app.getHttpServer()).post(path).send(body);
    return key ? r.set('authorization', `Laptop ${key}`) : r;
  };
  async function connect(s: Shop, machine: string = randomUUID(), accept = true) {
    const p = (await post('/dex/pair/start', { name: "Meera's laptop", os: 'windows', machine }).expect(200)).body;
    await s.api.post('/dex/laptop/connect', { code: p.code, allow: true }).expect(201);
    const key = (await post('/dex/pair/poll', { code: p.code, secret: p.secret }).expect(200)).body.key as string;
    const lap = laptop(key);
    await lap.state({ folder: 'Glow Studio', ...(accept ? { accept: true } : {}) });
    return lap;
  }
  const laptop = (key: string) => ({
    key,
    state: async (b: object = {}) => (await post('/dex/app/state', b, key).expect(200)).body,
    step: async (job: string, b: object) => (await post(`/dex/app/jobs/${job}/step`, b, key).expect(200)).body,
    act: (job: string, what: string) => post(`/dex/app/jobs/${job}/act`, { do: what }, key).expect(200),
  });
  const shop = async (name = 'Glow Studio') => { const s = await onboard(app, 'salon', name); return { ...s, lap: await connect(s) }; };
  const look = async (s: Shop) => (await s.api.get('/dex').expect(200)).body;
  const give = async (s: Shop, text = 'Fill the bills sheet') => (await s.api.post('/dex/messages', { text }).expect(201)).body.jobId as string;
  const ok = (r: any) => r.actions.map((a: any) => ({ id: a.id, ...(a.name === 'read_file' ? { image: SHOT } : { text: 'Done.' }) }));

  it('connects one laptop, only after both sides agree, and tells nobody the key', async () => {
    const s = await onboard(app, 'salon', 'Pair Salon');
    const machine = randomUUID();
    const p = (await post('/dex/pair/start', { name: 'My laptop', os: 'windows', machine }).expect(200)).body;
    expect(p.code).toMatch(/^[A-Z]{3}\d{3}$/);
    expect(p.url).toContain(`/dex/connect?c=${p.code}`);
    expect((await post('/dex/pair/poll', { code: p.code, secret: p.secret }).expect(200)).body).toEqual({ status: 'pending' });
    await post('/dex/pair/poll', { code: p.code, secret: 'x'.repeat(43) }).expect(404);
    expect((await s.api.post('/dex/laptop/peek', { code: `${p.code.slice(0, 3)} ${p.code.slice(3)}`.toLowerCase() }).expect(201)).body.name).toBe('My laptop');
    await s.api.post('/dex/laptop/connect', { code: p.code, allow: true }).expect(201);
    await s.api.post('/dex/laptop/connect', { code: p.code, allow: true }).expect(400);
    const lap = laptop((await post('/dex/pair/poll', { code: p.code, secret: p.secret })).body.key);
    expect(await lap.state()).toMatchObject({ business: 'Pair Salon', accepted: false, job: null });
    expect((await look(s)).laptop).toMatchObject({ name: 'My laptop', accepted: false, mine: true });
    // Not agreed on the laptop yet: a job does not start.
    const job = await give(s);
    expect((await look(s)).jobs[0]).toMatchObject({ id: job, status: 'offline' });
    await lap.state({ accept: true });
    expect((await look(s)).laptop).toMatchObject({ accepted: true, on: true });
    // A second laptop is refused; the same one again (new install) replaces the old key.
    const q = (await post('/dex/pair/start', { name: 'Other', os: 'mac', machine: randomUUID() })).body;
    expect((await s.api.post('/dex/laptop/connect', { code: q.code, allow: true }).expect(400)).body.error.message).toContain('one laptop');
    const again = await connect(s, machine);
    await post('/dex/app/state', {}, lap.key).expect(401);
    await again.state();
    // Refused on the phone.
    await s.api.post('/dex/laptop/connect', { code: q.code, allow: false }).expect(201);
    expect((await post('/dex/pair/poll', { code: q.code, secret: q.secret })).body.status).toBe('denied');
    // Disconnect cuts it off at once.
    await s.api.delete('/dex/laptop').expect(200);
    await post('/dex/app/state', {}, again.key).expect(401);
    expect(JSON.stringify(await db.q(`SELECT * FROM dex_pairings WHERE code = $1`, [p.code]))).not.toContain(p.secret);
  });

  it('does a whole job: steps, actions, a yes from the owner, the file, and the result', async () => {
    const s = await shop();
    const job = await give(s);
    expect((await s.lap.state()).job).toMatchObject({ id: job, status: 'queued', seq: 0 });
    groq.answers = [
      [words('On it.'), steps(), tool('look'), tool('press', { n: 1 }), tool('fill', { n: 2, text: '4,250' })],
      [tool('ask_owner', { kind: 'send', title: 'Send this email to Anil?', to: 'anil@example.com', subject: 'Bills', body: 'Sheet attached.', yes: 'Send it' })],
      [tool('press', { n: 1 })],
      [tool('finish', { reply: 'Done. Anil has the sheet.', headline: '3 bills added', total: '₹11,199', facts: [{ label: 'Lakme', value: '₹4,250' }], undo: 'Remove the last 3 rows', file: 'Bills.xlsx' })],
    ];
    let r = await s.lap.step(job, { seq: 0 });
    expect(r).toMatchObject({ status: 'running', seq: 0, grants: [] });
    expect(r.actions.map((a: any) => a.name)).toEqual(['look', 'press', 'fill']);
    expect((await look(s)).live).toMatchObject({ title: 'Bills to the sheet', doing: { t: 'Filling in the bills sheet', n: 'Bill 1 of 3' }, steps: [{ t: 'Find the bills', s: 1 }] });
    // The answer got lost: asking again gives the same actions, without another call to Dex's model.
    expect((await s.lap.step(job, { seq: 0 })).actions).toEqual(r.actions);
    expect(groq.calls).toHaveLength(1);

    r = await s.lap.step(job, { seq: 0, results: ok(r), shot: SHOT, pointer: { x: 0.5, y: 0.25 } });
    expect(r).toMatchObject({ status: 'asking', seq: 1, actions: [] });
    const sent = groq.calls[1];
    expect(sent.model).toBe('qwen/qwen3.8-27b');
    expect(sent.tools.map((x: any) => x.function.name)).toContain('edit_sheet');
    expect(sent.messages[0].content).toContain('Glow Studio');
    expect(sent.messages.slice(-4).map((m: any) => [m.role, m.content])).toEqual([['tool', 'Shown to the owner.'], ['tool', 'Done.'], ['tool', 'Done.'], ['tool', 'Done.']]);

    const live = (await look(s)).live;
    expect(live).toMatchObject({ status: 'asking', pointer: { x: 0.5, y: 0.25 }, pending: { kind: 'send', to: 'anil@example.com' } });
    const pic = await s.api.get(`/dex/jobs/${job}/shot`).buffer(true).expect(200);
    expect(pic.headers['cache-control']).toBe('private, no-store');
    expect(pic.body.equals(Buffer.from(SHOT, 'base64'))).toBe(true);
    expect(await db.adminTx((tx) => tx.one(`SELECT title, link FROM push_outbox WHERE business_id = $1 AND title::text LIKE '%dex%'`, [s.businessId]))).toMatchObject({ link: '/dex/check' });
    // Waiting for the owner: the laptop gets nothing to do, and cannot say yes for them.
    expect(await s.lap.step(job, { seq: 1 })).toMatchObject({ status: 'asking', actions: [] });
    await post(`/dex/app/jobs/${job}/act`, { do: 'answer' }, s.lap.key).expect(400);
    // An old question cannot be answered.
    await s.api.post(`/dex/jobs/${job}/answer`, { askId: 'old', ok: true }).expect(409);
    await s.api.post(`/dex/jobs/${job}/answer`, { askId: live.pending.id, ok: true }).expect(201);
    await s.api.post(`/dex/jobs/${job}/answer`, { askId: live.pending.id, ok: true }).expect(409);

    r = await s.lap.step(job, { seq: 1 });
    expect(r).toMatchObject({ status: 'running', grants: [{ kind: 'send', to: 'anil@example.com', body: 'Sheet attached.' }], actions: [{ name: 'press' }] });
    expect(JSON.stringify(groq.calls[2].messages.at(-1))).toContain('The owner said yes');
    // One yes, one send: the next batch has no permission left.
    r = await s.lap.step(job, { seq: 1, results: ok(r) });
    expect(r).toMatchObject({ seq: 2, grants: [], actions: [{ id: 'file', name: '_file', input: { path: 'Bills.xlsx' } }] });
    r = await s.lap.step(job, { seq: 2, results: [{ id: 'file', file: { name: '../Bills.xlsx', data: Buffer.from('rows').toString('base64') } }] });
    expect(r.status).toBe('done');
    const o = await look(s);
    expect(o.live).toBeNull();
    expect(o.jobs[0]).toMatchObject({ status: 'done', file: '..Bills.xlsx', result: { headline: '3 bills added', total: '₹11,199' } });
    expect(o.access).toMatchObject({ freeLeft: 2, used: 0, paid: false });
    expect(o.messages.at(-1).body.text).toBe('Done. Anil has the sheet.');
    expect((await s.api.get(`/dex/jobs/${job}/file`).buffer(true).expect(200)).headers['content-disposition']).toContain('attachment');
    // Nothing of the conversation is kept.
    expect(await db.adminTx((tx) => tx.q(`SELECT 1 FROM dex_turns WHERE job_id = $1`, [job]))).toHaveLength(0);

    // Undo runs once, as a new job.
    await s.api.post(`/dex/jobs/${job}/undo`).expect(201);
    expect((await look(s)).live.ask).toBe('Remove the last 3 rows');
    await s.api.post(`/dex/jobs/${job}/undo`).expect(400);
  });

  it('small talk is answered at once, starts no job, counts, and disturbs nothing', async () => {
    const s = await shop('Chatty Salon');
    await post('/dex/app/bye', {}, s.lap.key).expect(200); // even with the laptop asleep
    await s.api.post('/dex/messages', { text: 'Hey, how are you buddy?' }).expect(201);
    let o = await look(s);
    expect(o).toMatchObject({ live: null, jobs: [], access: { freeLeft: 2 } });
    expect(o.messages.map((m: any) => m.mine)).toEqual([true, false]);
    expect(o.messages[1].body.key).toMatch(/^dex\.t\.how\.\d$/);
    expect((await s.lap.state()).job).toBeNull();
    // In the middle of "send it?" the question stays, and the talk is not taken for an answer.
    const job = await give(s);
    groq.answers = [[steps(), tool('ask_owner', { kind: 'send', title: 'Send it?', to: 'a' })]];
    await s.lap.step(job, { seq: 0 });
    await s.api.post('/dex/messages', { text: 'thanks bro 🙏' }).expect(201);
    o = await look(s);
    expect(o.live).toMatchObject({ id: job, status: 'asking', pending: { kind: 'send' } });
    expect(o.messages.at(-1).body.key).toMatch(/^dex\.t\.thanks/);
    expect(o.access.freeLeft).toBe(1);
    await s.api.post('/dex/messages', { text: 'good night' }).expect(201);
    expect((await s.api.post('/dex/messages', { text: 'hello' }).expect(402)).body.error.code).toBe('dex_plan');
    expect(groq.calls).toHaveLength(1);
  });

  it('knows small talk from work', () => {
    const is = (k: string, ...m: string[]) => m.forEach((x) => expect([x, smallTalk(x)]).toEqual([x, k]));
    is('how', 'hey how are you', 'Hey, how are you buddy?', "What's up bro", 'wassup', 'hi dex, how’s it going?', 'kaise ho bhai', 'नमस्ते, कैसे हो?', 'ನಮಸ್ಕಾರ, ಹೇಗಿದ್ದೀರಾ?');
    is('hello', 'hi', 'Heyyyyy', 'hello Dex!', 'hey there 👋', 'नमस्ते जी', 'ನಮಸ್ಕಾರ', 'good evening');
    is('thanks', 'thanks', 'ok thank you so much', 'धन्यवाद', 'thx man');
    is('praise', 'great job dex', "you're the best");
    is('night', 'good night'); is('bye', 'bye, see you tomorrow'); is('morning', 'Good morning Dex'); is('who', 'who are you?', 'hi, what can you do'); is('fine', "I'm good, and you?"); is('wish', 'happy new year buddy');
    for (const x of ['yes', 'ok', 'send it', 'thanks, send it', 'hi, find the price list', 'hello, write an email to Anil saying hello', 'perfect', '👍', 'good', 'who are you sending it to', 'reply good morning to Priya', 'open whatsapp', 'you', 'now', 'no thanks', '', 'say thank you to Anil', 'how are you going to do it', 'bye '.repeat(40)]) expect([x, smallTalk(x)]).toEqual([x, null]);
  });

  it('a no, a change, a question, and a new website', async () => {
    const s = await shop('No Salon');
    const job = await give(s);
    groq.answers = [
      [tool('ask_owner', { kind: 'delete', title: 'Delete the old sheet?' })],
      [tool('ask_owner', { kind: 'send', title: 'Send it?', to: 'a' })],
      [tool('ask_owner', { kind: 'question', title: 'Which month?' })],
      [tool('ask_owner', { kind: 'site', title: 'Open IndiaMART?', site: 'https://www.indiamart.com/x' })],
      [tool('press', { n: 1 })],
    ];
    const pending = async () => (await look(s)).live.pending;
    await s.lap.step(job, { seq: 0 });
    await s.api.post(`/dex/jobs/${job}/answer`, { askId: (await pending()).id, ok: false }).expect(201);
    await s.lap.step(job, { seq: 0 });
    // Words typed in the chat during a "send?" are a change, never a yes.
    await s.api.post('/dex/messages', { text: 'yes but say Dear Anil' }).expect(201);
    await s.lap.step(job, { seq: 0 });
    expect(JSON.stringify(groq.calls[2].messages.at(-1))).toContain('Not yet. The owner writes: yes but say Dear Anil');
    await s.api.post('/dex/messages', { text: 'November' }).expect(201);
    await s.lap.step(job, { seq: 0 });
    expect(JSON.stringify(groq.calls[3].messages.at(-1))).toContain('The owner answers: November');
    await s.api.post(`/dex/jobs/${job}/answer`, { askId: (await pending()).id, ok: true }).expect(201);
    const r = await s.lap.step(job, { seq: 0 });
    expect(r.settings.sites).toContain('indiamart.com');
    expect(r.grants).toEqual([]);
  });

  it('pause, carry on, a word on the way, and stop', async () => {
    const s = await shop('Stop Salon');
    const job = await give(s);
    groq.answers = [[tool('look')], [tool('key', { name: 'Tab' })], [tool('look')]];
    let r = await s.lap.step(job, { seq: 0 });
    await s.lap.act(job, 'pause');
    expect(await s.lap.step(job, { seq: 0, results: ok(r) })).toMatchObject({ status: 'paused', seq: 1, actions: [] });
    expect(groq.calls).toHaveLength(1);
    await s.api.post('/dex/messages', { text: 'Only November' }).expect(201);
    await s.api.post(`/dex/jobs/${job}/act`, { do: 'resume' }).expect(201);
    r = await s.lap.step(job, { seq: 1 });
    expect(r.actions[0].name).toBe('key');
    const last = groq.calls[1].messages.at(-1).content as string;
    expect(last).toContain('The owner writes: Only November');
    expect(last).toContain('used the laptop');
    // Stopped while Dex is thinking: the late answer is dropped.
    groq.delay = 300;
    const late = s.lap.step(job, { seq: 1, results: ok(r) });
    await new Promise((x) => setTimeout(x, 120));
    await s.api.post(`/dex/jobs/${job}/act`, { do: 'stop' }).expect(201);
    expect(await late).toMatchObject({ status: 'stopped', actions: [] });
    expect((await s.lap.state()).job).toBeNull();
    expect((await look(s)).jobs[0].status).toBe('stopped');
  });

  it('two requests at once never make Dex think twice', async () => {
    const s = await shop('Twice Salon');
    const job = await give(s);
    groq.answers = [[tool('look')], [tool('fill', { n: 2, text: 'twice' })]];
    groq.delay = 200;
    const [a, b] = await Promise.all([s.lap.step(job, { seq: 0 }), s.lap.step(job, { seq: 0 })]);
    expect([a.status, b.status].sort()).toEqual(['running', 'thinking']);
    expect(groq.calls).toHaveLength(1);
  });

  it('bad values, a failed action and a restarted laptop are told to the model, in order', async () => {
    const s = await shop('Order Salon');
    const job = await give(s);
    groq.answers = [
      [tool('press', { n: 1 }), tool('open_site', {}), tool('fill', { n: 2, text: 'x' }), tool('finish', { reply: 'All done' })],
      [tool('press', { n: 1 })],
      [tool('need_sign_in', { what: 'your bank' })],
      [tool('finish', { reply: 'Ok' })],
    ];
    let r = await s.lap.step(job, { seq: 0 });
    expect(r.actions).toHaveLength(1);
    r = await s.lap.step(job, { seq: 0, results: ok(r) });
    const res = groq.calls[1].messages.slice(-4).map((m: any) => m.content);
    expect(res.map((x: string) => x.startsWith('Problem: '))).toEqual([false, true, true, true]);
    expect(res[2]).toBe('Problem: Not executed: an earlier action in this turn failed.');
    r = await s.lap.step(job, { seq: 1, lost: true });
    expect(groq.calls[2].messages.at(-1).content).toContain('may or may not have happened');
    expect(r.status).toBe('signin');
    expect((await look(s)).messages.at(-1).body).toMatchObject({ key: 'dex.m.sign_in', params: { what: 'your bank' } });
    await s.lap.act(job, 'signed_in');
    expect((await s.lap.step(job, { seq: 2 })).status).toBe('done');
  });

  it('an asleep laptop: wait for it, then it starts by itself; or cancel', async () => {
    const s = await shop('Sleepy Salon');
    await post('/dex/app/bye', {}, s.lap.key).expect(200);
    const a = await give(s);
    expect((await look(s)).jobs[0]).toMatchObject({ id: a, status: 'offline' });
    await s.api.post(`/dex/jobs/${a}/act`, { do: 'cancel' }).expect(201);
    const b = await give(s, 'Second try');
    await s.api.post(`/dex/jobs/${b}/act`, { do: 'wait' }).expect(201);
    expect((await s.lap.state()).job).toMatchObject({ id: b, status: 'queued' });
    // Without the owner's "yes, wait" nothing would have started.
    expect((await look(s)).jobs.map((j: any) => j.status)).toEqual(['queued', 'cancelled']);
  });

  it('three free ones per laptop, then the plan; talking counts too', async () => {
    const machine = randomUUID();
    const s = await onboard(app, 'salon', 'Free Salon');
    const lap = await connect(s, machine);
    const run = async (x: Shop, l: typeof lap, ...a: any[]) => {
      groq.answers = a;
      const id = await give(x, 'job');
      let r = await l.step(id, { seq: 0 });
      while (r.status === 'running') r = await l.step(id, { seq: r.seq, results: ok(r) });
      return r.status;
    };
    expect(await run(s, lap, [words('Hello! What shall I do?')])).toBe('done');
    expect((await look(s)).access.freeLeft).toBe(2);
    expect((await look(s)).jobs).toEqual([]); // only words: nothing to list as a job
    for (let i = 0; i < 2; i++) expect(await run(s, lap, [tool('look')], [words('Done.')])).toBe('done');
    expect((await s.api.post('/dex/messages', { text: 'one more' }).expect(402)).body.error.code).toBe('dex_plan');
    // The same laptop with a new business gets no new free jobs.
    await s.api.delete('/dex/laptop').expect(200);
    const n = await onboard(app, 'salon', 'New Name Salon');
    const lap2 = await connect(n, machine);
    expect((await look(n)).access).toMatchObject({ freeLeft: 0, paid: false, price: 2499 });
    await n.api.post('/dex/messages', { text: 'again' }).expect(402);

    // Pay (test mode), then it works, up to 40 a month.
    const order = (await n.api.post('/dex/plan').expect(201)).body;
    expect(order).toMatchObject({ test: true, amount: 249900 });
    expect((await n.api.post('/dex/plan/test-pay', { orderId: order.orderId, outcome: 'failed' }).expect(201)).body.ok).toBe(false);
    expect((await look(n)).access.paid).toBe(false);
    const o2 = (await n.api.post('/dex/plan').expect(201)).body;
    await s.api.post('/dex/plan/test-pay', { orderId: o2.orderId }).expect(404); // someone else's order
    await n.api.post('/dex/plan/test-pay', { orderId: o2.orderId }).expect(201);
    expect(await run(n, lap2, [tool('look')], [words('Done.')])).toBe('done');
    expect((await look(n)).access).toMatchObject({ paid: true, used: 1, cap: 40, ending: false });
    expect((await n.api.get('/billing').expect(200)).body.plan.code).toBe('free'); // the plan itself is untouched
    await n.api.post('/dex/plan').expect(400);
    await db.adminTx((tx) => tx.q(`INSERT INTO dex_jobs (business_id, laptop_id, ask, title, status, machine_hash, created_by, counted) SELECT business_id, laptop_id, 'x', 'x', 'done', machine_hash, created_by, true FROM dex_jobs, generate_series(1, 39) WHERE business_id = $1`, [n.businessId]));
    await n.api.post('/dex/messages', { text: 'the 41st' }).expect(402);
    await n.api.post('/dex/plan/cancel').expect(201);
    expect((await look(n)).access).toMatchObject({ paid: true, ending: true });
  });

  it("Razorpay's messages turn Dex on for the right shop, once, and never change its plan", async () => {
    const s = await shop('Webhook Salon');
    const sid = `sub_${randomUUID().slice(0, 12)}`;
    await db.withTenant(s.businessId, (tx) => tx.q(`INSERT INTO dex_subscriptions (provider_subscription_id, amount_paise) VALUES ($1, 249900)`, [sid]));
    const end = Math.floor(Date.now() / 1000) + 30 * 86400;
    const hook = (event: string, status: string, amount = 249900) => (app.get(BillingService).dex!).webhook(s.businessId, { id: sid, status, current_end: end }, event, { id: `pay_${sid}`, status: 'captured', currency: 'INR', amount });
    await hook('subscription.activated', 'active');
    await hook('subscription.charged', 'active', 100);
    expect((await look(s)).access.paid).toBe(false);
    await hook('subscription.charged', 'active');
    await hook('subscription.charged', 'active');
    expect((await look(s)).access.paid).toBe(true);
    expect(await db.withTenant(s.businessId, (tx) => tx.q(`SELECT 1 FROM dex_charges`))).toHaveLength(1);
    await hook('subscription.cancelled', 'cancelled');
    expect((await look(s)).access.paid).toBe(true); // the month already paid for stays
  });

  it('every week: made from a job, runs when due, waits for a sleeping laptop, can be switched off', async () => {
    const s = await shop('Weekly Salon');
    const job = await give(s, 'Bills to the sheet');
    groq.answers = [[words('Done.')]];
    await s.lap.step(job, { seq: 0 });
    const id = (await s.api.post('/dex/repeats', { jobId: job, dow: 5, time: '18:00' }).expect(201)).body.id;
    const r = (await look(s)).repeats[0];
    const at = new Date(r.nextAt);
    expect([at.getUTCDay(), at.getUTCHours(), at.getUTCMinutes()]).toEqual([5, 12, 30]); // Friday 6 pm in India
    await post('/dex/app/bye', {}, s.lap.key);
    const due = () => db.adminTx((tx) => tx.q(`UPDATE dex_repeats SET next_at = now() - interval '1 minute' WHERE id = $1`, [id]));
    await due();
    await app.get(DexService).sweep();
    await due();
    await app.get(DexService).sweep(); // still waiting: not twice
    expect((await look(s)).jobs.map((j: any) => j.status)).toEqual(['waiting', 'done']);
    await s.api.patch(`/dex/repeats/${id}`, { enabled: false }).expect(200);
    expect(new Date((await look(s)).repeats[0].nextAt).getTime()).toBeGreaterThan(Date.now());
    await s.api.delete(`/dex/repeats/${id}`).expect(200);
    expect((await look(s)).repeats).toEqual([]);
  });

  it('a laptop that vanishes ends the job; old pictures are cleared', async () => {
    const s = await shop('Lost Salon');
    const job = await give(s);
    groq.answers = [[tool('look')]];
    const r = await s.lap.step(job, { seq: 0 });
    await s.lap.step(job, { seq: 0, results: ok(r), shot: SHOT });
    const b = await give(s, 'again');
    await db.adminTx(async (tx) => {
      await tx.q(`UPDATE dex_jobs SET updated_at = now() - interval '11 minutes' WHERE id = $1`, [b]);
      await tx.q(`UPDATE dex_laptops SET last_seen_at = now() - interval '11 minutes' WHERE business_id = $1`, [s.businessId]);
      await tx.q(`UPDATE dex_jobs SET ended_at = now() - interval '8 days' WHERE id = $1`, [job]);
    });
    await app.get(DexService).sweep();
    expect((await look(s)).jobs[0]).toMatchObject({ id: b, status: 'failed', error: 'dex.m.lost' });
    await s.api.get(`/dex/jobs/${job}/shot`).expect(404);
  });

  it('other shops, staff and other laptops see and reach nothing', async () => {
    const [a, b] = [await shop('A Salon'), await shop('B Salon')];
    const job = await give(a);
    await b.api.get(`/dex/jobs/${job}/shot`).expect(404);
    await b.api.post(`/dex/jobs/${job}/act`, { do: 'stop' }).expect(404);
    await post(`/dex/app/jobs/${job}/step`, { seq: 0 }, b.lap.key).expect(404);
    await post('/dex/app/state', {}, 'nonsense').expect(401);
    const [biz, , secret] = a.lap.key.split('.');
    await post('/dex/app/state', {}, `${biz}.${b.lap.key.split('.')[1]}.${secret}`).expect(401);
    // A manager sees that a laptop is connected, but not the owner's jobs, and cannot use it.
    const m = await signIn(app);
    await db.adminTx((tx) => tx.q(`INSERT INTO memberships (business_id, user_id, role, status) VALUES ($1, $2, 'manager', 'active')`, [a.businessId, m.userId]));
    const asM = api(app, m.token, a.businessId);
    expect((await asM.get('/dex').expect(200)).body).toMatchObject({ laptop: { mine: false }, live: null, jobs: [], messages: [] });
    await asM.post('/dex/messages', { text: 'hi' }).expect(403);
    await asM.post('/dex/plan').expect(403);
    await db.adminTx((tx) => tx.q(`UPDATE memberships SET role = 'staff' WHERE business_id = $1 AND user_id = $2`, [a.businessId, m.userId]));
    await asM.get('/dex').expect(403);
    // Losing the job loses the laptop too.
    await db.adminTx((tx) => tx.q(`UPDATE memberships SET status = 'disabled' WHERE business_id = $1 AND user_id = $2`, [a.businessId, a.owner.userId])).catch(() => db.adminTx((tx) => tx.q(`DELETE FROM memberships WHERE business_id = $1 AND user_id = $2`, [a.businessId, a.owner.userId])));
    await post('/dex/app/state', {}, a.lap.key).expect(401);
  });

  it('is honest when Dex cannot think, and when it has no key', async () => {
    const s = await shop('Quiet Salon');
    const job = await give(s);
    groq.status = 400;
    expect((await s.lap.step(job, { seq: 0 })).status).toBe('failed');
    expect((await look(s)).jobs[0]).toMatchObject({ status: 'failed', error: 'dex.m.no_brain' });
    expect((await look(s)).access.freeLeft).toBe(3);
    delete process.env.GROQ_API_KEY;
    expect((await look(s)).ready).toBe(false);
    await s.api.post('/dex/messages', { text: 'open my sheet' }).expect(503);
    process.env.GROQ_API_KEY = 'test';
  });

  it('waits when the free allowance is used up for the minute, and says so when it is for the day', async () => {
    const s = await shop('Busy Salon');
    const job = await give(s);
    groq.status = 429;
    groq.problem = 'Rate limit reached on tokens per minute (TPM). Please try again in 7.5s.';
    let r = await s.lap.step(job, { seq: 0 });
    expect(r).toMatchObject({ status: 'thinking', actions: [] });
    expect(r.wait).toBeGreaterThan(5000);
    expect(r.wait).toBeLessThanOrEqual(7500);
    expect((await look(s)).live.status).toBe('running');
    // Later: the same question again, not a second one.
    groq.status = 200;
    wakeModels();
    await db.adminTx((tx) => tx.q(`UPDATE dex_jobs SET busy_until = now() - interval '1 second' WHERE id = $1`, [job]));
    groq.answers = [[tool('look')]];
    r = await s.lap.step(job, { seq: 0 });
    expect(r.actions[0].name).toBe('look');
    expect(groq.calls[0].messages.map((m: any) => m.role)).toEqual(['system', 'user']);
    groq.status = 429;
    groq.problem = 'Rate limit reached on tokens per day (TPD). Please try again in 1h12m3s.';
    expect((await s.lap.step(job, { seq: 0, results: ok(r) })).status).toBe('failed');
    expect((await look(s)).jobs[0].error).toBe('dex.m.day_full');
  });

  it('reads a photo of a bill once, and thinking aloud does not end the job', async () => {
    const s = await shop('Photo Salon');
    const job = await give(s);
    groq.answers = [[tool('read_file', { path: 'bill.jpg' })], [words('{"text":"Lakme 4,250"}')], [words('Now I will add it.')], [tool('edit_sheet', { path: 'Bills.xlsx', rows: [['Lakme', 4250]] })]];
    let r = await s.lap.step(job, { seq: 0 });
    r = await s.lap.step(job, { seq: 0, results: ok(r) });
    expect(groq.calls[1].messages[1].content[1].image_url.url).toContain(SHOT);
    expect(groq.calls[2].messages.at(-1).content).toBe('Lakme 4,250');
    expect(groq.calls[3].messages.at(-1).content).toContain('Use a tool to go on');
    expect(r.actions[0]).toMatchObject({ name: 'edit_sheet', input: { rows: [['Lakme', 4250]] } });
  });

  it('keeps a long job inside what Groq takes, with the newest page whole', () => {
    const m: any[] = [{ role: 'user', content: [{ type: 'text', text: 'the job' }] }];
    for (let i = 0; i < 40; i++) m.push({ role: 'assistant', content: [{ type: 'tool_use', id: `c${i}`, name: 'look', input: {} }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: `c${i}`, content: [{ type: 'text', text: `page ${i} ${'x'.repeat(4000)}` }] }] });
    const out = fit('rules', m, 4000);
    expect(JSON.stringify(out).length / 3.4).toBeLessThan(4100);
    expect(out[1].content).toBe('the job');
    expect(out.at(-1).content).toHaveLength(4008); // whole
    out.forEach((x, i) => { if (x.role === 'tool') expect(out[i - 1].tool_calls[0].id).toBe(x.tool_call_id); });
  });

  it('ticks follow what really happened, and only the owner ticks their own yes', async () => {
    const s = await shop('Ticks Salon');
    const job = await give(s);
    await s.lap.state();
    const list = (names: string[]) => tool('set_steps', { title: 'Email to Anil', steps: names.map((t, i) => ({ t, s: i ? 'todo' : 'doing' })) });
    const ask = () => tool('ask_owner', { kind: 'send', title: 'Send this email to Anil?', to: 'anil@example.com', body: 'Hi', yes: 'Send it' });
    const ticks = (j: any) => j.steps.map((x: any) => `${x.t || 'YES'}:${x.s}`);
    groq.answers = [
      [list(['Find the address', 'Write the email', 'Ask you to confirm', 'Send it']), tool('look')],
      [tool('step', { n: 2 }), tool('write_email', { to: 'anil@example.com', subject: 'Hi', body: 'Hi' })],
      [ask()],
      [tool('fill', { n: 1, text: 'Hello' })],
      [ask()],
      [tool('press', { n: 1 })],
      [tool('finish', { reply: 'Sent.' })],
    ];
    let r = await s.lap.step(job, { seq: 0, types: true });
    expect(ticks((await look(s)).live)).toEqual(['Find the address:1', 'Write the email:0', 'Send it:0']);
    r = await s.lap.step(job, { seq: 0, results: ok(r), types: true });
    // This laptop types the email where the owner can see it, and can still open it filled in.
    expect(r.actions).toMatchObject([{ name: 'write_email', input: { to: 'anil@example.com', subject: 'Hi', body: 'Hi' } }]);
    expect(r.actions[0].input.url).toContain('mail.google.com');
    expect((await look(s)).live).toMatchObject({ doing: { t: 'Write the email' } });
    expect(ticks((await look(s)).live)).toEqual(['Find the address:2', 'Write the email:1', 'Send it:0']);
    r = await s.lap.step(job, { seq: 1, results: ok(r), types: true });
    let live = (await look(s)).live;
    expect(ticks(live)).toEqual(['Find the address:2', 'Write the email:2', 'YES:1', 'Send it:0']);
    // Not yet: back to writing.
    await s.api.post(`/dex/jobs/${job}/answer`, { askId: live.pending.id, ok: false, text: 'Say hello' }).expect(201);
    expect(ticks((await look(s)).live)).toEqual(['Find the address:2', 'Write the email:1', 'Send it:0']);
    r = await s.lap.step(job, { seq: 2, types: true });
    r = await s.lap.step(job, { seq: r.seq, results: ok(r), types: true });
    live = (await look(s)).live;
    await s.api.post(`/dex/jobs/${job}/answer`, { askId: live.pending.id, ok: true }).expect(201);
    expect(ticks((await look(s)).live)).toEqual(['Find the address:2', 'Write the email:2', 'YES:2', 'Send it:1']);
    r = await s.lap.step(job, { seq: r.seq, types: true });
    expect((await s.lap.step(job, { seq: r.seq, results: ok(r), types: true })).status).toBe('done');
    const o = await look(s);
    expect(ticks(o.jobs[0])).toEqual(['Find the address:2', 'Write the email:2', 'YES:2', 'Send it:2']);
  });

  it('a new email is one step: Gmail opens already filled in', async () => {
    const s = await shop('Mail Salon');
    const job = await give(s);
    await s.lap.state();
    groq.answers = [
      [tool('write_email', { to: 'anil@example.com', subject: 'Hi & hello', body: 'Hi Anil,\nनमस्ते' })],
      [tool('write_email', { to: 'anil@example.com', body: 'न'.repeat(2000) })],
      [tool('finish', { reply: 'The draft is ready. Say "send it".' })],
    ];
    const r = await s.lap.step(job, { seq: 0, open: 'mail.google.com' });
    expect(JSON.stringify(groq.calls[0].messages)).toContain('mail.google.com open from before');
    expect(r.actions).toHaveLength(1);
    expect(r.actions[0].name).toBe('open_site');
    const u = new URL(r.actions[0].input.url);
    expect([u.hostname, u.searchParams.get('to'), u.searchParams.get('su'), u.searchParams.get('body')]).toEqual(['mail.google.com', 'anil@example.com', 'Hi & hello', 'Hi Anil,\nनमस्ते']);
    expect((await s.lap.step(job, { seq: 0, results: ok(r) })).status).toBe('done');
    expect(groq.calls[2].messages.at(-1).content).toContain('leave body out');
  });

  it('older pages are cut short, so Groq has less to wait for', () => {
    const page = (i: number): any[] => [{ role: 'assistant', content: [{ type: 'tool_use', id: `c${i}`, name: 'look', input: {} }] }, { role: 'user', content: [{ type: 'tool_result', tool_use_id: `c${i}`, content: [{ type: 'text', text: `Page: Inbox ${'x'.repeat(4000)}` }] }] }];
    const out = fit('rules', [{ role: 'user', content: [{ type: 'text', text: 'the job' }] }, ...page(1), ...page(2)], 7000);
    expect(out[3].content.length).toBeLessThan(900);
    expect(out[5].content).toHaveLength(4012);
  });

  it("the owner's own Claude thinks on the laptop, only for the shop that is set up for it", async () => {
    const s = await shop('Claude Salon');
    const other = await shop('Other Salon');
    process.env.DEX_CLAUDE_FOR = s.businessId;
    try {
      expect((await s.lap.state()).claude).toBe(true);
      expect((await other.lap.state()).claude).toBe(false);
      // No Groq key at all: this shop can still use Dex, the other cannot.
      delete process.env.GROQ_API_KEY;
      expect((await look(s)).ready).toBe(true);
      expect((await look(other)).ready).toBe(false);
      await other.api.post('/dex/messages', { text: 'Mail Anil' }).expect(503);
      const job = await give(s, 'Mail Anil');
      await s.lap.state();
      const ready = (have = 0) => ({ state: 'ready', have });
      const says = (o: object) => JSON.stringify(o);
      let r = await s.lap.step(job, { seq: 0, claude: ready() });
      expect(r).toMatchObject({ status: 'thinking', think: { turn: 1, after: 0 } });
      expect(r.think.content[0].text).toContain('Mail Anil');
      expect(r.think.system).toContain('write_email');
      // The question got lost: here it is again, at once.
      expect((await s.lap.step(job, { seq: 0, claude: ready() })).think.turn).toBe(1);
      const answer = { turn: 1, text: says({ say: 'On it', do: [{ name: 'set_steps', input: { title: 'Mail', steps: [{ t: 'Write', s: 'doing' }] } }, { name: 'look', input: {} }] }) };
      r = await s.lap.step(job, { seq: 0, claude: ready(1), answer });
      expect(r.actions.map((a: any) => a.name)).toEqual(['look']);
      expect((await s.lap.step(job, { seq: 0, claude: ready(1), answer })).actions).toEqual(r.actions); // sent twice, counted once
      const page = r.actions.map((a: any) => ({ id: a.id, text: 'Page: Inbox', image: SHOT }));
      r = await s.lap.step(job, { seq: 0, results: page, claude: ready(1) });
      expect(r.think).toMatchObject({ turn: 3, after: 1 });
      expect(r.think.content.map((c: any) => c.type)).toEqual(['text', 'image']);
      expect(r.think.content[0].text).toContain('Result of look: Page: Inbox');
      expect(r.think.content[0].text).not.toContain('Mail Anil');
      // Claude was started again and knows nothing: the whole job.
      const all = (await s.lap.step(job, { seq: 1, claude: ready() })).think.content[0].text;
      expect(all).toContain('Mail Anil'); expect(all).toContain('You did: {"name":"look"');
      // Words that are not whole are asked for again; sending still needs the owner.
      r = await s.lap.step(job, { seq: 1, claude: ready(3), answer: { turn: 3, text: '{"say": "x", "do": [{' } });
      expect(r.think.content[0].text).toContain('not complete JSON');
      r = await s.lap.step(job, { seq: 1, claude: ready(5), answer: { turn: 5, text: `\`\`\`json\n${says({ do: [{ name: 'ask_owner', input: { kind: 'send', title: 'Send?', to: 'a@b.co', body: 'Hi' } }] })}\n\`\`\`` } });
      expect(r.status).toBe('asking');
      await s.api.post(`/dex/jobs/${job}/answer`, { askId: (await look(s)).live.pending.id, ok: true }).expect(201);
      r = await s.lap.step(job, { seq: 1, claude: ready(5) });
      r = await s.lap.step(job, { seq: 1, claude: ready(7), answer: { turn: 7, error: 'limit', text: 'resets 3pm' } });
      expect(r.status).toBe('failed');
      expect(JSON.stringify((await look(s)).messages.at(-1))).toMatch(/reached its limit.*resets 3pm/);
      expect(groq.calls).toHaveLength(0);
      process.env.GROQ_API_KEY = 'test';
      // Anyone else who says they have Claude still gets Orbit's own.
      const theirs = await give(other);
      await other.lap.state();
      groq.answers = [[tool('look')]];
      expect((await other.lap.step(theirs, { seq: 0, claude: ready() })).actions).toHaveLength(1);
      const next = await give(s);
      await s.lap.state();
      expect((await s.lap.step(next, { seq: 0, claude: { state: 'signed_out', have: 0 } })).status).toBe('failed');
      expect(JSON.stringify((await look(s)).messages.at(-1))).toContain('type claude and sign in');
    } finally { delete process.env.DEX_CLAUDE_FOR; process.env.GROQ_API_KEY = 'test'; }
  });

  it('checks settings and keeps websites tidy', async () => {
    const s = await shop('Settings Salon');
    expect((await s.api.patch('/dex/laptop', { other: true, sites: ['https://www.Flipkart.com/a', 'flipkart.com'] }).expect(200)).body).toMatchObject({ other: false, sites: ['flipkart.com'] });
    await s.api.patch('/dex/laptop', { sites: ['not a site'] }).expect(400);
    await s.api.patch('/dex/laptop', { admin: true }).expect(400);
    expect((await s.lap.state()).settings.other).toBe(false);
  });
});
