/** Background jobs kept in the database (Vercel): delays, retries, repeats, and never twice. */
import type { NestExpressApplication } from '@nestjs/platform-express';
import { runtime } from '../src/config';
import { DbService } from '../src/db/db.service';
import { JobsService } from '../src/jobs/jobs.service';
import request from 'supertest';
import { RealtimeService } from '../src/realtime/realtime.service';
import { bootApp } from './helpers';

describe('background jobs in the database', () => {
  let app: NestExpressApplication;
  let db: DbService;
  let jobs: JobsService;
  const seen: any[] = [];
  let fail = 0;
  const row = (key: string) => db.one(`SELECT * FROM background_jobs WHERE key = $1`, [key]);
  beforeAll(async () => {
    app = await bootApp();
    db = app.get(DbService);
    jobs = app.get(JobsService);
    (runtime as any).jobsMode = 'db';
    jobs.register('t.job', async (d) => { if (fail-- > 0) throw new Error('try later'); seen.push(d.n); });
  });
  beforeEach(async () => { seen.length = 0; fail = 0; await db.q(`DELETE FROM background_jobs`); });
  afterAll(async () => { await db.q(`DELETE FROM background_jobs`); (runtime as any).jobsMode = 'inline'; await app.close(); });

  it('runs what is due, once, and leaves later jobs for later', async () => {
    await jobs.enqueue('t.job', { n: 1 }, { jobId: 'a:1' });
    await jobs.enqueue('t.job', { n: 1 }, { jobId: 'a:1' });
    await jobs.enqueue('t.job', { n: 2 }, { jobId: 'a:2', delayMs: 60_000 });
    await jobs.tick(true);
    await jobs.tick(true);
    expect(seen).toEqual([1]);
    await jobs.enqueue('t.job', { n: 1 }, { jobId: 'a:1' });
    await jobs.tick(true);
    expect(seen).toEqual([1]);
    await db.q(`UPDATE background_jobs SET run_at = now() WHERE key = 'a_2'`);
    await jobs.tick(true);
    expect(seen).toEqual([1, 2]);
  });

  it('a reply never waits for the next round, even right after one, or when queued a moment after the answer', async () => {
    await jobs.tick(true);
    await jobs.enqueue('t.job', { n: 1 });
    await jobs.tick();
    expect(seen).toEqual([1]);
    const held = jobs.drain(1500);
    await new Promise((r) => setTimeout(r, 300));
    await jobs.enqueue('t.job', { n: 2 });
    await held;
    expect(seen).toEqual([1, 2]);
    // Nothing urgent: still at most one look every 15 seconds.
    await jobs.enqueue('t.job', { n: 3 }, { delayMs: 1 });
    await new Promise((r) => setTimeout(r, 20));
    expect(await jobs.tick()).toBe(0);
  });

  it('two servers never run the same job', async () => {
    const other = new JobsService(db);
    other.register('t.job', async (d) => { seen.push(d.n); });
    for (let n = 0; n < 30; n++) await jobs.enqueue('t.job', { n });
    await Promise.all([jobs.tick(true), other.tick(true)]);
    expect(seen.sort((a, b) => a - b)).toEqual([...Array(30).keys()]);
  });

  it('tries again after a failure, and gives up after five', async () => {
    fail = 99;
    await jobs.enqueue('t.job', { n: 5 }, { jobId: 'f' });
    await jobs.tick(true);
    const r = await row('f');
    expect(r).toMatchObject({ attempts: 1, last_error: 'try later', done_at: null });
    expect(r.run_at.getTime()).toBeGreaterThan(Date.now() + 20_000);
    for (let i = 0; i < 4; i++) { await db.q(`UPDATE background_jobs SET run_at = now()`); await jobs.tick(true); }
    expect((await row('f')).done_at).not.toBeNull();
    expect(seen).toEqual([]);
  });

  it('a job left by a server that disappeared is picked up; repeating jobs come round again', async () => {
    await jobs.enqueue('t.job', { n: 7 }, { jobId: 'l' });
    await db.q(`UPDATE background_jobs SET locked_until = now() + interval '1 minute'`);
    expect(await jobs.tick(true)).toBe(0);
    await db.q(`UPDATE background_jobs SET locked_until = now() - interval '1 second'`);
    expect(await jobs.tick(true)).toBe(1);
    await jobs.start([{ name: 't.job', everyMs: 60_000 }]);
    await jobs.start([{ name: 't.job', everyMs: 60_000 }]);
    await jobs.tick(true);
    const r = await row('every:t.job');
    expect(r.done_at).toBeNull();
    expect(r.run_at.getTime()).toBeGreaterThan(Date.now() + 50_000);
  });
});

describe('live updates through the database', () => {
  it('reach a screen on another server, and the connection is let go afterwards', async () => {
    const app = await bootApp();
    const before = (runtime as any).realtimeMode;
    (runtime as any).realtimeMode = 'db';
    const a = app.get(RealtimeService);
    const b = new RealtimeService(app.get(DbService));
    const got: any[] = [];
    const off = b.subscribe('biz:1', (e) => got.push(e));
    await new Promise((r) => setTimeout(r, 400));
    a.toBusiness('1', { type: 'card.new', data: { id: 7 } });
    a.toBusiness('2', { type: 'card.new' });
    a.toBusiness('1', { type: 'message.new', data: 'x'.repeat(9000) });
    await new Promise((r) => setTimeout(r, 300));
    expect(got).toEqual([{ type: 'card.new', data: { id: 7 } }, { type: 'message.new' }]);
    off();
    expect((b as any).listener).toBeNull();
    (runtime as any).realtimeMode = before;
    await app.close();
  });

  it('the timer address needs its secret', async () => {
    const app = await bootApp();
    const http = request(app.getHttpServer());
    await http.get('/internal/jobs').expect(401);
    process.env.CRON_SECRET = 'a-secret-for-the-timer';
    await http.get('/internal/jobs').set('authorization', 'Bearer wrong').expect(401);
    await http.get('/internal/jobs').set('authorization', 'Bearer a-secret-for-the-timer').expect(200);
    delete process.env.CRON_SECRET;
    await app.close();
  });
});
