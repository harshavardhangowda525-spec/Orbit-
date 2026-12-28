import 'reflect-metadata';
// Vercel recognises the server's entry file by this import.
import type { NestApplication } from '@nestjs/core';
import { createApp } from './app.factory';
import { config } from './config';
import { logger } from './logger';
import { attachWebSockets } from './realtime/ws.gateway';
import { startJobs } from './jobs/start';

async function main() {
  const app = (await createApp()) as unknown as NestApplication;
  app.enableShutdownHooks();
  // Before listening: Vercel passes on live connections only if the server is already waiting for them.
  attachWebSockets(app, app.getHttpServer());
  // Also before listening: on Vercel nothing after listen() runs.
  await startJobs(app).catch((e) => logger.error(`background jobs did not start: ${e.message}`, e.stack, 'Main'));
  await app.listen(config.port);
  logger.log(`Orbit API listening on :${config.port}`, 'Main');
}

main().catch((e) => {
  logger.error(e instanceof Error ? e.message : String(e), e instanceof Error ? e.stack : undefined, 'Main');
  process.exit(1);
});
