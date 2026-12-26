import 'reflect-metadata';
// Vercel recognises the server's entry file by this import.
import type { NestApplication } from '@nestjs/core';
import { createServer, Server } from 'node:http';
import { createApp } from './app.factory';
import { config, onVercel } from './config';
import { logger } from './logger';
import { attachWebSockets } from './realtime/ws.gateway';
import { JobsService } from './jobs/jobs.service';

async function startJobs(app: NestApplication) {
  if (process.env.JOBS_ENABLED !== 'false') {
    await app.get(JobsService).start([{ name: 'briefing.sweep', everyMs: 15 * 60_000 }, { name: 'powers.gmail_poll', everyMs: 5 * 60_000 }, { name: 'powers.outlook_poll', everyMs: 5 * 60_000 }, { name: 'powers.sheets_poll', everyMs: 10 * 60_000 }, { name: 'powers.reviews_poll', everyMs: 15 * 60_000 }, { name: 'ledger.reminders', everyMs: 60 * 60_000 }, { name: 'ledger.sync_links', everyMs: 30 * 60_000 }, { name: 'ledger.deposit_expiry', everyMs: 10 * 60_000 }, { name: 'nudge.renewals', everyMs: 6 * 60 * 60_000 }, { name: 'usage.resume', everyMs: 10 * 60_000 }, { name: 'messages.deliver', everyMs: 60_000 }, { name: 'messages.broadcasts', everyMs: 60_000 }, { name: 'admin.hourly', everyMs: 60 * 60_000 }, { name: 'admin.watch', everyMs: 15 * 60_000 }, { name: 'hold.sweep', everyMs: 60_000 }, { name: 'khata.daily', everyMs: 15 * 60_000 }, { name: 'teach.hours', everyMs: 30 * 60_000 }, { name: 'bookings.noshow', everyMs: 5 * 60_000 }, { name: 'push.send', everyMs: 20_000 }, { name: 'referrals.check', everyMs: 60 * 60_000 }, { name: 'muse.due', everyMs: 60_000 }, { name: 'muse.week', everyMs: 60 * 60_000 }, { name: 'muse.insights', everyMs: 6 * 60 * 60_000 }, { name: 'account.logins', everyMs: 60 * 60_000 }]);
  }
}

async function main() {
  const app = (await createApp()) as unknown as NestApplication;
  app.enableShutdownHooks();
  await app.listen(config.port);
  attachWebSockets(app, app.getHttpServer());
  await startJobs(app);
  logger.log(`Orbit API listening on :${config.port}`, 'Main');
}

const failed = (e: unknown) => {
  logger.error(e instanceof Error ? e.message : String(e), e instanceof Error ? e.stack : undefined, 'Main');
  process.exit(1);
};

/**
 * Vercel is handed the server itself, straight away; that is how it passes on live
 * connections as well as requests. Whatever arrives while Orbit starts waits for it.
 */
function forVercel(): Server {
  const sockets = new Server();
  const ready = (async () => {
    const app = (await createApp()) as unknown as NestApplication;
    await app.init();
    attachWebSockets(app, sockets);
    await startJobs(app);
    return app.getHttpAdapter().getInstance() as (req: unknown, res: unknown) => void;
  })();
  ready.catch(failed);
  const server = createServer((req, res) => void ready.then((handle) => handle(req, res)));
  server.on('upgrade', (req, socket, head) => void ready.then(() => sockets.emit('upgrade', req, socket, head)));
  return server.listen(config.port);
}

export default onVercel ? forVercel() : void main().catch(failed);
