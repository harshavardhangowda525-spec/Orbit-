'use strict';
/** Talks to Orbit. Nothing listens on this laptop: it only ever asks. */
const { app, net } = require('electron');
/** Another address is only for trying things out, never in the installed app. */
const API = ((!app.isPackaged && process.env.ORBIT_API) || 'https://orbit-api.infinitywebandapps.workers.dev').replace(/\/$/, '');

class Problem extends Error { constructor(status, code, message) { super(message); this.status = status; this.code = code; } }
/** `key` is this laptop's own key, once it has one. */
async function post(path, body = {}, key = null, ms = 20_000) {
  const stop = AbortSignal.timeout(ms);
  let r;
  try {
    r = await net.fetch(`${API}${path}`, { method: 'POST', signal: stop, credentials: 'omit', headers: { 'content-type': 'application/json', ...(key ? { authorization: `Laptop ${key}` } : {}) }, body: JSON.stringify(body) });
  } catch { throw new Problem(0, 'offline', 'No connection'); }
  const out = await r.json().catch(() => null);
  if (!r.ok) throw new Problem(r.status, out?.error?.code ?? 'error', out?.error?.message ?? 'Something went wrong');
  return out;
}
module.exports = { post };
