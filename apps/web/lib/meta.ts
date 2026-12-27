'use client';

/**
 * Meta's own popups for one-click connect: WhatsApp Embedded Signup and
 * Facebook Login for Business (Pages + Instagram). The browser only ever gets a
 * short-lived code; Orbit's server swaps it for tokens.
 */
export interface MetaSetup {
  oneClick: { whatsapp: boolean; pages: boolean; instagram?: boolean };
  appId: string | null;
  version: string;
  whatsappConfigId: string | null;
  loginConfigId: string | null;
  instagramAppId?: string | null;
  instagramConfigId?: string | null;
}

declare global {
  interface Window {
    FB?: any;
    fbAsyncInit?: () => void;
  }
}

let sdk: Promise<any> | null = null;
let ready: any = null;

function loadSdk(appId: string, version: string): Promise<any> {
  if (sdk) return sdk;
  sdk = new Promise((resolve, reject) => {
    window.fbAsyncInit = () => {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version });
      ready = window.FB;
      resolve(window.FB);
    };
    const s = document.createElement('script');
    s.src = 'https://connect.facebook.net/en_US/sdk.js';
    s.async = true;
    s.defer = true;
    s.crossOrigin = 'anonymous';
    s.onerror = () => {
      sdk = null;
      reject(new Error('Could not load Facebook. Check your connection and try again.'));
    };
    document.body.appendChild(s);
  });
  return sdk;
}

/**
 * Load Facebook's script as soon as the Powers screen opens. Meta's window must open
 * straight from the tap: phone browsers (Safari above all) block a window that opens
 * after waiting for a script to download.
 */
export function preloadMeta(setup: MetaSetup | null | undefined) {
  if (!setup?.appId || (!setup.oneClick.whatsapp && !setup.oneClick.pages)) return;
  loadSdk(setup.appId, setup.version).catch(() => undefined);
}

/** Thrown when Facebook is still loading: the tap could not open Meta's window in time. */
export class MetaNotReady extends Error {
  constructor() {
    super('meta_not_ready');
  }
}
function sdkNow(setup: MetaSetup) {
  if (ready) return ready;
  preloadMeta(setup);
  throw new MetaNotReady();
}

/** Only messages from Facebook itself (exact host match, not "anything ending in facebook.com"). */
function fromFacebook(origin: string) {
  try {
    const h = new URL(origin).hostname;
    return h === 'facebook.com' || h.endsWith('.facebook.com');
  } catch {
    return false;
  }
}

/** Opens Meta's window synchronously (call straight from the tap). Rejects with 'cancelled' if it closes without a code. */
function login(FB: any, configId: string, extras?: object): Promise<string> {
  return new Promise((resolve, reject) => {
    FB.login(
      (r: any) => (r?.authResponse?.code ? resolve(r.authResponse.code) : reject(new Error('cancelled'))),
      { config_id: configId, response_type: 'code', override_default_response_type: true, ...(extras ? { extras } : {}) },
    );
  });
}

/** WhatsApp Embedded Signup: the owner logs in and picks (or adds) their number in Meta's window. */
export async function whatsappSignup(setup: MetaSetup): Promise<{ code: string; phoneNumberId: string; wabaId: string }> {
  const FB = sdkNow(setup);
  let session: { phoneNumberId: string; wabaId: string } | null = null;
  let failure: string | null = null;
  let cancelledAt: string | null = null;
  const onMessage = (e: MessageEvent) => {
    if (!fromFacebook(e.origin)) return;
    try {
      const d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      if (d?.type !== 'WA_EMBEDDED_SIGNUP') return;
      if (String(d.event).startsWith('FINISH') && d.data?.phone_number_id && d.data?.waba_id) session = { phoneNumberId: String(d.data.phone_number_id), wabaId: String(d.data.waba_id) };
      else if (d.event === 'ERROR') failure = d.data?.error_message ?? 'WhatsApp setup failed.';
      else if (d.event === 'CANCEL') cancelledAt = String(d.data?.current_step ?? 'unknown');
    } catch {
      /* not ours */
    }
  };
  window.addEventListener('message', onMessage);
  try {
    // Opened in the same tick as the tap, so the browser lets the window through.
    const code = await login(FB, setup.whatsappConfigId!, { setup: {}, featureType: '', sessionInfoVersion: '3' });
    // The number details arrive as a separate message; give it a few seconds.
    for (let i = 0; i < 100 && !session && !failure; i++) await new Promise((r) => setTimeout(r, 100));
    if (failure) throw new Error(failure);
    if (!session) throw new Error(cancelledAt ? 'cancelled' : 'WhatsApp did not say which number you chose. Please try again.');
    const s = session as { phoneNumberId: string; wabaId: string };
    return { code, ...s };
  } finally {
    window.removeEventListener('message', onMessage);
  }
}

/** Facebook Login for Business: the owner ticks their Page (and its Instagram account). */
export function pagesLogin(setup: MetaSetup): Promise<string> {
  const FB = sdkNow(setup);
  return login(FB, setup.loginConfigId!);
}

// ---------- sign-in by redirect (phones and the installed app) ----------

/** 'igu' is Meta's Unified login (Instagram or Facebook, no Page), 'ig' Instagram's own login; 'instagram' goes through a Facebook Page. */
export type MetaFlow = 'whatsapp' | 'messenger' | 'instagram' | 'ig' | 'igu';
const PENDING = 'orbit.metaConnect';
/** The Page list from a Facebook sign-in that came back by redirect, for the Powers screen to show. */
export const PAGE_PICK = 'orbit.metaPagePick';

/**
 * Pop-ups from a phone browser or the installed app open Facebook as a full page that never
 * returns. There, Orbit sends the owner to Meta's sign-in page instead, and Meta sends them
 * back to /connect/meta with a code.
 */
export function preferRedirect(): boolean {
  if (typeof window === 'undefined') return false;
  const installed = window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
  const phone = window.matchMedia?.('(pointer: coarse)').matches && Math.min(window.innerWidth, window.innerHeight) < 820;
  return !!(installed || phone);
}

export const metaReturnUrl = () => `${window.location.origin}/connect/meta`;

function begin(flow: MetaFlow) {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
  localStorage.setItem(PENDING, JSON.stringify({ flow, nonce, at: Date.now() }));
  return `${flow}.${nonce}`;
}

/** Sign in with Instagram on a full page, on every device: no Facebook Page or pop-up. */
export function startInstagramLogin(setup: MetaSetup) {
  if (setup.instagramConfigId) {
    // prompt=login: always offer Instagram as well as Facebook, also to someone already signed in to Facebook.
    const u = new URLSearchParams({ client_id: setup.appId!, config_id: setup.instagramConfigId, redirect_uri: metaReturnUrl(), response_type: 'code', prompt: 'login', state: begin('igu') });
    window.location.assign(`https://www.facebook.com/${setup.version}/dialog/oauth?${u}`);
    return;
  }
  const q = new URLSearchParams({
    client_id: setup.instagramAppId!,
    redirect_uri: metaReturnUrl(),
    response_type: 'code',
    scope: 'instagram_business_basic,instagram_business_manage_messages,instagram_business_content_publish',
    enable_fb_login: 'false',
    state: begin('ig'),
  });
  window.location.assign(`https://www.instagram.com/oauth/authorize?${q}`);
}

export function startMetaRedirect(setup: MetaSetup, flow: MetaFlow) {
  const q = new URLSearchParams({
    client_id: setup.appId!,
    config_id: (flow === 'whatsapp' ? setup.whatsappConfigId : setup.loginConfigId)!,
    redirect_uri: metaReturnUrl(),
    response_type: 'code',
    override_default_response_type: 'true',
    state: begin(flow),
  });
  if (flow === 'whatsapp') q.set('extras', JSON.stringify({ setup: {}, featureType: '', sessionInfoVersion: '3' }));
  window.location.assign(`https://www.facebook.com/${setup.version}/dialog/oauth?${q}`);
}

/** The sign-in this browser started (and only that one: the state must match), once. */
export function takeMetaPending(state: string | null): MetaFlow | null {
  const raw = localStorage.getItem(PENDING);
  localStorage.removeItem(PENDING);
  if (!raw || !state) return null;
  try {
    const p = JSON.parse(raw) as { flow: MetaFlow; nonce: string; at: number };
    if (Date.now() - p.at > 30 * 60_000 || state !== `${p.flow}.${p.nonce}`) return null;
    return p.flow;
  } catch {
    return null;
  }
}
