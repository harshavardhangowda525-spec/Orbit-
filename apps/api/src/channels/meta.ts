import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Meta Graph API for customer channels: WhatsApp Cloud API, Messenger and
 * Instagram messaging. One Orbit Meta app receives every business's webhooks;
 * each business connects its own number/page with its own access token.
 */
export type MetaChannel = 'whatsapp' | 'messenger' | 'instagram';
export const META_CHANNELS: MetaChannel[] = ['whatsapp', 'messenger', 'instagram'];

export const metaConfig = {
  get appSecret() {
    return process.env.META_APP_SECRET ?? '';
  },
  get verifyToken() {
    // Orbit registers its own webhooks (registerWebhooks), so a token only it can work out is enough.
    return process.env.META_VERIFY_TOKEN || (this.appSecret && createHmac('sha256', this.appSecret).update('orbit webhook verify').digest('hex').slice(0, 40));
  },
  get version() {
    return process.env.META_GRAPH_VERSION || 'v27.0';
  },
  get graph() {
    return `https://graph.facebook.com/${this.version}`;
  },
  get appId() {
    return process.env.META_APP_ID ?? '';
  },
  /** Facebook Login for Business configuration of the "WhatsApp Embedded Signup" kind. */
  get whatsappConfigId() {
    return process.env.META_WA_CONFIG_ID ?? '';
  },
  /** Facebook Login for Business configuration for Pages + Instagram messaging. */
  get loginConfigId() {
    return process.env.META_LOGIN_CONFIG_ID ?? '';
  },
  /** The Instagram app inside the Meta app (Instagram → API setup with Instagram login): sign in with Instagram, no Facebook. */
  get instagramAppId() {
    return process.env.INSTAGRAM_APP_ID ?? '';
  },
  get instagramAppSecret() {
    return process.env.INSTAGRAM_APP_SECRET ?? '';
  },
  /** Configuration made under Instagram → API setup with Unified login: sign in with Instagram or Facebook, no Page. */
  get instagramConfigId() {
    return process.env.META_IG_CONFIG_ID ?? '';
  },
  /** One-click connect needs the app id and the configuration ids as well. */
  get oneClick() {
    return { whatsapp: !!(this.ready && this.appId && this.whatsappConfigId), pages: !!(this.ready && this.appId && this.loginConfigId), instagram: this.unified || !!(this.ready && this.instagramAppId && this.instagramAppSecret) };
  },
  get unified() {
    return !!(this.ready && this.appId && this.instagramConfigId);
  },
  /** Webhooks can be received (and channels connected) only with the app secret and verify token set. */
  get ready() {
    return !!(this.appSecret && this.verifyToken);
  },
};

export class MetaError extends Error {
  constructor(public status: number, message: string, public code?: number) {
    super(message);
  }
}

/** Marks a stored token as coming from Instagram's own login: it works on graph.instagram.com, not on graph.facebook.com. */
const IG = 'instagram:';
export const viaInstagram = (token: string) => token.startsWith(IG);
export const instagramToken = (raw: string) => (viaInstagram(raw) ? raw : IG + raw);

/**
 * Marks a token from Meta's Unified login. It belongs to the owner's business portfolio and works on
 * graph.facebook.com, but with the Instagram account's id: there is no Page behind it.
 */
const UNI = 'unified:';
export const viaUnified = (token: string) => token.startsWith(UNI);
export const unifiedToken = (raw: string) => (viaUnified(raw) ? raw : UNI + raw);
/** Tokens as Meta's dashboard shows them: Instagram's own login gives IG…, Unified login gives EA…. */
export const looksInstagram = (raw: string) => raw.startsWith('IG');

export async function graph(path: string, token: string, init: { method?: string; body?: unknown } = {}) {
  const ig = viaInstagram(token);
  const res = await fetch(`${ig ? `https://graph.instagram.com/${metaConfig.version}` : metaConfig.graph}${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: { authorization: `Bearer ${ig ? token.slice(IG.length) : viaUnified(token) ? token.slice(UNI.length) : token}`, 'content-type': 'application/json' },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new MetaError(res.status, data?.error?.message ?? `Meta API error ${res.status}`, data?.error?.code);
  return data;
}

/** Webhook signature: X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(app secret, raw body). Instagram's own login signs with the Instagram app's secret. */
export function validSignature(raw: Buffer | undefined, header: string | undefined): boolean {
  if (!raw || !header?.startsWith('sha256=')) return false;
  const got = Buffer.from(header.slice(7), 'hex');
  return [metaConfig.appSecret, metaConfig.instagramAppSecret].filter(Boolean).some((secret) => {
    const expected = createHmac('sha256', secret).update(raw).digest();
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
}

// ---------- connecting ----------

/** Checks the details the owner entered and returns a label for the connection. */
export async function checkAccount(channel: MetaChannel, accountId: string, token: string): Promise<string> {
  if (channel === 'whatsapp') {
    const d = await graph(`/${encodeURIComponent(accountId)}?fields=display_phone_number,verified_name`, token);
    return [d.verified_name, d.display_phone_number].filter(Boolean).join(' · ') || accountId;
  }
  if (channel === 'messenger') {
    const d = await graph(`/${encodeURIComponent(accountId)}?fields=name`, token);
    return d.name ?? accountId;
  }
  const d = await graph(`/${encodeURIComponent(accountId)}?fields=username,name`, token);
  return d.username ? `@${d.username}` : d.name ?? accountId;
}

/** Turn on webhooks for this page / Instagram account (WhatsApp is set up in the Meta app instead). */
export async function subscribeApp(channel: MetaChannel, pageId: string, token: string) {
  if (channel === 'whatsapp') return;
  await graph(`/${encodeURIComponent(pageId)}/subscribed_apps`, token, { body: { subscribed_fields: ['messages'] } });
}

/** What Meta should tell Orbit about, and where. */
const HOOKS = ['whatsapp_business_account', 'page', 'instagram'] as const;
/** Points Meta's webhooks at this server. Does nothing when they already do; keeps any other field the app listens to. */
export async function registerWebhooks(apiUrl: string): Promise<{ object: string; ok: boolean; changed: boolean; error?: string }[]> {
  const app = `${metaConfig.appId}|${metaConfig.appSecret}`;
  const callback = `${apiUrl.replace(/\/$/, '')}/webhooks/meta`;
  const now: any[] = (await graph(`/${metaConfig.appId}/subscriptions`, app))?.data ?? [];
  const out = [];
  for (const object of HOOKS) {
    const have = now.find((x) => x.object === object);
    const fields: string[] = (have?.fields ?? []).map((f: any) => (typeof f === 'string' ? f : f.name));
    if (have?.callback_url === callback && have.active !== false && fields.includes('messages')) { out.push({ object, ok: true, changed: false }); continue; }
    try {
      await graph(`/${metaConfig.appId}/subscriptions`, app, { body: { object, callback_url: callback, verify_token: metaConfig.verifyToken, fields: [...new Set([...fields, 'messages'])].join(',') } });
      out.push({ object, ok: true, changed: true });
    } catch (e) {
      out.push({ object, ok: false, changed: false, error: (e as Error).message });
    }
  }
  return out;
}

// ---------- one-click connect (Embedded Signup / Facebook Login for Business) ----------

/** The short-lived code from the Meta popup -> a business token (server to server, within 30 seconds). */
export async function exchangeCode(code: string, redirectUri?: string): Promise<string> {
  // A code from Meta's sign-in page (redirect, not popup) is tied to the address it returned to.
  const q = new URLSearchParams({ client_id: metaConfig.appId, client_secret: metaConfig.appSecret, code, ...(redirectUri ? { redirect_uri: redirectUri } : {}) });
  const res = await fetch(`${metaConfig.graph}/oauth/access_token?${q}`, { signal: AbortSignal.timeout(20_000) });
  const d: any = await res.json().catch(() => ({}));
  if (!res.ok || !d.access_token) throw new MetaError(res.status || 400, d?.error?.message ?? 'Meta did not accept the sign-in. Please try again.');
  return d.access_token;
}

/** The WhatsApp accounts a token was given access to. */
async function grantedWabas(token: string): Promise<string[]> {
  const dbg = await graph(`/debug_token?input_token=${encodeURIComponent(token)}`, `${metaConfig.appId}|${metaConfig.appSecret}`);
  const scopes: { scope: string; target_ids?: string[] }[] = dbg?.data?.granular_scopes ?? [];
  return [...new Set(scopes.filter((g) => g.scope === 'whatsapp_business_management' || g.scope === 'whatsapp_business_messaging').flatMap((g) => g.target_ids ?? []))];
}
const numbersOf = async (wabaId: string, token: string): Promise<string[]> =>
  ((await graph(`/${encodeURIComponent(wabaId)}/phone_numbers?fields=id,display_phone_number`, token))?.data ?? []).map((n: any) => String(n.id));

/**
 * After a sign-in that came back by redirect (phones, the installed app), Meta does not tell
 * the page which number was chosen. The token's granted WhatsApp accounts say it instead.
 */
export async function findWhatsAppNumber(token: string): Promise<{ wabaId: string; phoneNumberId: string }> {
  for (const wabaId of await grantedWabas(token)) {
    const [phoneNumberId] = await numbersOf(wabaId, token);
    if (phoneNumberId) return { wabaId, phoneNumberId };
  }
  throw new MetaError(400, 'No WhatsApp number was shared. Please try again and finish adding your number in Meta\'s window.');
}

/** Which WhatsApp account a number belongs to, for an owner who typed only the number's id. Null when the token does not say. */
export async function findWaba(phoneNumberId: string, token: string): Promise<string | null> {
  if (!metaConfig.appId) return null;
  for (const wabaId of await grantedWabas(token).catch(() => [] as string[])) {
    if ((await numbersOf(wabaId, token).catch(() => [] as string[])).includes(phoneNumberId)) return wabaId;
  }
  return null;
}

/** Receive this WhatsApp account's messages through Orbit's app. */
export async function subscribeWaba(wabaId: string, token: string) {
  await graph(`/${encodeURIComponent(wabaId)}/subscribed_apps`, token, { method: 'POST' });
}

/** Register the number for Cloud API with a two-step verification PIN. */
export async function registerNumber(phoneNumberId: string, token: string, pin: string) {
  await graph(`/${encodeURIComponent(phoneNumberId)}/register`, token, { body: { messaging_product: 'whatsapp', pin } });
}

export interface PageChoice {
  id: string;
  name: string;
  token: string;
  instagram: { id: string; username: string | null } | null;
}

/** Pages the owner granted, each with its Page token and linked Instagram professional account. */
export async function listPages(userToken: string): Promise<PageChoice[]> {
  const d = await graph(`/me/accounts?fields=id,name,access_token,instagram_business_account%7Bid,username%7D&limit=100`, userToken);
  return (d.data ?? []).filter((p: any) => p.id && p.access_token).map((p: any) => ({
    id: String(p.id),
    name: p.name ?? String(p.id),
    token: p.access_token,
    instagram: p.instagram_business_account?.id ? { id: String(p.instagram_business_account.id), username: p.instagram_business_account.username ?? null } : null,
  }));
}

// ---------- Instagram's own login (no Facebook account or Page) ----------

export interface InstagramLogin { token: string; expiresAt: Date }
const DAYS_60 = 60 * 24 * 60 * 60;
/** Meta's examples wrap some answers in data[0]; the servers mostly do not. */
const first = (d: any) => (Array.isArray(d?.data) ? d.data[0] ?? {} : d ?? {});
async function instagramJson(url: string, init?: RequestInit): Promise<any> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  const d: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new MetaError(res.status, d?.error_message ?? d?.error?.message ?? 'Instagram did not accept the sign-in. Please try again.', d?.error?.code);
  return first(d);
}

/** The code from Instagram's sign-in page becomes a token that lasts 60 days. */
export async function instagramExchange(code: string, redirectUri: string): Promise<InstagramLogin> {
  const c = metaConfig;
  const short = await instagramJson('https://api.instagram.com/oauth/access_token', {
    method: 'POST',
    body: new URLSearchParams({ client_id: c.instagramAppId, client_secret: c.instagramAppSecret, grant_type: 'authorization_code', redirect_uri: redirectUri, code: code.replace(/#_$/, '') }),
  });
  if (!short.access_token) throw new MetaError(400, 'Instagram did not accept the sign-in. Please try again.');
  const granted = Array.isArray(short.permissions) ? short.permissions.join(',') : String(short.permissions ?? '');
  if (granted && !granted.includes('manage_messages')) throw new MetaError(400, 'Please allow Orbit to manage messages, so Aria can answer your customers.');
  const long = await instagramJson(`https://graph.instagram.com/access_token?${new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: c.instagramAppSecret, access_token: short.access_token })}`);
  return { token: instagramToken(long.access_token), expiresAt: new Date(Date.now() + (Number(long.expires_in) || DAYS_60) * 1000) };
}

/** Another 60 days. Instagram allows this once a token is a day old and still valid. */
export async function instagramRefresh(token: string): Promise<InstagramLogin> {
  const d = await instagramJson(`https://graph.instagram.com/refresh_access_token?${new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: token.slice(IG.length) })}`);
  if (!d.access_token) throw new MetaError(400, 'Instagram did not renew the connection.');
  return { token: instagramToken(d.access_token), expiresAt: new Date(Date.now() + (Number(d.expires_in) || DAYS_60) * 1000) };
}

/** The account a token belongs to. `user_id` is the id Instagram's webhooks use. */
export async function instagramMe(token: string): Promise<{ id: string; username: string }> {
  const d = first(await graph('/me?fields=user_id,username', token));
  if (!d.user_id) throw new MetaError(400, 'Instagram did not say which account this is. It must be a Business or Creator account.');
  return { id: String(d.user_id), username: String(d.username ?? '') };
}

/** Unified login's code becomes a token for everything the owner shared. */
export async function unifiedExchange(code: string, redirectUri: string): Promise<string> {
  // Meta's guide for this login leaves the return address out; its general guide asks for it. Take whichever it accepts.
  const token = await exchangeCode(code, redirectUri).catch((e) => exchangeCode(code).catch(() => { throw e; }));
  return unifiedToken(token);
}

/** When a token ends. Null: it does not, or Meta did not say. */
export async function tokenExpiry(token: string): Promise<Date | null> {
  if (!metaConfig.appId) return null;
  const raw = viaUnified(token) ? token.slice(UNI.length) : token;
  const d = await graph(`/debug_token?input_token=${encodeURIComponent(raw)}`, `${metaConfig.appId}|${metaConfig.appSecret}`).catch(() => null);
  return Number(d?.data?.expires_at) > 0 ? new Date(Number(d.data.expires_at) * 1000) : null;
}

/** The Instagram accounts shared through Unified login. */
export async function unifiedAccounts(token: string): Promise<{ id: string; username: string }[]> {
  const granted = await graph('/me/permissions', token).then((d) => (d.data ?? []) as { permission: string; status: string }[], () => []);
  if (granted.length && !granted.some((p) => p.permission === 'instagram_manage_messages' && p.status === 'granted')) throw new MetaError(400, 'Please allow Orbit to manage messages, so Aria can answer your customers.');
  const d = await graph('/me/assigned_instagram_accounts?fields=id,username&limit=100', token);
  return (d.data ?? []).filter((x: any) => x.id).map((x: any) => ({ id: String(x.id), username: String(x.username ?? '') }));
}

/** Instagram lets the owner keep other apps out of their messages. Says so now, not when the first reply fails. */
export async function checkInstagramInbox(id: string, token: string) {
  try {
    await graph(`/${encodeURIComponent(id)}/conversations?platform=instagram&fields=id&limit=1`, token);
  } catch (e) {
    if (/disabled access/i.test((e as Error).message)) throw new MetaError(400, 'Instagram is keeping other apps out of your messages. In the Instagram app, open Settings, then Messages and story replies, then Message controls, turn on "Allow access to messages", and connect again.');
    throw e;
  }
}

/** Send this account's messages to Orbit. */
export async function subscribeInstagram(id: string, token: string) {
  await graph(`/${encodeURIComponent(id)}/subscribed_apps?subscribed_fields=messages`, token, { method: 'POST' });
}

export interface InstagramMessage { id: string; at: Date; fromId: string; fromUsername: string; text: string; thread: string }
const time = (v: unknown) => new Date(/^\d+$/.test(String(v)) ? Number(v) * (Number(v) < 1e12 ? 1000 : 1) : String(v));
/** Messages newer than `since`, both ways, oldest first. For apps Meta does not send webhooks to yet (not published). */
export async function instagramRecent(id: string, token: string, since: Date): Promise<InstagramMessage[]> {
  const list = await graph(`/${viaUnified(token) ? encodeURIComponent(id) : 'me'}/conversations?platform=instagram&fields=id,updated_time&limit=25`, token);
  const out: InstagramMessage[] = [];
  for (const c of list.data ?? []) {
    if (c.updated_time && time(c.updated_time) < since) continue;
    const d = await graph(`/${encodeURIComponent(c.id)}?fields=messages`, token);
    for (const m of (d.messages?.data ?? []).slice(0, 20)) {
      if (!m.id || time(m.created_time) < since) continue;
      const full = await graph(`/${encodeURIComponent(m.id)}?fields=id,created_time,from,message`, token);
      if (full.from?.id) out.push({ id: String(m.id), at: time(m.created_time), fromId: String(full.from.id), fromUsername: String(full.from.username ?? ''), text: String(full.message ?? '').trim(), thread: String(c.id) });
    }
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime());
}

/** Instagram's own API takes at most 1,000 bytes a message; Hindi and Kannada letters are 3 bytes each. */
export function splitForInstagram(text: string, max = 1000): string[] {
  const out: string[] = [];
  let cur = '';
  for (const part of text.split(/(?<=\s)/)) {
    if (Buffer.byteLength(cur + part) <= max) { cur += part; continue; }
    if (cur.trim()) out.push(cur.trim());
    cur = '';
    for (const ch of part) {
      if (Buffer.byteLength(cur + ch) > max) { out.push(cur); cur = ''; }
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

export async function sendInstagram(id: string, token: string, recipientId: string, body: string, humanAgent: boolean): Promise<SendResult> {
  let sent = '';
  for (const text of splitForInstagram(body)) {
    try {
      const d = await graph(`/${encodeURIComponent(id)}/messages`, token, { body: { recipient: { id: recipientId }, message: { text }, ...(humanAgent ? { messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' } : {}) } });
      sent ||= d.message_id ?? '';
    } catch (e) {
      // Once a first part is out, trying the whole message again would send it twice.
      if (!sent) throw e;
      break;
    }
  }
  return { id: sent };
}

// ---------- sending ----------

export interface SendResult {
  id: string;
}

export async function sendWhatsAppText(phoneNumberId: string, token: string, to: string, body: string): Promise<SendResult> {
  const d = await graph(`/${encodeURIComponent(phoneNumberId)}/messages`, token, {
    body: { messaging_product: 'whatsapp', recipient_type: 'individual', to: to.replace(/\D/g, ''), type: 'text', text: { body, preview_url: true } },
  });
  return { id: d.messages?.[0]?.id ?? '' };
}

/** Outside the 24-hour window WhatsApp only allows approved templates; the message goes in as the {{1}} body variable. */
export async function sendWhatsAppTemplate(phoneNumberId: string, token: string, to: string, template: { name: string; language: string }, body: string): Promise<SendResult> {
  const d = await graph(`/${encodeURIComponent(phoneNumberId)}/messages`, token, {
    body: {
      messaging_product: 'whatsapp',
      to: to.replace(/\D/g, ''),
      type: 'template',
      template: { name: template.name, language: { code: template.language }, components: [{ type: 'body', parameters: [{ type: 'text', text: body.slice(0, 1024) }] }] },
    },
  });
  return { id: d.messages?.[0]?.id ?? '' };
}

/** Messenger and Instagram. Inside 24 hours: a normal reply. Up to 7 days: only a person may reply (HUMAN_AGENT tag). */
export async function sendPageMessage(pageId: string, token: string, recipientId: string, body: string, humanAgent: boolean): Promise<SendResult> {
  const d = await graph(`/${encodeURIComponent(pageId)}/messages`, token, {
    body: {
      recipient: { id: recipientId },
      message: { text: body.slice(0, 2000) },
      ...(humanAgent ? { messaging_type: 'MESSAGE_TAG', tag: 'HUMAN_AGENT' } : { messaging_type: 'RESPONSE' }),
    },
  });
  return { id: d.message_id ?? '' };
}

/** Display name of a Messenger / Instagram sender (best effort). */
export async function senderName(channel: MetaChannel, userId: string, token: string): Promise<string | null> {
  try {
    const d = await graph(`/${encodeURIComponent(userId)}?fields=${channel === 'instagram' ? 'name,username' : 'first_name,last_name,name'}`, token);
    return d.name ?? ([d.first_name, d.last_name].filter(Boolean).join(' ') || d.username || null);
  } catch {
    return null;
  }
}

/** Download a voice note (WhatsApp: look up the media URL first; it needs the same token). Max 16 MB. */
export async function downloadMedia(audio: { mediaId?: string; url?: string; mime?: string | null }, token: string): Promise<{ data: Buffer; mime: string }> {
  let url = audio.url ?? '';
  let mime = audio.mime ?? '';
  if (audio.mediaId) {
    const d = await graph(`/${encodeURIComponent(audio.mediaId)}`, token);
    url = d.url;
    mime = mime || d.mime_type || '';
  }
  if (!url) throw new MetaError(404, 'No media URL');
  const res = await fetch(url, { headers: audio.mediaId ? { authorization: `Bearer ${token}` } : {}, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new MetaError(res.status, `Media download failed (${res.status})`);
  const data = Buffer.from(await res.arrayBuffer());
  if (data.length > 16 * 1024 * 1024) throw new MetaError(413, 'Voice note too large');
  return { data, mime: (mime || res.headers.get('content-type') || 'audio/ogg').split(';')[0].trim() };
}

// ---------- receiving ----------

export interface Inbound {
  channel: MetaChannel;
  /** WhatsApp phone_number_id, or the page / Instagram account id that received it. */
  accountId: string;
  /** WhatsApp: the customer's number (digits). Messenger/Instagram: their scoped id. */
  from: string;
  name: string | null;
  messageId: string;
  text: string;
  at: Date;
  /** A voice note: WhatsApp gives a media id, Messenger/Instagram a URL. */
  audio?: { mediaId?: string; url?: string; mime?: string | null };
  /** A WhatsApp photo (an owner can send photos for posts). */
  image?: { mediaId: string; mime: string | null };
  /** Orbit fetched it (Instagram, before Meta sends messages by itself). */
  polled?: boolean;
  /** The owner already replied outside Orbit. */
  answered?: boolean;
}

export interface StatusUpdate {
  channel: MetaChannel;
  accountId: string;
  messageId: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  error: string | null;
}

const MEDIA_LABEL: Record<string, string> = {
  image: '[Photo]', video: '[Video]', audio: '[Voice note]', document: '[Document]', sticker: '[Sticker]', location: '[Location]', contacts: '[Contact card]',
};

function whatsappText(m: any): string {
  if (m.type === 'text') return m.text?.body ?? '';
  if (m.type === 'button') return m.button?.text ?? '';
  if (m.type === 'interactive') return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '';
  const caption = m[m.type]?.caption;
  const label = MEDIA_LABEL[m.type] ?? `[${m.type}]`;
  return caption ? `${label} ${caption}` : label;
}

/** Everything useful in one webhook delivery. Unknown shapes are ignored, never thrown on. */
export function parseWebhook(body: any): { messages: Inbound[]; statuses: StatusUpdate[] } {
  const messages: Inbound[] = [];
  const statuses: StatusUpdate[] = [];
  const entries: any[] = Array.isArray(body?.entry) ? body.entry : [];
  if (body?.object === 'whatsapp_business_account') {
    for (const e of entries) {
      for (const ch of e.changes ?? []) {
        const v = ch.value ?? {};
        const accountId = String(v.metadata?.phone_number_id ?? '');
        if (!accountId) continue;
        const names = new Map<string, string>((v.contacts ?? []).map((c: any) => [String(c.wa_id), c.profile?.name ?? null]));
        for (const m of v.messages ?? []) {
          const text = whatsappText(m).trim();
          if (!m.id || !m.from || !text) continue;
          const audio = m.type === 'audio' && m.audio?.id ? { mediaId: String(m.audio.id), mime: m.audio.mime_type ?? null } : undefined;
          const image = m.type === 'image' && m.image?.id ? { mediaId: String(m.image.id), mime: m.image.mime_type ?? null } : undefined;
          messages.push({ channel: 'whatsapp', accountId, from: String(m.from), name: names.get(String(m.from)) ?? null, messageId: String(m.id), text, at: new Date(Number(m.timestamp) * 1000 || Date.now()), ...(audio ? { audio } : {}), ...(image ? { image } : {}) });
        }
        for (const s of v.statuses ?? []) {
          if (!['sent', 'delivered', 'read', 'failed'].includes(s.status)) continue;
          statuses.push({ channel: 'whatsapp', accountId, messageId: String(s.id), status: s.status, error: s.errors?.[0]?.title ?? s.errors?.[0]?.message ?? null });
        }
      }
    }
  } else if (body?.object === 'page' || body?.object === 'instagram') {
    const channel: MetaChannel = body.object === 'page' ? 'messenger' : 'instagram';
    for (const e of entries) {
      const accountId = String(e.id ?? '');
      for (const ev of e.messaging ?? []) {
        const m = ev.message;
        if (!m || m.is_echo || !ev.sender?.id || !m.mid) continue;
        const text = (m.text ?? (m.attachments?.length ? MEDIA_LABEL[m.attachments[0].type] ?? '[Attachment]' : '')).trim();
        if (!text) continue;
        const a = m.attachments?.[0];
        const audio = a?.type === 'audio' && a.payload?.url ? { url: String(a.payload.url), mime: null } : undefined;
        messages.push({ channel, accountId, from: String(ev.sender.id), name: null, messageId: String(m.mid), text, at: new Date(Number(ev.timestamp) || Date.now()), ...(audio ? { audio } : {}) });
      }
    }
  }
  return { messages, statuses };
}
