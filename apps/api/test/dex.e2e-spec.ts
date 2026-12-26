/** Dex end to end on the server: connecting a laptop, a job with a fake Claude and a fake laptop, asking, stopping, limits, billing, privacy. */
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { DbService } from '../src/db/db.service';
import { DexService } from '../src/dex/dex.service';
import { BillingService } from '../src/billing/billing.service';
import { api, bootApp, onboard, signIn } from './helpers';
import { FakeClaude, pc, tool, words } from './fake-claude';

const SHOT = `/9j/${Buffer.from('a picture of the screen').toString('base64')}`;
const steps = (s = 'doing') => tool('set_steps', { title: 'Bills to the sheet', doing: 'Filling in the bills sheet', note: 'Bill 1 of 3', steps: [{ t: 'Find the bills', s }] });
type Shop = Awaited<ReturnType<typeof onboard>>;

describe('Dex', () => {
  let app: NestExpressApplication;
  let db: DbService;
  const claude = new FakeClaude();
  const saved = { ...process.env };

  beforeAll(async () => {
    process.env.ANTHROPIC_BASE_URL = await claude.start();
    process.env.ANTHROPIC_API_KEY = 'test';
    process.env.ORBIT_BILLING_MODE = 'test';
    app = await bootApp();
    db = app.get(DbService);
  });
  afterAll(async () => {
    for (const k of ['ANTHROPIC_BASE_URL', 'ANTHROPIC_API_KEY', 'ORBIT_BILLING_MODE']) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
    await app.close();
    await claude.stop();
  });
  beforeEach(() => { claude.calls = []; claude.answers = []; claude.status = 200; claude.delay = 0; });
  afterEach(() => expect(claude.wrong).toEqual([]));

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
  const ok = (r: any) => r.actions.map((a: any) => ({ id: a.id, ...(a.name === 'screenshot' ? { image: SHOT } : { text: 'Done.' }) }));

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
    claude.answers = [
      [words('On it.'), steps(), pc('screenshot'), pc('left_click', { coordinate: [10, 20] }), pc('type', { text: '4,250' })],
      [tool('ask_owner', { kind: 'send', title: 'Send this email to Anil?', to: 'anil@example.com', subject: 'Bills', body: 'Sheet attached.', yes: 'Send it' })],
      [pc('left_click', { coordinate: [500, 600] })],
      [tool('finish', { reply: 'Done. Anil has the sheet.', headline: '3 bills added', total: '₹11,199', facts: [{ label: 'Lakme', value: '₹4,250' }], undo: 'Remove the last 3 rows', file: 'Bills.xlsx' })],
    ];
    let r = await s.lap.step(job, { seq: 0 });
    expect(r).toMatchObject({ status: 'running', seq: 0, grants: [] });
    expect(r.actions.map((a: any) => a.name)).toEqual(['screenshot', 'left_click', 'type']);
    expect((await look(s)).live).toMatchObject({ title: 'Bills to the sheet', doing: { t: 'Filling in the bills sheet', n: 'Bill 1 of 3' }, steps: [{ t: 'Find the bills', s: 1 }] });
    // The answer got lost: asking again gives the same actions, without another call to Claude.
    expect((await s.lap.step(job, { seq: 0 })).actions).toEqual(r.actions);
    expect(claude.calls).toHaveLength(1);

    r = await s.lap.step(job, { seq: 0, results: ok(r), shot: SHOT, pointer: { x: 0.5, y: 0.25 } });
    expect(r).toMatchObject({ status: 'asking', seq: 1, actions: [] });
    const sent = claude.calls[1];
    expect(sent.model).toBe('claude-opus-5-6');
    expect(sent.tools[0]).toEqual({ type: 'computer_toolset_20260801' });
    expect(sent.tool_choice).toBeUndefined();
    expect(sent.system).toContain('Glow Studio');
    const back = sent.messages[2].content;
    expect(back[0]).toMatchObject({ type: 'tool_result', content: [{ type: 'text' }] });
    expect(back[0].toolset_name).toBeUndefined();
    expect(back[1]).toMatchObject({ toolset_name: 'computer', content: [{ type: 'image', source: { media_type: 'image/jpeg', data: SHOT } }] });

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
    expect(r).toMatchObject({ status: 'running', grants: ['send'], actions: [{ name: 'left_click' }] });
    expect(JSON.stringify(claude.calls[2].messages.at(-1))).toContain('The owner said yes');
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

  it('a no, a change, a question, and a new website', async () => {
    const s = await shop('No Salon');
    const job = await give(s);
    claude.answers = [
      [tool('ask_owner', { kind: 'delete', title: 'Delete the old sheet?' })],
      [tool('ask_owner', { kind: 'send', title: 'Send it?', to: 'a' })],
      [tool('ask_owner', { kind: 'question', title: 'Which month?' })],
      [tool('ask_owner', { kind: 'site', title: 'Open IndiaMART?', site: 'https://www.indiamart.com/x' })],
      [pc('left_click', { coordinate: [1, 1] })],
    ];
    const pending = async () => (await look(s)).live.pending;
    await s.lap.step(job, { seq: 0 });
    await s.api.post(`/dex/jobs/${job}/answer`, { askId: (await pending()).id, ok: false }).expect(201);
    await s.lap.step(job, { seq: 0 });
    // Words typed in the chat during a "send?" are a change, never a yes.
    await s.api.post('/dex/messages', { text: 'yes but say Dear Anil' }).expect(201);
    await s.lap.step(job, { seq: 0 });
    expect(JSON.stringify(claude.calls[2].messages.at(-1))).toContain('Not yet. The owner writes: yes but say Dear Anil');
    await s.api.post('/dex/messages', { text: 'November' }).expect(201);
    await s.lap.step(job, { seq: 0 });
    expect(JSON.stringify(claude.calls[3].messages.at(-1))).toContain('The owner answers: November');
    await s.api.post(`/dex/jobs/${job}/answer`, { askId: (await pending()).id, ok: true }).expect(201);
    const r = await s.lap.step(job, { seq: 0 });
    expect(r.settings.sites).toContain('indiamart.com');
    expect(r.grants).toEqual([]);
  });

  it('pause, carry on, a word on the way, and stop', async () => {
    const s = await shop('Stop Salon');
    const job = await give(s);
    claude.answers = [[pc('screenshot')], [pc('wait', { duration: 1 })], [pc('screenshot')]];
    let r = await s.lap.step(job, { seq: 0 });
    await s.lap.act(job, 'pause');
    expect(await s.lap.step(job, { seq: 0, results: ok(r) })).toMatchObject({ status: 'paused', seq: 1, actions: [] });
    expect(claude.calls).toHaveLength(1);
    await s.api.post('/dex/messages', { text: 'Only November' }).expect(201);
    await s.api.post(`/dex/jobs/${job}/act`, { do: 'resume' }).expect(201);
    r = await s.lap.step(job, { seq: 1 });
    expect(r.actions[0].name).toBe('wait');
    const last = claude.calls[1].messages.at(-1).content;
    expect(last.at(-1).text).toContain('The owner writes: Only November');
    expect(last.at(-1).text).toContain('used the laptop');
    // Stopped while Dex is thinking: the late answer is dropped.
    claude.delay = 300;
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
    claude.answers = [[pc('screenshot')], [pc('type', { text: 'twice' })]];
    claude.delay = 200;
    const [a, b] = await Promise.all([s.lap.step(job, { seq: 0 }), s.lap.step(job, { seq: 0 })]);
    expect([a.status, b.status].sort()).toEqual(['running', 'thinking']);
    expect(claude.calls).toHaveLength(1);
  });

  it('bad values, a failed action and a restarted laptop are told to Claude, in order', async () => {
    const s = await shop('Order Salon');
    const job = await give(s);
    claude.answers = [
      [pc('left_click', { coordinate: [1, 1] }), tool('open_site', {}), pc('type', { text: 'x' }), tool('finish', { reply: 'All done' })],
      [pc('left_click', { coordinate: [1, 1] })],
      [tool('need_sign_in', { what: 'your bank' })],
      [tool('finish', { reply: 'Ok' })],
    ];
    let r = await s.lap.step(job, { seq: 0 });
    expect(r.actions).toHaveLength(1);
    r = await s.lap.step(job, { seq: 0, results: ok(r) });
    const res = claude.calls[1].messages.at(-1).content;
    expect(res.map((x: any) => !!x.is_error)).toEqual([false, true, true, true]);
    expect(res[2].content[0].text).toBe('Not executed: an earlier computer action in this turn failed.');
    r = await s.lap.step(job, { seq: 1, lost: true });
    expect(claude.calls[2].messages.at(-1).content[0]).toMatchObject({ is_error: true });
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

  it('three free jobs per laptop, then the plan; a greeting is free', async () => {
    const machine = randomUUID();
    const s = await onboard(app, 'salon', 'Free Salon');
    const lap = await connect(s, machine);
    const run = async (x: Shop, l: typeof lap, ...a: any[]) => {
      claude.answers = a;
      const id = await give(x, 'job');
      let r = await l.step(id, { seq: 0 });
      while (r.status === 'running') r = await l.step(id, { seq: r.seq, results: ok(r) });
      return r.status;
    };
    expect(await run(s, lap, [words('Hello! What shall I do?')])).toBe('done');
    expect((await look(s)).access.freeLeft).toBe(3);
    for (let i = 0; i < 3; i++) expect(await run(s, lap, [pc('screenshot')], [words('Done.')])).toBe('done');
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
    expect(await run(n, lap2, [pc('screenshot')], [words('Done.')])).toBe('done');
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
    claude.answers = [[words('Done.')]];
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
    claude.answers = [[pc('screenshot')]];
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
    claude.status = 400;
    expect((await s.lap.step(job, { seq: 0 })).status).toBe('failed');
    expect((await look(s)).jobs[0]).toMatchObject({ status: 'failed', error: 'dex.m.no_brain' });
    expect((await look(s)).access.freeLeft).toBe(3);
    delete process.env.ANTHROPIC_API_KEY;
    expect((await look(s)).ready).toBe(false);
    await s.api.post('/dex/messages', { text: 'hi' }).expect(503);
    process.env.ANTHROPIC_API_KEY = 'test';
  });

  it('checks settings and keeps websites tidy', async () => {
    const s = await shop('Settings Salon');
    expect((await s.api.patch('/dex/laptop', { other: true, sites: ['https://www.Flipkart.com/a', 'flipkart.com'] }).expect(200)).body).toMatchObject({ other: true, sites: ['flipkart.com'] });
    await s.api.patch('/dex/laptop', { sites: ['not a site'] }).expect(400);
    await s.api.patch('/dex/laptop', { admin: true }).expect(400);
    expect((await s.lap.state()).settings.other).toBe(true);
  });
});
