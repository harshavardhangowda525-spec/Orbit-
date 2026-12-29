import { DurableObject } from 'cloudflare:workers';
import { handleAsNodeRequest } from 'cloudflare:node';

/** The server of an earlier wake-up in this same process, if any. Its connections ended with it; only its port is left. */
let before;

/** Orbit's API: the same server as anywhere else, started on the first request and kept while in use. */
export class OrbitServer extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    globalThis.orbitWaitUntil = (p) => ctx.waitUntil(p);
    // Until Orbit can think and reach its channels, due work waits in the database instead of failing.
    process.env.JOBS_ENABLED = env.GROQ_API_KEY && env.META_APP_SECRET ? 'true' : 'false';
  }

  start() {
    return (this.up ??= (async () => {
      const { createApp } = await import('../../apps/api/dist/app.factory.js');
      const { attachWebSockets } = await import('../../apps/api/dist/realtime/ws.gateway.js');
      const { startJobs } = await import('../../apps/api/dist/jobs/start.js');
      const app = await createApp();
      attachWebSockets(app, app.getHttpServer());
      await startJobs(app).catch((e) => console.error('background jobs did not start', e));
      if (before) Object.getPrototypeOf(before).close.call(before);
      before = app.getHttpServer();
      await app.listen(0);
      this.port = before.address().port;
      return app;
    })().catch((e) => { this.up = null; throw e; })); // a failed start is tried again
  }

  async fetch(req) {
    const app = await this.start();
    if (req.headers.get('upgrade')?.toLowerCase() !== 'websocket') return handleAsNodeRequest(this.port, req);
    const [client, live] = Object.values(new WebSocketPair());
    const url = new URL(req.url);
    const refuse = { destroy: () => { live.accept(); live.close(4404, 'not found'); } };
    app.getHttpServer().emit('upgrade', { url: url.pathname + url.search, headers: Object.fromEntries(req.headers), live }, refuse, Buffer.alloc(0));
    return new Response(null, { status: 101, webSocket: client });
  }
}

/**
 * Right by the database (Singapore). Named after the version, so every deploy or new key starts a fresh server at once:
 * laptops check in every few seconds, and that kept the old one awake and answering.
 */
const server = (env) => env.SERVER.get(env.SERVER.idFromName(`orbit-${env.VERSION?.id ?? 'local'}`), { locationHint: 'apac-se' });

export default {
  fetch(req, env) {
    // Express reads the visitor's address from here; whatever the visitor sent themselves does not count.
    const headers = new Headers(req.headers);
    headers.set('x-forwarded-for', req.headers.get('cf-connecting-ip') ?? '');
    headers.set('x-forwarded-proto', 'https');
    return server(env).fetch(new Request(req, { headers }));
  },
  async scheduled(_event, env) {
    await server(env).fetch('https://orbit/internal/jobs', { headers: { authorization: `Bearer ${env.CRON_SECRET}` } });
  },
};
