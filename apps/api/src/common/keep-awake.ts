import type { INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { JobsService } from '../jobs/jobs.service';

/** The host's way to hear "I am still working after the answer was sent": Cloudflare's (set by cloud/api) or Vercel's. */
function waitUntil(p: Promise<unknown>) {
  (globalThis as any).orbitWaitUntil?.(p);
  (globalThis as any)[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil?.(p);
}

/**
 * On Vercel and Cloudflare the server sleeps as soon as it has answered. Orbit does some work after
 * answering (replying to a WhatsApp message, reminders that are due), so each request
 * holds it awake for that: a few seconds after a change, and until due jobs are done.
 */
export function keepAwake(app: INestApplication) {
  const jobs = app.get(JobsService);
  return (req: Request, res: Response, next: NextFunction) => {
    waitUntil(new Promise<void>((done) => {
      res.once('close', () => {
        void jobs.drain(req.method === 'GET' || req.method === 'OPTIONS' ? 0 : 12_000).finally(done);
      });
    }));
    next();
  };
}
