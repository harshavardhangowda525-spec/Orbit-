'use client';

import { publicEnv } from './env';
import { getSupabase, supabaseToken } from './supabase';
import { markAwake, wakeServer } from './wake';

/** API address: runtime setting on hosted deployments, localhost in development. */
export function apiUrl(): string {
  return publicEnv('API_URL') || 'http://localhost:4000';
}

export class ApiError extends Error {
  /** `details`: the rest of the server's error (e.g. the bill a duplicate matches). */
  constructor(public status: number, public code: string, message: string, public details: Record<string, any> | null = null) {
    super(message);
  }
}

const TOKEN = 'orbit.token';
const ADMIN = 'orbit.adminSession';

/** Admin centre session (after the authenticator code): this browser tab only, 8 hours. */
export const adminSession = {
  get: (): string | null => {
    try {
      const raw = sessionStorage.getItem(ADMIN);
      if (!raw) return null;
      const { token, until } = JSON.parse(raw);
      return until > Date.now() ? token : null;
    } catch {
      return null;
    }
  },
  set: (token: string | null, seconds = 8 * 3600) => {
    try {
      if (token) sessionStorage.setItem(ADMIN, JSON.stringify({ token, until: Date.now() + seconds * 1000 - 60_000 }));
      else sessionStorage.removeItem(ADMIN);
    } catch {}
  },
};
const BUSINESS = 'orbit.business';
const DEVICE = 'orbit.device';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, v: string | null) {
  try {
    if (v === null) localStorage.removeItem(key);
    else localStorage.setItem(key, v);
  } catch {
    /* private mode: session-only */
  }
}

export const session = {
  token: () => read(TOKEN),
  setToken: (t: string | null) => write(TOKEN, t),
  businessId: () => read(BUSINESS),
  setBusinessId: (id: string | null) => write(BUSINESS, id),
  /** This computer was signed in from the owner's phone (its own Orbit token, not a hosted sign-in). */
  linked: () => read(DEVICE) === '1',
  setLinked: (on: boolean) => write(DEVICE, on ? '1' : null),
  clear: () => {
    write(TOKEN, null);
    write(BUSINESS, null);
    write(DEVICE, null);
  },
};

/** A sign-in token that is still valid (refreshed first with Supabase Auth), or null. */
export async function freshToken(force = false): Promise<string | null> {
  if (getSupabase() && !session.linked()) {
    const fresh = await supabaseToken(force);
    if (fresh !== session.token()) session.setToken(fresh);
    return fresh;
  }
  return session.token();
}

let ending = false;
let leaving = false;
/** True once the page is on its way to the login page, so nothing else redirects over it (and loses the "session ended" note). */
export const sessionLeaving = () => leaving;
/**
 * The sign-in can no longer be renewed: forget it and go to the login page once,
 * instead of letting screens keep calling the server with a dead token.
 */
export function sessionEnded() {
  if (ending || typeof window === 'undefined') return;
  ending = true;
  getSupabase()?.auth.signOut({ scope: 'local' }).catch(() => undefined);
  session.clear();
  // The admin console signs in on its own page.
  leaving = !/^\/login/.test(window.location.pathname);
  if (/^\/admin/.test(window.location.pathname)) window.location.href = '/admin';
  else if (leaving) window.location.href = '/login?expired=1';
}

/** Call the Orbit API. Errors come back as ApiError with a plain-language message. */
async function authHeaders(business = true, path = ''): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (getSupabase() && !session.linked()) await freshToken();
  const token = session.token();
  if (token) headers.authorization = `Bearer ${token}`;
  const biz = session.businessId();
  if (business && biz) headers['x-business-id'] = biz;
  const adm = path.startsWith('/admin') ? adminSession.get() : null;
  if (adm) headers['x-admin-session'] = adm;
  return headers;
}

/**
 * POST and read the answer line by line (NDJSON) as the server writes it, so the
 * screen can show each step while it happens.
 */
export async function apiStream(path: string, body: unknown, onEvent: (e: any) => void): Promise<void> {
  const headers = { ...(await authHeaders()), accept: 'application/x-ndjson' };
  let res: Response;
  try {
    res = await fetch(`${apiUrl()}${path}`, { method: 'POST', headers, body: JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'unreachable', 'Orbit could not reach its server. If it was asleep, wait about a minute and try again.');
  }
  if (!res.ok || !res.body) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? 'Something went wrong. Please try again.');
  }
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) onEvent(JSON.parse(line));
    }
    if (done) break;
  }
  if (buf.trim()) onEvent(JSON.parse(buf));
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; business?: boolean } = {}, retried = false, woken = false): Promise<T> {
  const headers = await authHeaders(opts.business !== false, path);
  const method = opts.method ?? (opts.body ? 'POST' : 'GET');
  // First call in a while: nudge the server alongside, so a slow start is explained on screen.
  void wakeServer();
  let res: Response;
  // Reading is safe to repeat once the server is up. Anything that changes data is not: it may have gone through.
  const again = async () => method === 'GET' && !woken && (await wakeServer(true));
  try {
    res = await fetch(`${apiUrl()}${path}`, { method, headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  } catch {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new ApiError(0, 'offline', 'No internet connection. Please check your network and try again.');
    // Online but the API did not answer: asleep (free hosting), restarting, or not set up yet.
    if (await again()) return api<T>(path, opts, retried, true);
    throw new ApiError(0, 'unreachable', 'Orbit could not reach its server. If it was asleep, wait about a minute and try again.');
  }
  const data = await res.json().catch(() => ({}));
  // The host's own "starting up" page, not an answer from Orbit.
  if ([502, 503, 504].includes(res.status) && !data?.error) {
    if (await again()) return api<T>(path, opts, retried, true);
    throw new ApiError(0, 'unreachable', 'Orbit could not reach its server. If it was asleep, wait about a minute and try again.');
  }
  markAwake();
  if (!res.ok) {
    // Signed in, but the server no longer accepts the token: renew it once and retry; if that fails, sign out cleanly.
    if (res.status === 401 && headers.authorization && data?.error?.code === 'unauthorized') {
      if (!retried && getSupabase() && (await freshToken(true))) return api<T>(path, opts, true, woken);
      sessionEnded();
    }
    throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? 'Something went wrong. Please try again.', data?.error ?? null);
  }
  return data as T;
}

/** Download a file from the API (CSV/JSON exports) with the sign-in and admin session. */
/** Upload photos/PDFs (multipart). The browser sets the multipart content type. */
export async function apiUpload<T = any>(path: string, files: Blob[], names: string[] = [], field = 'files'): Promise<T> {
  const headers = await authHeaders(true, path);
  delete headers['content-type'];
  const form = new FormData();
  files.forEach((f, i) => form.append(field, f, names[i] ?? `photo-${i + 1}.${f.type === 'application/pdf' ? 'pdf' : 'jpg'}`));
  let res: Response;
  try {
    res = await fetch(`${apiUrl()}${path}`, { method: 'POST', headers, body: form });
  } catch {
    throw new ApiError(0, 'unreachable', 'Orbit could not reach its server. Please try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? 'Upload failed. Please try again.');
  return data as T;
}

/** A stored photo/PDF as an object URL (for showing the bill behind an expense). */
export async function apiBlobUrl(path: string): Promise<string> {
  const headers = await authHeaders(true, path);
  const res = await fetch(`${apiUrl()}${path}`, { headers });
  if (!res.ok) throw new ApiError(res.status, 'error', 'Could not open the file.');
  return URL.createObjectURL(await res.blob());
}

export async function apiDownload(path: string, filename: string, business = false) {
  const headers = await authHeaders(business, path);
  const res = await fetch(`${apiUrl()}${path}`, { headers });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new ApiError(res.status, d?.error?.code ?? 'error', d?.error?.message ?? 'Download failed.');
  }
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
