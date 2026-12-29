import { DurableObject } from 'cloudflare:workers';
import app from './.open-next/worker.js';

/** Draws the pages. A Durable Object, because one page can need more computing than a plain request is allowed. */
export class OrbitWeb extends DurableObject {
  fetch(req) {
    return app.fetch(req, this.env, this.ctx);
  }
}

export default {
  fetch(req, env) {
    return env.PAGES.get(env.PAGES.idFromName('orbit-sg'), { locationHint: 'apac-se' }).fetch(req);
  },
};
