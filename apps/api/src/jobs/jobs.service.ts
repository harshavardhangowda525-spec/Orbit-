import { Controller, Get, Global, Headers, Injectable, Module, OnModuleDestroy, UnauthorizedException } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { Queue, Worker, type Job } from 'bullmq';
import { runtime } from '../config';
import { logger } from '../logger';
import { requestContext } from '../context';
import { DbService } from '../db/db.service';
import { Public } from '../auth/guards';

export type JobHandler = (data: any) => Promise<unknown>;

/**
 * Background jobs. Every job carries business_id in its data and handlers run
 * under that business (withTenant), so isolation rules apply to all jobs.
 * Jobs are idempotent (handlers check state) and retried with exponential backoff.
 *
 * bullmq mode: Redis-backed delayed and repeatable jobs.
 * db mode: the same, kept in Postgres. Whoever calls tick() runs what is due; each job is claimed by one instance.
 * inline mode (tests): jobs are kept in memory and run with runDue().
 */
@Injectable()
export class JobsService implements OnModuleDestroy {
  private handlers = new Map<string, JobHandler>();
  private queue?: Queue;
  private worker?: Worker;
  readonly pending: { name: string; data: any; runAt: number; jobId?: string }[] = [];

  constructor(private readonly db: DbService) {}

  register(name: string, handler: JobHandler) {
    this.handlers.set(name, handler);
  }

  /** Start processing (called once at boot in the API process). */
  async start(repeatables: { name: string; everyMs: number }[] = []) {
    if (runtime.jobsMode === 'db') {
      await this.db.q(
        `INSERT INTO background_jobs (name, key, every_ms) SELECT n, 'every:' || n, e FROM unnest($1::text[], $2::int[]) AS x(n, e)
         ON CONFLICT (key) DO UPDATE SET every_ms = EXCLUDED.every_ms WHERE background_jobs.every_ms <> EXCLUDED.every_ms`,
        [repeatables.map((r) => r.name), repeatables.map((r) => r.everyMs)]);
      this.timer ??= setInterval(() => void this.tick(), 20_000);
      this.timer.unref();
      return;
    }
    if (runtime.jobsMode !== 'bullmq' || this.worker) return;
    const connection = { url: runtime.redisUrl, maxRetriesPerRequest: null as null };
    this.queue = new Queue('orbit', { connection });
    this.worker = new Worker('orbit', (job: Job) => this.dispatch(job.name, job.data), { connection, concurrency: 8 });
    this.worker.on('failed', (job, err) => logger.error(`job ${job?.name} failed: ${err.message}`, err.stack, 'Jobs'));
    for (const r of repeatables) {
      await this.queue.upsertJobScheduler(r.name, { every: r.everyMs }, { name: r.name, data: {} });
    }
    logger.log(`Background jobs running (${[...this.handlers.keys()].join(', ')})`, 'Jobs');
  }

  async enqueue(name: string, data: Record<string, unknown>, opts: { delayMs?: number; jobId?: string } = {}) {
    const delay = Math.max(0, opts.delayMs ?? 0);
    // BullMQ rejects custom job ids containing ':' (its key separator).
    const jobId = opts.jobId?.replace(/:/g, '_');
    if (runtime.jobsMode === 'db') {
      await this.db.q(
        `INSERT INTO background_jobs (name, key, data, run_at) VALUES ($1, $2, $3, now() + $4 * interval '1 millisecond') ON CONFLICT (key) DO NOTHING`,
        [name, jobId ?? null, JSON.stringify(data), delay]);
      if (!delay) this.soon = true;
      return;
    }
    if (runtime.jobsMode === 'inline' || !this.queue) {
      if (jobId && this.pending.some((p) => p.jobId === jobId)) return;
      this.pending.push({ name, data, runAt: Date.now() + delay, jobId });
      return;
    }
    await this.queue.add(name, data, {
      delay,
      jobId,
      attempts: 5,
      backoff: { type: 'exponential', delay: 30_000 },
      removeOnComplete: 1000,
      removeOnFail: 5000,
    });
  }

  private timer?: NodeJS.Timeout;
  private ticking: Promise<number> | null = null;
  private lastTick = 0;
  /** This server queued work that should not wait, such as a reply to a customer. */
  private soon = false;

  /** db mode: run what is due, and for `ms` more, whatever this server queues to run at once. */
  async drain(ms: number) {
    const until = Date.now() + ms;
    await this.tick();
    while (this.soon || Date.now() < until) {
      if (this.soon) await this.tick();
      else await new Promise((r) => setTimeout(r, 250));
    }
  }

  /** db mode: run what is due now. Cheap to call often: at most once every 15 seconds, one at a time. */
  tick(force = false): Promise<number> {
    if (runtime.jobsMode !== 'db' || process.env.JOBS_ENABLED === 'false') return Promise.resolve(0);
    if (this.ticking) return this.ticking;
    if (!force && !this.soon && Date.now() - this.lastTick < 15_000) return Promise.resolve(0);
    this.lastTick = Date.now();
    this.soon = false;
    this.ticking = this.runClaimed()
      .catch((e) => { logger.error(`background jobs: ${e.message}`, e.stack, 'Jobs'); return 0; })
      .finally(() => { this.ticking = null; });
    return this.ticking;
  }

  private async runClaimed(): Promise<number> {
    const until = Date.now() + 40_000;
    let ran = 0;
    while (Date.now() < until) {
      // A job whose instance disappeared is free again after five minutes.
      const jobs = await this.db.q<{ id: string; name: string; data: any; every_ms: number | null; attempts: number }>(
        `UPDATE background_jobs SET locked_until = now() + interval '5 minutes', attempts = attempts + 1
         WHERE id IN (SELECT id FROM background_jobs WHERE done_at IS NULL AND run_at <= now() AND (locked_until IS NULL OR locked_until < now())
                      ORDER BY run_at LIMIT 8 FOR UPDATE SKIP LOCKED)
         RETURNING id, name, data, every_ms, attempts`);
      if (!jobs.length) break;
      await Promise.all(jobs.map(async (j) => {
        let error: string | null = null;
        try {
          await this.dispatch(j.name, j.data);
        } catch (e: any) {
          error = String(e?.message ?? e).slice(0, 500);
          logger.error(`job ${j.name} failed: ${error}`, e?.stack, 'Jobs');
        }
        const again = j.every_ms ?? (error && j.attempts < 5 ? 30_000 * 2 ** (j.attempts - 1) : null);
        await this.db.q(
          `UPDATE background_jobs SET locked_until = NULL, last_error = $2, done_at = CASE WHEN $3::bigint IS NULL THEN now() END,
             run_at = CASE WHEN $3::bigint IS NULL THEN run_at ELSE now() + $3::bigint * interval '1 millisecond' END,
             attempts = CASE WHEN every_ms IS NULL THEN attempts ELSE 0 END
           WHERE id = $1`, [j.id, error, again]);
      }));
      ran += jobs.length;
    }
    if (ran) await this.db.q(`DELETE FROM background_jobs WHERE done_at < now() - interval '2 days'`);
    return ran;
  }

  private async dispatch(name: string, data: any) {
    const h = this.handlers.get(name);
    if (!h) throw new Error(`No handler for job ${name}`);
    await requestContext.run({ requestId: `job:${name}`, businessId: data?.businessId }, () => h(data));
  }

  /** Inline mode: run every pending job due at or before `now` (tests drive time with this). */
  async runDue(now = Date.now(), names?: string[]) {
    let ran = 0;
    for (;;) {
      const i = this.pending.findIndex((p) => p.runAt <= now && (!names || names.includes(p.name)));
      if (i < 0) return ran;
      const [job] = this.pending.splice(i, 1);
      await this.dispatch(job.name, job.data);
      ran++;
    }
  }

  async onModuleDestroy() {
    clearInterval(this.timer);
    await this.worker?.close().catch(() => undefined);
    await this.queue?.close().catch(() => undefined);
  }
}

/** Called on a timer by the host (vercel.json) so jobs run even when nobody is using Orbit. */
@Controller('internal')
export class JobsController {
  constructor(private readonly jobs: JobsService) {}
  @Public()
  @Get('jobs')
  async run(@Headers('authorization') auth = '') {
    const want = Buffer.from(`Bearer ${process.env.CRON_SECRET ?? ''}`);
    const got = Buffer.from(auth);
    if (!process.env.CRON_SECRET || got.length !== want.length || !timingSafeEqual(got, want)) throw new UnauthorizedException();
    return { ran: await this.jobs.tick(true) };
  }
}

@Global()
@Module({ controllers: [JobsController], providers: [JobsService], exports: [JobsService] })
export class JobsModule {}
