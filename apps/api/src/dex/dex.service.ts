import { Injectable, OnModuleInit } from '@nestjs/common';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import QRCode from 'qrcode';
import { DEX_DEFAULTS, WEEKDAYS, addDays, dexDomain, dexIsLive, localParts, weekdayOf, zonedTimeToUtc, type DexAsk, type DexSettings, type DexStep } from '@orbit/shared';
import { DbService, type Tx } from '../db/db.service';
import { JobsService } from '../jobs/jobs.service';
import { AuditService } from '../audit/audit.service';
import { AppError, badRequest, forbidden, notFound } from '../common/errors';
import { liveToBusiness } from '../realtime/live';
import { logger } from '../logger';
import { runtime } from '../config';
import type { AuthUser, Tenant } from '../auth/types';
import { AiUnavailableError } from '../ai/provider';
import { answered, asked, finishedSteps, newSteps, onStep } from './steps';
import { Busy, check, dexPrompt, dexReady, forClaude, forLaptop, fromClaude, ownClaude, mailUrl, readPicture, think, type Finish, type Message, type Steps, type Use } from './brain';
import { DexBilling } from './dex.billing';
import { reply, smallTalk, type Talk } from './talk';

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const PAIR_MS = 10 * 60_000;
/** The laptop checks in at least every 10 seconds. */
const ON = `l.last_seen_at > now() - interval '45 seconds'`;
const LIVE = `status IN ('queued', 'running', 'paused', 'asking', 'signin')`;
/** Dex only talked: it counts, but it is not a job to list. */
const JUST_TALK = `(status = 'done' AND actions = 0 AND steps = '[]' AND result IS NULL AND repeat_id IS NULL)`;
/** One job may take this many actions and cost this much before Dex must wrap up. */
const MAX_ACTIONS = 200;
const MAX_USD = 2;
const THINK_MS = 190_000;
const LANG: Record<string, string> = { en: 'English', hi: 'Hindi', kn: 'Kannada' };

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const settingsOf = (raw: any): DexSettings => ({ ...DEX_DEFAULTS, ...(raw ?? {}), other: false });

export interface Laptop { id: string; businessId: string }
export interface Result { id: string; text?: string; image?: string; error?: boolean; file?: { name: string; data: string } }
/** One yes. The laptop checks that the page still shows what the owner said yes to. */
interface Grant { kind: string; to?: string; subject?: string; body?: string }
interface Turn { uses: Use[]; results: Record<string, any>; cut?: boolean; file?: boolean }
interface Batch { actions: { id: string; name: string; input: any }[]; grants: Grant[] }
export interface StepBody { seq: number; types?: boolean; results?: Result[]; shot?: string; pointer?: { x: number; y: number }; lost?: boolean; open?: string; claude?: { state: 'ready' | 'missing' | 'signed_out'; have: number }; answer?: { turn: number; text?: string; error?: string } }
const CLAUDE: Record<string, string> = {
  missing: 'I could not find Claude on your laptop. Install it, open a terminal, type claude and sign in, then ask me again.',
  signed_out: 'Claude is not signed in on your laptop. Open a terminal, type claude and sign in, then ask me again.',
  limit: 'Your Claude plan has reached its limit for now. Ask me again when it is back.',
  failed: 'Claude on your laptop did not answer. Please ask me again.',
};

const text = (t: string) => [{ type: 'text', text: t }];
const jpeg = (b64?: string) => (b64 && b64.startsWith('/9j/') && b64.length < 2_500_000 ? b64 : null);

/**
 * Dex works on the owner's laptop. The laptop app asks for the next few actions,
 * carries them out, and reports back; the thinking, the owner's answers and the
 * limits are here. The laptop checks the rules once more before every click.
 */
@Injectable()
export class DexService implements OnModuleInit {
  constructor(private readonly db: DbService, private readonly jobs: JobsService, private readonly audit: AuditService, private readonly billing: DexBilling) {}
  /** Replaced in tests. */
  think = think;
  onModuleInit() {
    this.jobs.register('dex.sweep', () => this.sweep());
  }

  // ------------------------------------------------------------ the owner's phone

  private laptop(tx: Tx) {
    return tx.one(`SELECT l.*, ${ON} AS on FROM dex_laptops l WHERE revoked_at IS NULL`);
  }
  private json(j: any) {
    return {
      id: j.id, ask: j.ask, title: j.title, status: j.status, steps: j.steps, doing: j.note?.startsWith('{') ? JSON.parse(j.note) : null, pending: j.pending?.id && !j.pending.answer ? (j.pending as DexAsk) : null,
      result: j.result, error: j.error, actions: j.actions, pointer: j.pointer, shotAt: j.shot_at, file: j.file_name, undone: j.undone, repeatId: j.repeat_id, at: j.created_at, endedAt: j.ended_at,
    };
  }
  private readonly cols = `id, ask, title, status, steps, note, pending, result, error, actions, pointer, shot_at, file_name, undone, repeat_id, created_at, ended_at`;

  overview(t: Tenant, u: AuthUser) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const l = await this.laptop(tx);
      const mine = !!l && l.user_id === t.userId && !u.impersonation;
      const biz = (await tx.one(`SELECT timezone FROM businesses WHERE id = app_current_business()`))!;
      const base = {
        ready: dexReady(t.businessId), access: await this.billing.access(tx, l?.machine_hash ?? null), timezone: biz.timezone as string,
        laptop: l ? { id: l.id, name: l.name, os: l.os, on: !!l.on, accepted: !!l.accepted_at, folder: l.folder, settings: settingsOf(l.settings), mine } : null,
      };
      // What Dex saw and did is for the person whose laptop it is.
      if (!mine) return { ...base, live: null, jobs: [], messages: [], repeats: [] };
      const jobs = (await tx.q(`SELECT ${this.cols} FROM dex_jobs WHERE NOT ${JUST_TALK} ORDER BY created_at DESC LIMIT 40`)).map((j) => this.json(j));
      return {
        ...base, live: jobs.find((j) => dexIsLive(j.status)) ?? null, jobs,
        messages: (await tx.q(`SELECT id, job_id AS "jobId", mine, body, created_at AS at FROM dex_messages ORDER BY created_at DESC LIMIT 60`)).reverse(),
        repeats: await tx.q(`SELECT id, title, ask, dow, to_char(at_time, 'HH24:MI') AS time, enabled, next_at AS "nextAt" FROM dex_repeats ORDER BY created_at`),
      };
    });
  }

  /** The laptop, but only for the person who connected it. */
  private async mustBeMine(tx: Tx, t: Tenant, u: AuthUser) {
    if (u.impersonation) throw forbidden('Support cannot use Dex for the owner.');
    const l = await this.laptop(tx);
    if (!l) throw badRequest('no_laptop', 'Connect your laptop first.');
    if (l.user_id !== t.userId) throw forbidden('Only the person who connected this laptop can use Dex on it.');
    return l;
  }
  private async mine<T>(t: Tenant, u: AuthUser, id: string, fn: (tx: Tx, job: any, laptop: any) => Promise<T>) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const l = await this.mustBeMine(tx, t, u);
      const j = await tx.one(`SELECT ${this.cols}, turn, seq, laptop_id FROM dex_jobs WHERE id = $1 FOR UPDATE`, [id]);
      if (!j) throw notFound();
      return fn(tx, j, l);
    }, t.userId);
  }
  private say(tx: Tx, jobId: string | null, mine: boolean, body: object) {
    return tx.q(`INSERT INTO dex_messages (job_id, mine, body) VALUES ($1, $2, $3)`, [jobId, mine, JSON.stringify(body)]);
  }
  private push(tx: Tx, userId: string, key: string, body: object, link = '/dex') {
    return tx.q(`INSERT INTO push_outbox (kind, title, body, link, user_id) VALUES ('needsYou', $1, $2, $3, $4)`, [JSON.stringify({ key }), JSON.stringify(body), link, userId]);
  }

  /** A message to Dex: small talk, the answer to its question, a word during a job, or a new job. */
  message(t: Tenant, u: AuthUser, raw: string) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const l = await this.mustBeMine(tx, t, u);
      const live = await tx.one(`SELECT ${this.cols}, turn FROM dex_jobs WHERE ${LIVE} FOR UPDATE`);
      // Small talk leaves a running job, and a "send it?" that is waiting, just as they are.
      const talk = live?.status === 'asking' && live.pending.kind === 'question' ? null : smallTalk(raw);
      if (talk) return { jobId: await this.chat(tx, l, raw, talk, t.userId) };
      if (live) {
        await this.say(tx, live.id, true, { text: raw });
        if (live.status === 'asking') await this.answerIn(tx, live, l, live.pending.kind === 'question', raw);
        else await tx.q(`UPDATE dex_jobs SET nudge = concat_ws(E'\\n', nudge, $2::text), updated_at = now() WHERE id = $1`, [live.id, `The owner writes: ${raw}`]);
        liveToBusiness(tx, { type: 'dex.changed' });
        return { jobId: live.id as string };
      }
      return { jobId: await this.newJob(tx, l, raw, t.userId, {}) };
    }, t.userId);
  }

  /** Is there anything left of the month, or of the free ones? One message at a time, so two at once cannot share the last. */
  private async room(tx: Tx, l: any) {
    await tx.q(`SELECT 1 FROM dex_laptops WHERE id = $1 FOR UPDATE`, [l.id]);
    const a = await this.billing.access(tx, l.machine_hash);
    if (!a.paid && !a.freeLeft) throw new AppError(402, 'dex_plan', 'Your free jobs are used up. Add Dex to go on.');
    if (a.paid && a.used >= a.cap) throw new AppError(402, 'dex_cap', `You have used this month's ${a.cap} jobs and chats. New ones come on the 1st.`);
    return a;
  }

  /** A friendly word back, at once, awake or asleep. It uses one of the month's, like a job. */
  private async chat(tx: Tx, l: any, raw: string, kind: Talk, userId: string) {
    const a = await this.room(tx, l);
    const j = (await tx.one(`INSERT INTO dex_jobs (laptop_id, ask, title, status, machine_hash, created_by, counted, free, ended_at) VALUES ($1, $2, left($2, 60), 'done', $3, $4, true, $5, now()) RETURNING id`, [l.id, raw, l.machine_hash, userId, !a.paid]))!;
    const last = await tx.one(`SELECT body->>'key' AS key FROM dex_messages WHERE body->>'key' LIKE 'dex.t.%' ORDER BY created_at DESC LIMIT 1`);
    const who = await tx.one(`SELECT name FROM users WHERE id = $1`, [userId]);
    await this.say(tx, j.id, true, { text: raw, talk: true });
    await this.say(tx, j.id, false, reply(kind, who?.name ?? '', last?.key ?? null));
    liveToBusiness(tx, { type: 'dex.changed' });
    return j.id as string;
  }

  private async newJob(tx: Tx, l: any, ask: string, userId: string, o: { repeatId?: string; title?: string; wait?: boolean }) {
    if (!dexReady(l.business_id)) throw new AppError(503, 'dex_not_ready', 'Dex is not switched on yet. Please try again soon.');
    await this.room(tx, l);
    const ready = l.on && l.accepted_at;
    // Asked by hand while the laptop is off: check whether it should wait. A weekly job simply waits.
    const status = o.wait ? 'waiting' : ready ? 'queued' : 'offline';
    const title = o.title ?? (ask.length > 60 ? `${ask.slice(0, 57).trimEnd()}...` : ask);
    await tx.q(`UPDATE dex_jobs SET status = 'cancelled', ended_at = now() WHERE status = 'offline'`);
    const j = (await tx.one(`INSERT INTO dex_jobs (laptop_id, repeat_id, ask, title, status, machine_hash, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`, [l.id, o.repeatId ?? null, ask, title, status, l.machine_hash, userId]))!;
    await this.say(tx, j.id, true, { text: ask });
    if (status === 'offline') await this.say(tx, j.id, false, { key: 'dex.m.asleep' });
    liveToBusiness(tx, { type: 'dex.changed' });
    return j.id as string;
  }

  act(t: Tenant, u: AuthUser, id: string, what: 'pause' | 'resume' | 'stop' | 'wait' | 'cancel') {
    return this.mine(t, u, id, async (tx, j) => { await this.actIn(tx, j, what); return { ok: true }; });
  }
  private async actIn(tx: Tx, j: any, what: string) {
    if (what === 'stop' && dexIsLive(j.status)) await this.end(tx, j.id, 'stopped', { key: 'dex.m.stopped' });
    else if (what === 'cancel' && ['offline', 'waiting'].includes(j.status)) await this.end(tx, j.id, 'cancelled', { key: 'dex.m.cancelled' });
    else if (what === 'wait' && j.status === 'offline') {
      await tx.q(`UPDATE dex_jobs SET status = 'waiting', updated_at = now() WHERE id = $1`, [j.id]);
      await this.say(tx, j.id, false, { key: 'dex.m.waiting' });
    } else if (what === 'pause' && ['queued', 'running'].includes(j.status)) await tx.q(`UPDATE dex_jobs SET status = 'paused', updated_at = now() WHERE id = $1`, [j.id]);
    else if (what === 'resume' && j.status === 'paused')
      await tx.q(`UPDATE dex_jobs SET status = 'running', updated_at = now(), nudge = concat_ws(E'\\n', nudge, 'The owner used the laptop for a while. Look at the page again before going on.') WHERE id = $1`, [j.id]);
    liveToBusiness(tx, { type: 'dex.changed' });
  }

  answer(t: Tenant, u: AuthUser, id: string, askId: string, ok: boolean, words?: string) {
    return this.mine(t, u, id, async (tx, j, l) => {
      // An old screen must never approve a newer question.
      if (j.status !== 'asking' || j.pending?.id !== askId) throw new AppError(409, 'moved_on', 'Dex has moved on. Please look again.');
      if (words) await this.say(tx, j.id, true, { text: words });
      await this.answerIn(tx, j, l, ok, words);
      liveToBusiness(tx, { type: 'dex.changed' });
      return { ok: true };
    });
  }
  private async answerIn(tx: Tx, j: any, l: any, ok: boolean, words?: string) {
    const p = j.pending as DexAsk;
    const turn = j.turn as Turn;
    let reply = p.kind === 'question' ? (words ? `The owner answers: ${words}` : ok ? 'The owner says yes.' : 'The owner says no.')
      : ok ? `The owner said yes. You may do this one ${p.kind} now, exactly as shown.` : words ? `Not yet. The owner writes: ${words}` : 'The owner said no. Do not do it.';
    if (ok && p.kind === 'site') {
      const site = dexDomain(p.site ?? '');
      const s = settingsOf(l.settings);
      if (site && !s.sites.includes(site)) await tx.q(`UPDATE dex_laptops SET settings = $2 WHERE id = $1`, [l.id, JSON.stringify({ ...s, sites: [...s.sites, site] })]);
      reply = `The owner said yes. ${site} is allowed now.`;
    }
    turn.results[p.id] = { content: text(reply) };
    const grant = ok && ['send', 'delete', 'install'].includes(p.kind) ? { grant: { kind: p.kind, to: p.to, subject: p.subject, body: p.body } } : null;
    if (['send', 'delete'].includes(p.kind) && j.steps?.length) await this.steps(tx, j.id, answered(j.steps, ok));
    await tx.q(`UPDATE dex_jobs SET status = 'running', turn = $2, pending = $3, updated_at = now() WHERE id = $1`, [j.id, JSON.stringify(turn), grant && JSON.stringify(grant)]);
  }

  undo(t: Tenant, u: AuthUser, id: string) {
    return this.mine(t, u, id, async (tx, j, l) => {
      if (j.status !== 'done' || !j.result?.undo || j.undone) throw badRequest('no_undo', 'This cannot be undone any more.');
      if (await tx.one(`SELECT 1 FROM dex_jobs WHERE ${LIVE}`)) throw badRequest('busy', 'Dex is busy with another job. Please wait for it to finish.');
      const job = await this.newJob(tx, l, j.result.undo, t.userId, {});
      await tx.q(`UPDATE dex_jobs SET undone = true WHERE id = $1`, [id]);
      return { jobId: job };
    });
  }

  settings(t: Tenant, u: AuthUser, patch: Partial<DexSettings>) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const l = await this.mustBeMine(tx, t, u);
      const next = { ...settingsOf(l.settings), ...patch, other: false }; // other apps need a model that can see the screen
      if (patch.sites) {
        next.sites = [...new Set(patch.sites.map((s) => {
          const d = dexDomain(s);
          if (!d) throw badRequest('bad_site', `"${s}" is not a website address.`);
          return d;
        }))];
      }
      await tx.q(`UPDATE dex_laptops SET settings = $2 WHERE id = $1`, [l.id, JSON.stringify(next)]);
      liveToBusiness(tx, { type: 'dex.changed' });
      return next;
    }, t.userId);
  }

  async disconnect(t: Tenant, u: AuthUser) {
    // Any owner may cut a laptop off, not only the person who connected it.
    if (u.impersonation) throw forbidden('Support cannot do this for the owner.');
    await this.db.withTenant(t.businessId, async (tx) => {
      const l = await this.laptop(tx);
      if (!l) throw notFound();
      if (l.user_id !== t.userId && t.role !== 'owner') throw forbidden('Only the owner can do this.');
      await this.cutOff(tx, l.id);
    });
    await this.audit.write({ businessId: t.businessId, actorId: t.userId, action: 'dex.laptop_disconnected', entity: 'dex_laptop' });
    return { ok: true };
  }
  private async cutOff(tx: Tx, laptopId: string) {
    for (const j of await tx.q(`SELECT id FROM dex_jobs WHERE laptop_id = $1 AND (${LIVE} OR status IN ('offline', 'waiting'))`, [laptopId])) await this.end(tx, j.id, 'stopped', { key: 'dex.m.stopped' });
    await tx.q(`UPDATE dex_laptops SET revoked_at = now() WHERE id = $1`, [laptopId]);
    liveToBusiness(tx, { type: 'dex.changed' });
  }

  picture(t: Tenant, u: AuthUser, id: string, col: 'shot' | 'file') {
    return this.mine(t, u, id, async (tx) => {
      const r = await tx.one(`SELECT ${col} AS data, file_name AS name FROM dex_jobs WHERE id = $1`, [id]);
      if (!r?.data) throw notFound();
      return { data: r.data as Buffer, name: r.name as string };
    });
  }

  // ------------------------------------------------------------ every week

  private nextAt(dow: number, time: string, tz: string, after = new Date()) {
    const today = localParts(after, tz).date;
    for (let i = 0; i < 9; i++) {
      const d = addDays(today, i);
      const at = zonedTimeToUtc(d, time, tz);
      if ((WEEKDAYS.indexOf(weekdayOf(d)) + 1) % 7 === dow && at > after) return at;
    }
    throw new Error('no such day');
  }
  repeat(t: Tenant, u: AuthUser, b: { jobId: string; dow: number; time: string }) {
    return this.mine(t, u, b.jobId, async (tx, j) => {
      if (j.repeat_id) throw badRequest('already', 'This job already repeats.');
      if ((await tx.one(`SELECT count(*)::int AS n FROM dex_repeats`))!.n >= 20) throw badRequest('too_many', 'That is as many weekly jobs as Dex can keep. Remove one first.');
      const tz = (await tx.one(`SELECT timezone FROM businesses WHERE id = app_current_business()`))!.timezone;
      const r = (await tx.one(`INSERT INTO dex_repeats (ask, title, dow, at_time, next_at, created_by) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [j.ask, j.title, b.dow, b.time, this.nextAt(b.dow, b.time, tz), t.userId]))!;
      await tx.q(`UPDATE dex_jobs SET repeat_id = $2 WHERE id = $1`, [j.id, r.id]);
      liveToBusiness(tx, { type: 'dex.changed' });
      return { id: r.id };
    });
  }
  changeRepeat(t: Tenant, u: AuthUser, id: string, b: { enabled?: boolean; dow?: number; time?: string } | null) {
    return this.db.withTenant(t.businessId, async (tx) => {
      await this.mustBeMine(tx, t, u);
      const r = await tx.one(`SELECT r.*, to_char(at_time, 'HH24:MI') AS time, b.timezone FROM dex_repeats r JOIN businesses b ON b.id = r.business_id WHERE r.id = $1`, [id]);
      if (!r) throw notFound();
      if (!b) await tx.q(`DELETE FROM dex_repeats WHERE id = $1`, [id]);
      else {
        const [dow, time] = [b.dow ?? r.dow, b.time ?? r.time];
        await tx.q(`UPDATE dex_repeats SET enabled = $2, dow = $3, at_time = $4, next_at = $5 WHERE id = $1`, [id, b.enabled ?? r.enabled, dow, time, this.nextAt(dow, time, r.timezone)]);
      }
      liveToBusiness(tx, { type: 'dex.changed' });
      return { ok: true };
    }, t.userId);
  }

  // ------------------------------------------------------------ connecting a laptop

  /** The laptop shows a code. It becomes connected only when a phone says yes and then the person at the laptop does too. */
  async pairStart(b: { name: string; os: string; machine: string }) {
    await this.db.q(`DELETE FROM dex_pairings WHERE expires_at < now() - interval '1 hour'`);
    const secret = randomBytes(32).toString('base64url');
    for (let i = 0; i < 6; i++) {
      const code = Array.from({ length: 3 }, () => LETTERS[randomInt(LETTERS.length)]).join('') + String(randomInt(1000)).padStart(3, '0');
      const r = await this.db.one(
        `INSERT INTO dex_pairings (code, secret_hash, name, os, machine_hash, expires_at) VALUES ($1, $2, $3, $4, $5, now() + $6 * interval '1 millisecond') ON CONFLICT (code) DO NOTHING RETURNING expires_at`,
        [code, sha(secret), b.name, b.os, sha(`dex:${b.machine}`), PAIR_MS]);
      if (!r) continue;
      const url = `${runtime.webBaseUrl}/dex/connect?c=${code}`;
      return { code, secret, url, expiresAt: r.expires_at, qrSvg: await QRCode.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' }) };
    }
    throw new AppError(503, 'busy', 'Please try again.');
  }
  async pairPoll(code: string, secret: string) {
    const p = await this.db.one(`SELECT * FROM dex_pairings WHERE code = $1`, [code]);
    if (!p || !same(p.secret_hash, sha(secret))) throw notFound();
    if (p.status === 'denied') return { status: 'denied' };
    if (p.status === 'pending') return { status: new Date(p.expires_at) < new Date() ? 'expired' : 'pending' };
    // The laptop keeps this: which business, which laptop, and the secret only it knows.
    return { status: 'approved', key: `${p.business_id}.${p.laptop_id}.${secret}` };
  }
  private async pending(tx: { one: Tx['one'] }, code: string, lock = '') {
    const p = await tx.one(`SELECT * FROM dex_pairings WHERE code = $1 ${lock}`, [code]);
    if (!p || p.status !== 'pending' || new Date(p.expires_at) < new Date()) throw badRequest('code_expired', 'That code has run out. Ask the laptop for a new one.');
    return p;
  }
  async peek(code: string) {
    const p = await this.pending(this.db, code);
    return { name: p.name as string, os: p.os as string, at: p.created_at };
  }
  async connect(t: Tenant, u: AuthUser, code: string, allow: boolean) {
    if (u.impersonation) throw forbidden('Support cannot connect a laptop for the owner.');
    const r = await this.db.withTenant(t.businessId, async (tx) => {
      const p = await this.pending(tx, code, 'FOR UPDATE');
      if (!allow) {
        await tx.q(`UPDATE dex_pairings SET status = 'denied' WHERE code = $1`, [code]);
        return { ok: true };
      }
      const old = await this.laptop(tx);
      // Connecting the same laptop again (a new install) replaces it; a second laptop does not.
      if (old && old.machine_hash !== p.machine_hash) throw badRequest('one_laptop', `Dex works on one laptop. Disconnect ${old.name} first.`);
      if (old && old.user_id !== t.userId) throw forbidden('This laptop belongs to someone else on your team.');
      if (old) await this.cutOff(tx, old.id);
      const l = (await tx.one(`INSERT INTO dex_laptops (user_id, name, os, secret_hash, machine_hash, settings) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [t.userId, p.name, p.os, p.secret_hash, p.machine_hash, JSON.stringify(old?.settings ?? DEX_DEFAULTS)]))!;
      await tx.q(`UPDATE dex_pairings SET status = 'approved', laptop_id = $2, business_id = $3 WHERE code = $1`, [code, l.id, t.businessId]);
      liveToBusiness(tx, { type: 'dex.changed' });
      return { ok: true, name: p.name };
    }, t.userId);
    await this.audit.write({ businessId: t.businessId, actorId: t.userId, action: allow ? 'dex.laptop_connected' : 'dex.laptop_refused', entity: 'dex_laptop' });
    return r;
  }

  // ------------------------------------------------------------ the laptop

  async auth(key: string): Promise<Laptop> {
    const m = key.match(/^([0-9a-f-]{36})\.([0-9a-f-]{36})\.([\w-]{40,50})$/);
    const l = m && (await this.db.withTenant(m[1], (tx) => tx.one(
      `SELECT l.secret_hash FROM dex_laptops l JOIN businesses b ON b.id = l.business_id JOIN memberships m ON m.business_id = l.business_id AND m.user_id = l.user_id AND m.status = 'active' AND m.role IN ('owner', 'manager')
       WHERE l.id = $1 AND l.revoked_at IS NULL AND b.status <> 'suspended'`, [m[2]])).catch(() => null));
    if (!m || !l || !same(l.secret_hash, sha(m[3]))) throw new AppError(401, 'laptop_gone', 'This laptop is not connected any more.');
    return { id: m[2], businessId: m[1] };
  }

  /** The laptop checks in: what may Dex use, and is there work? */
  state(lap: Laptop, b: { folder?: string; accept?: boolean }) {
    return this.db.withTenant(lap.businessId, async (tx) => {
      const l = (await tx.one(`SELECT l.*, ${ON} AS on, b.name AS business, u.name AS person FROM dex_laptops l JOIN businesses b ON b.id = l.business_id JOIN users u ON u.id = l.user_id WHERE l.id = $1`, [lap.id]))!;
      if (b.accept && !l.accepted_at) {
        await tx.q(`UPDATE dex_laptops SET accepted_at = now() WHERE id = $1`, [l.id]);
        l.accepted_at = new Date();
        l.on = false; // so the phone hears about it below
      }
      if (b.folder && b.folder !== l.folder) await tx.q(`UPDATE dex_laptops SET folder = $2 WHERE id = $1`, [l.id, b.folder]);
      if (!l.on || Date.now() - new Date(l.last_seen_at).getTime() > 15_000) await tx.q(`UPDATE dex_laptops SET last_seen_at = now() WHERE id = $1`, [l.id]);
      if (!l.on) liveToBusiness(tx, { type: 'dex.changed' });
      let job = await tx.one(`SELECT id, title, ask, status, note, pending, seq FROM dex_jobs WHERE laptop_id = $1 AND ${LIVE}`, [l.id]);
      if (!job && l.accepted_at) {
        job = await tx.one(`UPDATE dex_jobs SET status = 'queued', updated_at = now() WHERE id = (SELECT id FROM dex_jobs WHERE laptop_id = $1 AND status = 'waiting' ORDER BY created_at LIMIT 1 FOR UPDATE) RETURNING id, title, ask, status, note, pending, seq`, [l.id]);
        if (job) {
          await this.push(tx, l.user_id, 'push.dex.started', { key: 'dex.m.plain', params: { text: job.title } }, `/dex/watch`);
          liveToBusiness(tx, { type: 'dex.changed' });
        }
      }
      return {
        name: l.name, business: l.business, person: l.person, accepted: !!l.accepted_at, settings: settingsOf(l.settings), claude: ownClaude(lap.businessId),
        job: job ? { id: job.id, title: job.title, status: job.status, seq: job.seq, doing: job.note?.startsWith('{') ? JSON.parse(job.note) : null, pending: job.pending?.id ? { kind: job.pending.kind, title: job.pending.title } : null } : null,
      };
    });
  }
  bye(lap: Laptop, forget: boolean) {
    return this.db.withTenant(lap.businessId, async (tx) => {
      if (forget) await this.cutOff(tx, lap.id);
      else await tx.q(`UPDATE dex_laptops SET last_seen_at = NULL WHERE id = $1`, [lap.id]);
      liveToBusiness(tx, { type: 'dex.changed' });
      return { ok: true };
    });
  }

  /** Buttons on the laptop itself: stop, pause, carry on, or "I'm signed in". It cannot answer what Dex asks the phone. */
  laptopAct(lap: Laptop, jobId: string, what: 'pause' | 'resume' | 'stop' | 'signed_in' | 'skip_sign_in') {
    return this.db.withTenant(lap.businessId, async (tx) => {
      const j = await tx.one(`SELECT ${this.cols}, turn FROM dex_jobs WHERE id = $1 AND laptop_id = $2 FOR UPDATE`, [jobId, lap.id]);
      if (!j) throw notFound();
      if (what === 'signed_in' || what === 'skip_sign_in') {
        if (j.status !== 'signin') return { ok: true };
        const turn = j.turn as Turn;
        turn.results[j.pending.id] = { content: text(what === 'signed_in' ? 'The owner says they are signed in. Look at the page to see.' : 'The owner skipped signing in. Do what you can without it, or finish and say what is missing.') };
        await tx.q(`UPDATE dex_jobs SET status = 'running', pending = NULL, turn = $2, updated_at = now() WHERE id = $1`, [j.id, JSON.stringify(turn)]);
        liveToBusiness(tx, { type: 'dex.changed' });
      } else await this.actIn(tx, j, what);
      return { ok: true };
    });
  }

  /** The laptop reports what happened and gets the next few actions. Safe to call again after a lost answer. */
  async step(lap: Laptop, jobId: string, b: StepBody) {
    let body: StepBody | null = b;
    const own = ownClaude(lap.businessId) ? b.claude : undefined;
    const wrong = own && (own.state !== 'ready' ? own.state : b.answer?.error);
    if (wrong) {
      await this.db.withTenant(lap.businessId, async (tx) => {
        const j = await tx.one(`SELECT status FROM dex_jobs WHERE id = $1 AND laptop_id = $2 FOR UPDATE`, [jobId, lap.id]);
        if (j && dexIsLive(j.status)) await this.end(tx, jobId, 'failed', { text: `${CLAUDE[wrong]}${wrong === 'limit' && b.answer?.text ? ` (${b.answer.text.slice(0, 160)})` : ''}` });
      });
      return { status: 'failed', seq: b.seq, actions: [], grants: [] };
    }
    if (own && b.answer?.text) await this.heard(lap, jobId, fromClaude(b.answer.text), b.answer.turn);
    for (let round = 0; round < 5; round++) {
      const next = await this.advance(lap, jobId, body, !!b.types);
      body = null;
      if ('reply' in next) return next.reply;
      if (own) {
        // The laptop asks at its own pace, one thing at a time: nothing here is busy meanwhile.
        await this.db.withTenant(lap.businessId, (tx) => tx.q(`UPDATE dex_jobs SET busy_until = NULL WHERE id = $1`, [jobId]));
        return { status: 'thinking', seq: b.seq, actions: [], grants: [], wait: 0, think: forClaude(next.system, next.messages, own.have) };
      }
      let a;
      try {
        await this.readPictures(lap, jobId, next.messages);
        a = await this.think(next.system, next.messages);
      } catch (e) {
        // The free allowance comes back by itself, usually within a minute: the laptop asks again then.
        if (e instanceof Busy && !(e.day && e.ms > 5 * 60_000)) {
          const wait = Math.min(Math.ceil(e.ms), 60_000);
          await this.db.withTenant(lap.businessId, (tx) => tx.q(`UPDATE dex_jobs SET busy_until = now() + $2 * interval '1 millisecond', updated_at = now() WHERE id = $1`, [jobId, wait]));
          return { status: 'thinking', seq: b.seq, actions: [], grants: [], wait };
        }
        logger.error(`Dex job ${jobId}: ${(e as Error).message}`, undefined, 'Dex');
        await this.db.withTenant(lap.businessId, async (tx) => {
          const j = await tx.one(`SELECT status FROM dex_jobs WHERE id = $1 FOR UPDATE`, [jobId]);
          if (j && dexIsLive(j.status)) await this.end(tx, jobId, 'failed', { key: e instanceof Busy ? 'dex.m.day_full' : e instanceof AiUnavailableError ? 'dex.m.no_brain' : 'dex.m.failed' });
        });
        return { status: 'failed', seq: b.seq, actions: [], grants: [] };
      }
      await this.heard(lap, jobId, a);
    }
    return { status: 'thinking', seq: b.seq, actions: [], grants: [] };
  }

  /** Photos from the folder become words before Dex thinks, and stay words. */
  private async readPictures(lap: Laptop, jobId: string, messages: Message[]) {
    const last = messages.at(-1)!;
    let any = false;
    for (const r of last.content) for (const [i, c] of (Array.isArray(r.content) ? r.content : []).entries()) {
      if (c.type !== 'image') continue;
      r.content[i] = { type: 'text', text: await readPicture(c.source.data).catch((e) => { logger.warn(`Dex picture: ${e.message}`, 'Dex'); return 'The picture could not be read. Tell the owner.'; }) };
      any = true;
    }
    if (any) await this.db.withTenant(lap.businessId, (tx) => tx.q(`UPDATE dex_turns SET content = $2 WHERE job_id = $1 AND n = (SELECT max(n) FROM dex_turns WHERE job_id = $1)`, [jobId, JSON.stringify(last.content)]));
  }

  private advance(lap: Laptop, jobId: string, b: StepBody | null, types = false): Promise<{ reply: any } | { system: string; messages: Message[] }> {
    return this.db.withTenant(lap.businessId, async (tx) => {
      const j = await tx.one(`SELECT id, ask, title, status, steps, note, seq, batch, turn, pending, nudge, system, actions, counted, cost_usd::float AS cost, busy_until > now() AS busy, created_by FROM dex_jobs WHERE id = $1 AND laptop_id = $2 FOR UPDATE`, [jobId, lap.id]);
      if (!j) throw notFound();
      const l = (await tx.one(`SELECT l.*, b.name AS business, b.timezone, b.default_language, u.name AS person FROM dex_laptops l JOIN businesses b ON b.id = l.business_id JOIN users u ON u.id = l.user_id WHERE l.id = $1`, [lap.id]))!;
      const settings = settingsOf(l.settings);
      const say = (status: string, batch: Batch | null = null) => ({ reply: { status, seq: j.seq as number, settings, actions: batch?.actions ?? [], grants: batch?.grants ?? [] } });
      if (!dexIsLive(j.status)) return say(j.status);

      let turn = j.turn as Turn | null;
      if (b) {
        if (b.shot || b.pointer) {
          const shot = jpeg(b.shot);
          await tx.q(`UPDATE dex_jobs SET shot = COALESCE($2, shot), shot_at = CASE WHEN $2 IS NULL THEN shot_at ELSE now() END, pointer = COALESCE($3, pointer) WHERE id = $1`, [j.id, shot && Buffer.from(shot, 'base64'), b.pointer ? JSON.stringify(b.pointer) : null]);
          liveToBusiness(tx, { type: 'dex.changed' });
        }
        const batch = j.batch as Batch | null;
        if (batch && turn) {
          if (b.seq !== j.seq || (!b.results?.length && !b.lost)) return say(j.status, batch); // its answer never arrived: here it is again
          for (const act of batch.actions) {
            const r = b.results?.find((x) => x.id === act.id);
            if (act.name === '_file') {
              const data = r?.file ? Buffer.from(r.file.data, 'base64') : null;
              if (data && data.length <= 3_500_000) await tx.q(`UPDATE dex_jobs SET file = $2, file_name = $3 WHERE id = $1`, [j.id, data, r!.file!.name.replace(/[\\/\r\n"]/g, '').slice(0, 120)]);
              continue;
            }
            const img = jpeg(r?.image);
            turn.results[act.id] = r
              ? { content: [...(r.text ? text(r.text.slice(0, 20_000)) : []), ...(img ? [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: img } }] : r.text ? [] : text('Done.'))], ...(r.error ? { is_error: true } : {}) }
              : { content: text('The laptop app was restarted, so this may or may not have happened. Check before doing it again.'), is_error: true };
          }
          j.batch = null;
          j.seq++;
          await tx.q(`UPDATE dex_jobs SET turn = $2, batch = NULL, seq = $3, updated_at = now() WHERE id = $1`, [j.id, JSON.stringify(turn), j.seq]);
        }
      }
      if (['paused', 'asking', 'signin'].includes(j.status)) return say(j.status);
      if (j.busy) return say('thinking');
      if (j.batch) return say(j.status, j.batch);
      if (j.status === 'queued') {
        await tx.q(`UPDATE dex_jobs SET status = 'running', started_at = COALESCE(started_at, now()), updated_at = now() WHERE id = $1`, [j.id]);
        liveToBusiness(tx, { type: 'dex.changed' });
      }

      // What Dex asked for last time, part by part, in its own order.
      let failed = false;
      const send: Use[] = [];
      for (const u of turn?.uses ?? []) {
        const done = turn!.results[u.id];
        if (done) { failed ||= !!done.is_error && forLaptop(u); continue; }
        const put = (t: string, bad = false) => { turn!.results[u.id] = { content: text(t), ...(bad ? { is_error: true } : {}) }; };
        if (turn!.cut) { put('Your answer was cut off, so nothing was done. Do a little at a time.', true); continue; }
        const c = check(u);
        if (!c.ok) { put(c.error, true); failed = true; continue; }
        if (forLaptop(u)) {
          if (failed) put('Not executed: an earlier action in this turn failed.', true);
          else send.push(u);
          continue;
        }
        if (send.length) break; // the laptop's part comes first
        if (u.name === 'set_steps') {
          const s = c.input as Steps;
          j.steps = newSteps(s.steps, j.steps);
          await tx.q(`UPDATE dex_jobs SET title = $2, note = $3, steps = $4, updated_at = now() WHERE id = $1`, [j.id, s.title, JSON.stringify({ t: s.doing ?? s.title, n: s.note ?? null }), JSON.stringify(j.steps)]);
          liveToBusiness(tx, { type: 'dex.changed' });
          put('Shown to the owner.');
          continue;
        }
        if (failed) { put('Not done: something before this failed. Look again first.', true); continue; }
        if (u.name === 'step') {
          j.steps = onStep(j.steps ?? [], c.input.n);
          await this.steps(tx, j.id, j.steps, c.input.doing);
          put('Shown to the owner.');
          continue;
        }
        if (u.name === 'finish') {
          const f = c.input as Finish;
          if (f.file && settings.files && !turn!.file) {
            turn!.file = true;
            await tx.q(`UPDATE dex_jobs SET turn = $2 WHERE id = $1`, [j.id, JSON.stringify(turn)]);
            return say('running', await this.hand(tx, j, [{ type: 'tool_use', id: 'file', name: '_file', input: { path: f.file } }]));
          }
          await this.finished(tx, j, f);
          return say('done');
        }
        const signin = u.name === 'need_sign_in';
        const { file: _f, ...rest } = c.input;
        const p = signin ? { id: u.id, kind: 'signin', title: c.input.what } : { ...rest, id: u.id };
        if (!signin && p.kind === 'site' && !dexDomain(p.site ?? '')) { put('Give the website in "site", like indiamart.com.', true); continue; }
        await tx.q(`UPDATE dex_jobs SET status = $2, pending = $3, turn = $4, updated_at = now() WHERE id = $1`, [j.id, signin ? 'signin' : 'asking', JSON.stringify(p), JSON.stringify(turn)]);
        if (['send', 'delete'].includes(p.kind) && j.steps?.length) await this.steps(tx, j.id, asked(j.steps));
        await this.say(tx, j.id, false, signin ? { key: 'dex.m.sign_in', params: { what: p.title } } : { text: p.title, ask: u.id });
        await this.push(tx, l.user_id, signin ? 'push.dex.sign_in' : 'push.dex.asks', { key: 'dex.m.plain', params: { text: p.title } }, p.kind === 'question' ? '/dex' : signin ? '/dex/watch' : '/dex/check');
        liveToBusiness(tx, { type: 'dex.changed' });
        return say(signin ? 'signin' : 'asking');
      }
      if (send.length) {
        await tx.q(`UPDATE dex_jobs SET turn = $2 WHERE id = $1`, [j.id, JSON.stringify(turn)]);
        return say('running', await this.hand(tx, j, send, types));
      }

      // Everything is answered: Dex's next turn.
      if (j.cost > MAX_USD * 1.25 || j.actions > MAX_ACTIONS * 1.25) {
        await this.end(tx, j.id, 'failed', { key: 'dex.m.too_long' });
        return say('failed');
      }
      const extra = [j.nudge, j.cost > MAX_USD || j.actions > MAX_ACTIONS ? 'This job has reached its limit. Do not start anything new: call finish now and say what is done and what is left.' : null].filter(Boolean).join('\n');
      const was = await tx.one(`SELECT n, role FROM dex_turns WHERE job_id = $1 ORDER BY n DESC LIMIT 1`, [j.id]);
      let n: number = was?.n ?? 0;
      let system = j.system as string | null;
      let content: any[] | null;
      if (was?.role === 'user' && !turn?.uses.length) content = null; // Dex was asked this and never answered: ask again
      else if (!turn) {
        const p = localParts(new Date(), l.timezone);
        system = dexPrompt({ business: l.business, person: l.person || 'the owner', language: LANG[l.default_language] ?? 'English', os: l.os, folder: l.folder, today: `${weekdayOf(p.date)} ${p.date}`, settings });
        const before = await tx.q(`SELECT mine, body FROM dex_messages WHERE job_id <> $1 AND body ? 'text' AND NOT body ? 'talk' AND created_at > now() - interval '1 day' ORDER BY created_at DESC LIMIT 6`, [j.id]);
        content = text(`${before.length ? `Earlier messages, only for context:\n${before.reverse().map((m) => `${m.mine ? 'Owner' : 'Dex'}: ${m.body.text}`).join('\n')}\n\nThe job now:\n` : ''}${j.ask}${b?.open ? `\n\n(Your window still has ${b.open} open from before.)` : ''}`);
      } else {
        content = turn.uses.map((u) => ({ type: 'tool_result', tool_use_id: u.id, ...turn.results[u.id] }));
        if (extra || !content.length) content.push(...text(extra || 'Use a tool to go on, or call finish if the job is over.'));
      }
      if (content) await tx.q(`INSERT INTO dex_turns (job_id, n, role, content) VALUES ($1, $2, 'user', $3)`, [j.id, ++n, JSON.stringify(content)]);
      await tx.q(`UPDATE dex_jobs SET system = $2, nudge = ${content ? 'NULL' : 'nudge'}, turn = '{"uses":[],"results":{}}', busy_until = now() + $3 * interval '1 millisecond', updated_at = now() WHERE id = $1`, [j.id, system, THINK_MS]);
      const messages = await tx.q(`SELECT role, content FROM dex_turns WHERE job_id = $1 ORDER BY n`, [j.id]);
      return { system: system!, messages: messages as Message[] };
    });
  }

  /** The list on the owner's phone, and what is happening now in words. */
  private async steps(tx: Tx, id: string, steps: DexStep[], doing?: string) {
    const now = doing ?? steps.find((s) => s.s === 1 && s.t)?.t;
    await tx.q(`UPDATE dex_jobs SET steps = $2, note = COALESCE($3, note), updated_at = now() WHERE id = $1`, [id, JSON.stringify(steps), now ? JSON.stringify({ t: now, n: null }) : null]);
    liveToBusiness(tx, { type: 'dex.changed' });
  }

  /** Give the laptop its next actions. The first ones make the job count towards the month; one that only needed words counts when it is answered. */
  private async hand(tx: Tx, j: any, uses: Use[], types = false): Promise<Batch> {
    // A laptop that can type an email in front of the owner does; an older one opens it already filled in.
    const batch: Batch = { actions: uses.map((u) => (u.name === 'write_email' ? (types ? { id: u.id, name: 'write_email', input: { ...u.input, url: mailUrl(u.input ?? {}) } } : { id: u.id, name: 'open_site', input: { url: mailUrl(u.input ?? {}) } }) : { id: u.id, name: u.name, input: u.input ?? {} })), grants: j.pending?.grant ? [j.pending.grant] : [] };
    if (!j.counted) await this.count(tx, j);
    await tx.q(`UPDATE dex_jobs SET batch = $2, pending = NULL, actions = actions + $3 WHERE id = $1`, [j.id, JSON.stringify(batch), uses.length]);
    return batch;
  }
  private async count(tx: Tx, j: any) {
    const machine = (await tx.one(`SELECT machine_hash FROM dex_jobs WHERE id = $1`, [j.id]))!.machine_hash;
    const paid = (await this.billing.access(tx, machine)).paid;
    await tx.q(`UPDATE dex_jobs SET counted = true, free = $2 WHERE id = $1`, [j.id, !paid]);
  }

  /** Dex has answered: keep it, unless the owner stopped the job meanwhile. */
  private heard(lap: Laptop, jobId: string, a: { content: any[]; stop: string | null; cost: number }, waiting?: number) {
    return this.db.withTenant(lap.businessId, async (tx) => {
      const j = await tx.one(`SELECT id, status, steps, counted, created_by FROM dex_jobs WHERE id = $1 FOR UPDATE`, [jobId]);
      if (!j) return;
      if (waiting) { // from the laptop: only for the turn that is waiting, and only once
        const t = await tx.one(`SELECT n, role FROM dex_turns WHERE job_id = $1 ORDER BY n DESC LIMIT 1`, [jobId]);
        if (t?.n !== waiting || t.role !== 'user') return;
      }
      await tx.q(`UPDATE dex_jobs SET busy_until = NULL, cost_usd = cost_usd + $2 WHERE id = $1`, [jobId, a.cost]);
      if (!dexIsLive(j.status)) return;
      if (a.stop === 'refusal') return this.end(tx, jobId, 'failed', { key: 'dex.m.refused' });
      const uses = a.content.filter((x) => x.type === 'tool_use') as Use[];
      const words = a.content.filter((x) => x.type === 'text').map((x) => x.text).join('\n').trim();
      // Said something without doing anything: in the middle of a job that is mostly thinking aloud, so it is asked once more.
      const before = uses.length ? null : await tx.one(`SELECT content FROM dex_turns WHERE job_id = $1 AND role = 'assistant' ORDER BY n DESC LIMIT 1`, [jobId]);
      const aloud = !!words && !!before && before.content.some((x: any) => x.type === 'tool_use');
      if (!uses.length && !aloud && a.stop !== 'max_tokens') return words ? this.finished(tx, j, { reply: words.slice(0, 1500) }) : this.end(tx, jobId, 'failed', { key: 'dex.m.failed' });
      if (!a.content.length) return this.end(tx, jobId, 'failed', { key: 'dex.m.failed' });
      await tx.q(`INSERT INTO dex_turns (job_id, n, role, content) SELECT $1, max(n) + 1, 'assistant', $2 FROM dex_turns WHERE job_id = $1`, [jobId, JSON.stringify(a.content)]);
      const turn: Turn = { uses: uses.map((u) => ({ type: 'tool_use', id: u.id, name: u.name, input: u.input })), results: {}, ...(a.stop === 'max_tokens' ? { cut: true } : {}) };
      await tx.q(`UPDATE dex_jobs SET turn = $2 WHERE id = $1`, [jobId, JSON.stringify(turn)]);
    });
  }

  private async finished(tx: Tx, j: any, f: Finish) {
    if (!j.counted && f.worked !== false) await this.count(tx, j);
    const result = f.headline || f.facts?.length ? { headline: f.headline, total: f.total, facts: f.facts, undo: f.undo } : null;
    await tx.q(`UPDATE dex_jobs SET result = $2, steps = $3 WHERE id = $1`, [j.id, result && JSON.stringify(result), JSON.stringify(finishedSteps(j.steps ?? [], f.worked !== false))]);
    await this.end(tx, j.id, 'done', { text: f.reply });
  }

  private async end(tx: Tx, id: string, status: string, message: { key?: string; text?: string }) {
    const j = await tx.one(`UPDATE dex_jobs SET status = $2, ended_at = now(), updated_at = now(), batch = NULL, turn = NULL, pending = NULL, nudge = NULL, busy_until = NULL, system = NULL, error = $3 WHERE id = $1 RETURNING created_by, title, actions`, [id, status, status === 'failed' ? message.key ?? null : null]);
    await tx.q(`DELETE FROM dex_turns WHERE job_id = $1`, [id]);
    await this.say(tx, id, false, message);
    if (j && (status === 'failed' || (status === 'done' && j.actions))) await this.push(tx, j.created_by, status === 'done' ? 'push.dex.done' : 'push.dex.failed', message.text ? { key: 'dex.m.plain', params: { text: message.text } } : { key: message.key });
    liveToBusiness(tx, { type: 'dex.changed' });
  }

  // ------------------------------------------------------------ once a minute

  async sweep() {
    await this.db.q(`DELETE FROM dex_pairings WHERE expires_at < now() - interval '1 hour'`);
    const stale = await this.db.adminTx((tx) => tx.q(
      `SELECT j.id, j.business_id, j.status FROM dex_jobs j JOIN dex_laptops l ON l.id = j.laptop_id
       WHERE (j.status IN ('queued', 'running') AND j.updated_at < now() - interval '10 minutes' AND (l.last_seen_at IS NULL OR l.last_seen_at < now() - interval '10 minutes'))
          OR (j.status IN ('paused', 'asking', 'signin') AND j.updated_at < now() - interval '12 hours')
          OR (j.status = 'offline' AND j.updated_at < now() - interval '1 day') OR (j.status = 'waiting' AND j.updated_at < now() - interval '3 days') LIMIT 50`));
    for (const s of stale) {
      const [status, key] = ['queued', 'running'].includes(s.status) ? ['failed', 'dex.m.lost'] : ['offline', 'waiting'].includes(s.status) ? ['cancelled', 'dex.m.never_woke'] : ['stopped', 'dex.m.no_answer'];
      await this.db.withTenant(s.business_id, (tx) => this.end(tx, s.id, status, { key }));
    }
    // Pictures of the screen and files are kept a week.
    await this.db.adminTx((tx) => tx.q(`UPDATE dex_jobs SET shot = NULL, shot_at = NULL, file = NULL, file_name = NULL WHERE (shot IS NOT NULL OR file IS NOT NULL) AND ended_at < now() - interval '7 days'`));
    for (const r of await this.db.adminTx((tx) => tx.q(`SELECT id, business_id FROM dex_repeats WHERE enabled AND next_at <= now() ORDER BY next_at LIMIT 50`))) {
      await this.db.withTenant(r.business_id, async (tx) => {
        const x = await tx.one(`SELECT r.*, to_char(at_time, 'HH24:MI') AS time, b.timezone FROM dex_repeats r JOIN businesses b ON b.id = r.business_id WHERE r.id = $1 AND enabled AND next_at <= now() FOR UPDATE OF r`, [r.id]);
        if (!x) return;
        await tx.q(`UPDATE dex_repeats SET next_at = $2 WHERE id = $1`, [x.id, this.nextAt(x.dow, x.time, x.timezone)]);
        const l = await this.laptop(tx);
        if (!l || l.user_id !== x.created_by || (await tx.one(`SELECT 1 FROM dex_jobs WHERE repeat_id = $1 AND (status = 'waiting' OR ${LIVE})`, [x.id]))) return;
        try {
          await this.newJob(tx, l, x.ask, x.created_by, { repeatId: x.id, title: x.title, wait: true });
          if (!l.on) await this.push(tx, x.created_by, 'push.dex.asleep', { key: 'dex.m.plain', params: { text: x.title } });
        } catch (e) {
          // Out of jobs, or Dex is off: say so once and leave the weekly job in place.
          if (!(e instanceof AppError)) throw e;
          await this.say(tx, null, false, { key: 'dex.m.weekly_skipped', params: { title: x.title } });
          await this.push(tx, x.created_by, 'push.dex.skipped', { key: 'dex.m.plain', params: { text: x.title } });
        }
      }).catch((e) => logger.error(`Dex weekly job: ${e.message}`, e.stack, 'Dex'));
    }
  }
}
