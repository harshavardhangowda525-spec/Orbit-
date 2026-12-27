import { Body, Controller, Get, Headers, HttpCode, Injectable, Module, OnModuleInit, Param, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { planAllowsPower, type PlanFeatures } from '@orbit/shared';
import { DbService, type Tx } from '../db/db.service';
import { JobsService } from '../jobs/jobs.service';
import { BookingsService } from '../bookings/bookings.service';
import { AriaService } from '../ai/aria.service';
import { ConversationsService } from '../inbox/conversations.service';
import { AuditService } from '../audit/audit.service';
import { CurrentTenant, Public, Roles, TenantGuard } from '../auth/guards';
import type { Tenant } from '../auth/types';
import { AppError, badRequest, notFound } from '../common/errors';
import { ZodPipe } from '../common/zod.pipe';
import { postFeed } from '../common/feed';
import { liveToBusiness } from '../realtime/live';
import { logger } from '../logger';
import { FilesService } from '../files/files.service';
import { TranscribeService } from '../voice/transcribe.service';
import { open, seal } from '../powers/crypto';
import { ChannelsService, type OutboundRow } from './channels.service';
import * as meta from './meta';
import type { Inbound, MetaChannel, StatusUpdate } from './meta';

const DAY = 24 * 60 * 60 * 1000;
const PREFIX: Record<MetaChannel, string> = { whatsapp: 'wa', messenger: 'fbm', instagram: 'ig' };
const STOP = /^\s*(stop|unsubscribe|stop messages)\s*$/i;
const START = /^\s*(start|unstop|subscribe)\s*$/i;

interface Creds {
  token: string;
  /** WhatsApp account (one-click) and the registration PIN Orbit set. */
  wabaId?: string;
  pin?: string;
  /** WhatsApp phone_number_id, Facebook page id, or Instagram account id: where webhooks come from. */
  accountId: string;
  /** Page that sends Messenger / Instagram replies. */
  pageId?: string;
}

const Connect = {
  whatsapp: z.object({
    phoneNumberId: z.string().trim().regex(/^\d{5,30}$/, 'The phone number ID is a long number from WhatsApp → API Setup.'),
    wabaId: z.string().trim().regex(/^\d{5,30}$/, 'The WhatsApp Business Account ID is a long number from WhatsApp → API Setup.').optional().or(z.literal('')),
    accessToken: z.string().trim().min(20).max(1000),
    templateName: z.string().trim().max(512).optional().or(z.literal('')),
    templateLanguage: z.string().trim().max(10).optional().or(z.literal('')),
  }),
  messenger: z.object({ pageId: z.string().trim().regex(/^\d{5,30}$/), accessToken: z.string().trim().min(20).max(1000) }),
  // Only a token: it came from Instagram's own login. With a Page: Facebook's way.
  instagram: z.object({ instagramId: z.string().trim().regex(/^\d{5,30}$/).optional().or(z.literal('')), pageId: z.string().trim().regex(/^\d{5,30}$/).optional().or(z.literal('')), accessToken: z.string().trim().min(20).max(1000) }),
};

/**
 * WhatsApp, Messenger and Instagram for customers. Incoming messages land in the
 * unified inbox (same customer across channels where a phone number links them)
 * and Aria answers; outgoing messages follow Meta's rules: free replies within 24
 * hours of the customer's last message, an approved template (WhatsApp) or a
 * person's reply (Messenger/Instagram, up to 7 days) after that.
 */
/** Where Meta's sign-in page sent the owner back to: Orbit's own /connect/meta page. */
const RedirectUri = z.string().max(300).url().refine((u) => {
  const x = new URL(u);
  return x.pathname === '/connect/meta' && !x.search && (x.protocol === 'https:' || x.hostname === 'localhost');
});

@Injectable()
export class MetaChannelsService implements OnModuleInit {
  constructor(
    private readonly db: DbService,
    private readonly jobs: JobsService,
    private readonly channels: ChannelsService,
    private readonly bookings: BookingsService,
    private readonly aria: AriaService,
    private readonly conversations: ConversationsService,
    private readonly audit: AuditService,
    private readonly files: FilesService,
    private readonly stt: TranscribeService,
  ) {}

  /** Set by Muse: saves a photo the owner sent for their posts. Returns the reply (empty: already saved), or null when it is not for Muse. */
  onOwnerPhoto?: (tx: Tx, p: { userId: string; sourceId: string; mime: string; data: Buffer }) => Promise<string | null>;

  onModuleInit() {
    for (const ch of meta.META_CHANNELS) this.channels.registerSender(ch, (tx, m) => this.send(tx, m));
    // Orbit starting a WhatsApp conversation (reminders, follow-ups, the owner asking Orbit to message someone).
    this.channels.register('whatsapp', {
      canReach: async (tx, m) => !!m.customer.phone && m.customer.consent?.whatsapp !== false && !!(await this.connection(tx, 'whatsapp')),
      send: (tx, m) => this.startWhatsApp(tx, m.customer.id, m.customer.phone!, m.agent, m.body),
    });
    this.jobs.register('channels.reply', (d) => this.aria.reply(d.businessId, d.conversationId));
    this.jobs.register('channels.webhooks', () => this.webhooks());
    this.jobs.register('channels.instagram', () => this.instagramSweep());
  }

  /** Keeps Meta sending messages to this server, also after a move to a new address. */
  async webhooks() {
    const url = process.env.API_PUBLIC_URL ?? '';
    if (!url.startsWith('https://') || !meta.metaConfig.appId || !meta.metaConfig.ready) return [];
    const r = await meta.registerWebhooks(url);
    for (const x of r) if (x.error || x.changed) {
      if (x.error) logger.error(`Meta webhook ${x.object}: ${x.error}`, undefined, 'Channels');
      else logger.log(`Meta webhook ${x.object}: now comes to this server`, 'Channels');
    }
    return r;
  }

  private connection(tx: Tx, type: MetaChannel) {
    return tx.one(`SELECT * FROM power_connections WHERE power_type = $1 AND status = 'connected' ORDER BY created_at DESC LIMIT 1`, [type]);
  }

  // ---------- connecting ----------

  async connect(t: Tenant, type: MetaChannel, raw: unknown) {
    await this.ready(t, type);
    const parsed = Connect[type].safeParse(raw);
    if (!parsed.success) throw badRequest('invalid_input', parsed.error.issues[0]?.message ?? 'Please check the details.');
    const b: any = parsed.data;
    if (type === 'instagram' && !b.pageId && !meta.looksInstagram(b.accessToken)) {
      const token = meta.unifiedToken(b.accessToken);
      const accounts = await this.sharedAccounts(token);
      const one = b.instagramId ? accounts.find((x) => x.id === b.instagramId) : accounts.length === 1 ? accounts[0] : null;
      if (!one) throw badRequest('invalid_input', `This token is for ${accounts.map((x) => `@${x.username} (${x.id})`).join(', ')}. Please enter the Instagram account ID you want.`);
      return this.connectUnified(t, one, token);
    }
    if (type === 'instagram' && !b.pageId) return this.connectInstagram(t, { token: meta.instagramToken(b.accessToken), expiresAt: new Date(Date.now() + 60 * DAY) });
    if (type === 'instagram' && !b.instagramId) throw badRequest('invalid_input', 'Please also enter the Instagram account ID, or leave the Page ID empty.');
    const creds: Creds =
      type === 'whatsapp' ? { token: b.accessToken, accountId: b.phoneNumberId }
        : type === 'messenger' ? { token: b.accessToken, accountId: b.pageId, pageId: b.pageId }
          : { token: b.accessToken, accountId: b.instagramId, pageId: b.pageId };
    let label: string;
    try {
      label = await meta.checkAccount(type, creds.accountId, creds.token);
      if (type === 'whatsapp') {
        // Without this Meta never sends the customers' messages to Orbit.
        creds.wabaId = b.wabaId || (await meta.findWaba(creds.accountId, creds.token)) || undefined;
        if (creds.wabaId) await meta.subscribeWaba(creds.wabaId, creds.token);
      }
      if (creds.pageId) await meta.subscribeApp(type, creds.pageId, creds.token);
    } catch (e) {
      throw badRequest('meta_check_failed', `Meta did not accept these details: ${(e as Error).message}`);
    }
    if (type === 'whatsapp' && !creds.wabaId) throw badRequest('waba_needed', 'Please also paste the WhatsApp Business Account ID. It is just below the Phone number ID on the same Meta page.');
    const settings = type === 'whatsapp' && b.templateName ? { templateName: b.templateName, templateLanguage: b.templateLanguage || 'en' } : {};
    return this.save(t, type, creds, label, settings);
  }

  private async ready(t: Tenant, type: MetaChannel) {
    if (!meta.metaConfig.ready) throw badRequest('power_not_configured', "Orbit's Meta app is not set up on this server yet (META_APP_SECRET and META_VERIFY_TOKEN on orbit-api).");
    const plan = await this.db.one<{ features: PlanFeatures }>(`SELECT p.features FROM businesses b JOIN plans p ON p.id = b.plan_id WHERE b.id = $1`, [t.businessId]);
    if (!planAllowsPower(plan!.features, type)) throw badRequest('upgrade_needed', 'This Power is not on your plan. Upgrade to use it.');
  }

  /** Stores the (encrypted) connection and the webhook route; replaces an earlier one of the same kind. */
  private async save(t: Tenant, type: MetaChannel, creds: Creds, label: string, settings: Record<string, unknown>, expiresAt: Date | null = null) {
    const taken = await this.db.one<{ business_id: string }>(`SELECT business_id FROM channel_routes WHERE channel = $1 AND external_id = $2`, [type, creds.accountId]);
    if (taken && taken.business_id !== t.businessId) throw new AppError(409, 'already_connected', 'This account is already connected to another business on Orbit.');
    const id = await this.db.withTenant(t.businessId, async (tx) => {
      const old = await tx.q<{ id: string }>(`UPDATE power_connections SET status = 'disconnected', encrypted_tokens = NULL WHERE power_type = $1 AND status <> 'disconnected' RETURNING id`, [type]);
      if (old.length) await tx.q(`DELETE FROM channel_routes WHERE power_connection_id = ANY($1::uuid[])`, [old.map((o) => o.id)]);
      const c = await tx.one(
        `INSERT INTO power_connections (power_type, account_label, external_account, encrypted_tokens, settings, status, connected_by, last_sync_at, token_expires_at)
         VALUES ($1, $2, $3, $4, $5, 'connected', $6, now(), $7) RETURNING id`,
        [type, label, creds.accountId, seal(creds), JSON.stringify(settings), t.userId, expiresAt],
      );
      await tx.q(
        `INSERT INTO channel_routes (channel, external_id, business_id, power_connection_id) VALUES ($1, $2, app_current_business(), $3)
         ON CONFLICT (channel, external_id) DO UPDATE SET power_connection_id = EXCLUDED.power_connection_id`,
        [type, creds.accountId, c.id],
      );
      await postFeed(tx, 'orbit', 'power_connected', { key: 'feed.orbit.power_connected', params: { power: `@power.${type}` } }, { entityType: 'power', entityId: c.id });
      liveToBusiness(tx, { type: 'notification.new' });
      return c.id as string;
    }, t.userId);
    await this.audit.write({ businessId: t.businessId, actorId: t.userId, action: 'power.connect', entity: 'power', entityId: id, after: { type, account: label } });
    return { ok: true, id, account: label, webhookUrl: '/webhooks/meta' };
  }

  // ---------- one-click connect ----------

  /** What the Powers screen needs to open Meta's popups (all public values). */
  setup() {
    const c = meta.metaConfig;
    return { oneClick: c.oneClick, appId: c.appId || null, version: c.version, whatsappConfigId: c.whatsappConfigId || null, loginConfigId: c.loginConfigId || null, instagramAppId: c.instagramAppId || null, instagramConfigId: c.instagramConfigId || null };
  }

  /** Instagram's own sign-in page finished: no Facebook account or Page involved. */
  async connectInstagramLogin(t: Tenant, raw: unknown) {
    await this.ready(t, 'instagram');
    if (!meta.metaConfig.oneClick.instagram) throw badRequest('power_not_configured', 'Instagram sign-in is not set up on this server yet (INSTAGRAM_APP_ID and INSTAGRAM_APP_SECRET).');
    const b = z.object({ code: z.string().min(10).max(2000), redirectUri: RedirectUri }).safeParse(raw);
    if (!b.success) throw badRequest('invalid_input', 'Instagram sign-in did not finish. Please try again.');
    let login: meta.InstagramLogin;
    try {
      login = await meta.instagramExchange(b.data.code, b.data.redirectUri);
    } catch (e) {
      throw badRequest('meta_check_failed', `Instagram did not finish connecting: ${(e as Error).message}`);
    }
    return this.connectInstagram(t, login);
  }

  /** Meta's Unified login finished. One account shared: connected. Several: the owner picks. */
  async connectUnifiedLogin(t: Tenant, raw: unknown) {
    await this.ready(t, 'instagram');
    if (!meta.metaConfig.unified) throw badRequest('power_not_configured', 'Instagram sign-in is not set up on this server yet (META_IG_CONFIG_ID).');
    const b = z.object({ code: z.string().min(10).max(2000), redirectUri: RedirectUri }).safeParse(raw);
    if (!b.success) throw badRequest('invalid_input', 'Instagram sign-in did not finish. Please try again.');
    let token: string;
    try {
      token = await meta.unifiedExchange(b.data.code, b.data.redirectUri);
    } catch (e) {
      throw badRequest('meta_check_failed', `Instagram did not finish connecting: ${(e as Error).message}`);
    }
    const accounts = await this.sharedAccounts(token);
    if (accounts.length === 1) return this.connectUnified(t, accounts[0], token);
    const pages = accounts.map((x) => ({ id: x.id, name: x.username ? `@${x.username}` : x.id, token, instagram: { id: x.id, username: null } }));
    const selection = seal({ b: t.businessId, u: t.userId, exp: Date.now() + 15 * 60_000, pages }).toString('base64url');
    return { selection, only: 'instagram', pages: pages.map(({ token: _, ...p }) => p) };
  }

  private async sharedAccounts(token: string) {
    let accounts: { id: string; username: string }[];
    try {
      accounts = await meta.unifiedAccounts(token);
    } catch (e) {
      throw badRequest('meta_check_failed', `Instagram did not finish connecting: ${(e as Error).message}`);
    }
    if (!accounts.length) throw badRequest('no_instagram', 'No Instagram account was shared. Please try again and choose your Business or Creator account.');
    return accounts;
  }

  private async connectUnified(t: Tenant, account: { id: string; username: string }, token: string) {
    try {
      await meta.checkInstagramInbox(account.id, token);
    } catch (e) {
      throw badRequest('meta_check_failed', `Instagram did not finish connecting: ${(e as Error).message}`);
    }
    const subscribed = await this.subscribeInstagram(account.id, token);
    return this.save(t, 'instagram', { token, accountId: account.id }, account.username ? `@${account.username}` : account.id, { via: 'unified', username: account.username, subscribed }, await meta.tokenExpiry(token));
  }

  private async connectInstagram(t: Tenant, login: meta.InstagramLogin) {
    let me: { id: string; username: string };
    try {
      me = await meta.instagramMe(login.token);
    } catch (e) {
      throw badRequest('meta_check_failed', `Instagram did not finish connecting: ${(e as Error).message}`);
    }
    // Refused before the app is published: Orbit fetches messages itself meanwhile, and asks again.
    const subscribed = await this.subscribeInstagram(me.id, login.token);
    return this.save(t, 'instagram', { token: login.token, accountId: me.id }, me.username ? `@${me.username}` : me.id, { via: 'instagram', username: me.username, subscribed }, login.expiresAt);
  }

  private subscribeInstagram(id: string, token: string) {
    return meta.subscribeInstagram(id, token).then(() => true, (e) => { logger.warn(`Instagram messages not subscribed: ${e.message}`, 'Channels'); return false; });
  }

  /** Accounts connected without a Page: renew Instagram's own tokens before they run out, notice Unified ones that ended, and fetch messages until Meta starts sending them. */
  async instagramSweep() {
    const rows = await this.db.adminTx((tx) => tx.q<{ business_id: string }>(
      `SELECT business_id FROM power_connections WHERE power_type = 'instagram' AND status = 'connected' AND settings->>'via' IN ('instagram', 'unified')
         AND (NOT (settings ? 'pushed') OR token_expires_at < now() + CASE settings->>'via' WHEN 'instagram' THEN interval '30 days' ELSE interval '0' END)`));
    for (const r of rows) await this.instagramCheck(r.business_id).catch((e) => logger.error(`Instagram check: ${e.message}`, undefined, 'Channels'));
  }

  private async instagramCheck(businessId: string) {
    const conn = await this.db.withTenant(businessId, (tx) => this.connection(tx, 'instagram'));
    const creds = conn && open<Creds>(conn.encrypted_tokens);
    if (!conn || !creds || !(meta.viaInstagram(creds.token) || meta.viaUnified(creds.token))) return;
    try {
      const age = Date.now() - new Date(conn.created_at).getTime();
      const ends = conn.token_expires_at ? new Date(conn.token_expires_at).getTime() : Infinity;
      if (meta.viaUnified(creds.token) && ends < Date.now()) throw new meta.MetaError(401, 'The Instagram sign-in ended.', 190);
      if (meta.viaInstagram(creds.token) && ends < Date.now() + 30 * DAY && age > DAY) {
        const fresh = await meta.instagramRefresh(creds.token);
        creds.token = fresh.token;
        await this.db.withTenant(businessId, (tx) => tx.q(`UPDATE power_connections SET encrypted_tokens = $2, token_expires_at = $3 WHERE id = $1 AND status = 'connected'`, [conn.id, seal(creds), fresh.expiresAt]));
      }
      if (conn.settings?.pushed) return;
      // Nothing from before the owner connected: those customers were not writing to Aria.
      const from = new Date(conn.created_at).getTime();
      const seen = conn.settings?.seen ? new Date(conn.settings.seen).getTime() - 2 * 60_000 : 0;
      const recent = await meta.instagramRecent(creds.accountId, creds.token, new Date(Math.max(from, seen)));
      const mine = (m: meta.InstagramMessage) => m.fromId === creds.accountId || (!!conn.settings?.username && m.fromUsername === conn.settings.username);
      const ours = recent.filter(mine);
      const known = ours.length ? await this.db.withTenant(businessId, (tx) => tx.q<{ id: string }>(`SELECT channel_message_id AS id FROM messages WHERE channel_message_id = ANY($1)`, [ours.map((m) => `ig:${m.id}`)])) : [];
      const byOrbit = new Set(known.map((k) => k.id));
      const messages: Inbound[] = recent.filter((m) => !mine(m)).map((m) => ({
        channel: 'instagram', accountId: creds.accountId, from: m.fromId, name: null, messageId: m.id, text: m.text || '[Attachment]', at: m.at, polled: true,
        // The owner already answered from the Instagram app: keep the message, Aria stays quiet.
        answered: ours.some((o) => o.thread === m.thread && o.at > m.at && !byOrbit.has(`ig:${o.id}`)),
      }));
      await this.take(messages);
      const last = recent.at(-1)?.at;
      const subscribed = conn.settings?.subscribed || (await this.subscribeInstagram(creds.accountId, creds.token));
      await this.db.withTenant(businessId, (tx) => tx.q(`UPDATE power_connections SET error = NULL, last_sync_at = now(), settings = settings || $2 WHERE id = $1`, [conn.id, JSON.stringify({ ...(last ? { seen: last.toISOString() } : {}), subscribed })]));
    } catch (e) {
      const ended = e instanceof meta.MetaError && e.code === 190;
      logger.warn(`Instagram check failed: ${(e as Error).message}`, 'Channels');
      await this.db.withTenant(businessId, async (tx) => {
        await tx.q(`UPDATE power_connections SET status = $2, error = $3 WHERE id = $1 AND status = 'connected'`, [conn.id, ended ? 'error' : 'connected', ended ? 'token_expired' : 'sync_failed']);
        if (!ended) return;
        await tx.q(`INSERT INTO notifications (user_id, type, title, link) VALUES (NULL, 'power_disconnected', $1, '/bridge?view=powers')`, [JSON.stringify({ key: 'notify.power_broken', params: { power: '@power.instagram' } })]);
        liveToBusiness(tx, { type: 'notification.new' });
      });
    }
  }

  /**
   * WhatsApp Embedded Signup finished in the owner's browser: exchange the code for a
   * business token, receive this account's webhooks, register the number, connect.
   */
  async connectWhatsAppSignup(t: Tenant, raw: unknown) {
    await this.ready(t, 'whatsapp');
    if (!meta.metaConfig.oneClick.whatsapp) throw badRequest('power_not_configured', 'One-click WhatsApp is not set up on this server yet (META_APP_ID and META_WA_CONFIG_ID).');
    const b = z.object({
      code: z.string().min(10).max(2000), redirectUri: RedirectUri.optional(),
      phoneNumberId: z.string().regex(/^\d{5,30}$/).optional(), wabaId: z.string().regex(/^\d{5,30}$/).optional(),
    }).safeParse(raw);
    if (!b.success) throw badRequest('invalid_input', 'WhatsApp setup did not finish. Please try again.');
    const { code, redirectUri } = b.data;
    let { phoneNumberId, wabaId } = b.data;
    let token: string;
    let label: string;
    const pin = String(randomInt(0, 1_000_000)).padStart(6, '0');
    try {
      token = await meta.exchangeCode(code, redirectUri);
      if (!phoneNumberId || !wabaId) ({ phoneNumberId, wabaId } = await meta.findWhatsAppNumber(token));
      await meta.subscribeWaba(wabaId, token);
      // A number already on Cloud API (or on the WhatsApp Business app) is already registered: not an error.
      await meta.registerNumber(phoneNumberId, token, pin).catch((e) => logger.warn(`register ${phoneNumberId}: ${(e as Error).message}`, 'Channels'));
      label = await meta.checkAccount('whatsapp', phoneNumberId, token);
    } catch (e) {
      throw badRequest('meta_check_failed', `Meta did not finish connecting WhatsApp: ${(e as Error).message}`);
    }
    return this.save(t, 'whatsapp', { token, accountId: phoneNumberId, wabaId, pin }, label, {});
  }

  /**
   * Facebook Login for Business finished: list the Pages (and linked Instagram accounts)
   * the owner granted. Page tokens go back sealed, so the browser can pick but never read them.
   */
  async pagesFromLogin(t: Tenant, raw: unknown) {
    if (!meta.metaConfig.oneClick.pages) throw badRequest('power_not_configured', 'One-click Facebook and Instagram is not set up on this server yet (META_APP_ID and META_LOGIN_CONFIG_ID).');
    const b = z.object({ code: z.string().min(10).max(2000), redirectUri: RedirectUri.optional() }).safeParse(raw);
    if (!b.success) throw badRequest('invalid_input', 'Facebook sign-in did not finish. Please try again.');
    let pages: meta.PageChoice[];
    try {
      pages = await meta.listPages(await meta.exchangeCode(b.data.code, b.data.redirectUri));
    } catch (e) {
      throw badRequest('meta_check_failed', `Facebook did not share your Pages: ${(e as Error).message}`);
    }
    if (!pages.length) throw badRequest('no_pages', 'No Facebook Page was shared. Please try again and tick your Page (and Instagram account).');
    const selection = seal({ b: t.businessId, u: t.userId, exp: Date.now() + 15 * 60_000, pages }).toString('base64url');
    return { selection, pages: pages.map((p) => ({ id: p.id, name: p.name, instagram: p.instagram })) };
  }

  /** Connect Messenger and/or Instagram for the Page the owner picked. */
  async connectPage(t: Tenant, raw: unknown) {
    const b = z.object({ selection: z.string().min(20).max(200_000), pageId: z.string().regex(/^\d{5,30}$/), messenger: z.boolean(), instagram: z.boolean() }).safeParse(raw);
    if (!b.success || (!b.data.messenger && !b.data.instagram)) throw badRequest('invalid_input', 'Please choose Messenger, Instagram or both.');
    let sel: { b: string; u: string; exp: number; pages: meta.PageChoice[] } | null = null;
    try {
      sel = open(Buffer.from(b.data.selection, 'base64url'));
    } catch {
      sel = null;
    }
    if (!sel || sel.b !== t.businessId || sel.u !== t.userId || sel.exp < Date.now()) throw badRequest('expired', 'That took too long. Please tap Connect again.');
    const page = sel.pages.find((p) => p.id === b.data.pageId);
    if (!page) throw notFound();
    const done: Record<string, string> = {};
    if (b.data.messenger && !meta.viaUnified(page.token)) {
      await this.ready(t, 'messenger');
      await meta.subscribeApp('messenger', page.id, page.token);
      done.messenger = (await this.save(t, 'messenger', { token: page.token, accountId: page.id, pageId: page.id }, page.name, {})).account;
    }
    if (b.data.instagram) {
      if (!page.instagram) throw badRequest('no_instagram', 'This Page has no Instagram professional account linked. Link one in Instagram settings, then try again.');
      await this.ready(t, 'instagram');
      if (meta.viaUnified(page.token)) return { ok: true, connected: { instagram: (await this.connectUnified(t, { id: page.id, username: page.name.replace(/^@/, '') }, page.token)).account } };
      await meta.subscribeApp('instagram', page.id, page.token);
      const label = page.instagram.username ? `@${page.instagram.username}` : page.name;
      done.instagram = (await this.save(t, 'instagram', { token: page.token, accountId: page.instagram.id, pageId: page.id }, label, {})).account;
    }
    return { ok: true, connected: done };
  }

  /** The approved template used outside WhatsApp's 24-hour window (set after a one-click connect). */
  async whatsappSettings(t: Tenant, raw: unknown) {
    const b = z.object({ templateName: z.string().trim().max(512), templateLanguage: z.string().trim().max(10).default('en') }).safeParse(raw);
    if (!b.success) throw badRequest('invalid_input', 'Please check the template name.');
    const settings = b.data.templateName ? { templateName: b.data.templateName, templateLanguage: b.data.templateLanguage || 'en' } : {};
    const r = await this.db.withTenant(t.businessId, (tx) =>
      tx.one(`UPDATE power_connections SET settings = $1 WHERE power_type = 'whatsapp' AND status = 'connected' RETURNING id`, [JSON.stringify(settings)]),
    t.userId);
    if (!r) throw notFound();
    return { ok: true, settings };
  }

  // ---------- receiving ----------

  async handleWebhook(body: unknown) {
    const { messages, statuses } = meta.parseWebhook(body);
    for (const s of statuses) await this.status(s);
    await this.take(messages);
    return { messages: messages.length, statuses: statuses.length };
  }

  private async take(messages: Inbound[]) {
    const toAnswer = new Map<string, string>();
    for (const m of messages) {
      const r = await this.inbound(m);
      if (r?.answer) toAnswer.set(r.conversationId, r.businessId);
    }
    // Answer after the webhook returns (Meta expects a quick 200).
    for (const [conversationId, businessId] of toAnswer) {
      await this.jobs.enqueue('channels.reply', { businessId, conversationId }, { jobId: `reply:${conversationId}:${Date.now()}` });
    }
  }

  private route(channel: MetaChannel, accountId: string) {
    // Platform table, exact lookup only: which business owns this number / page.
    return this.db.one<{ business_id: string; power_connection_id: string }>(`SELECT business_id, power_connection_id FROM channel_routes WHERE channel = $1 AND external_id = $2`, [channel, accountId]);
  }

  private async inbound(m: Inbound): Promise<{ businessId: string; conversationId: string; answer: boolean } | null> {
    const route = await this.route(m.channel, m.accountId);
    if (!route) {
      logger.warn(`${m.channel} message for an account no business has connected (${m.accountId})`, 'Channels');
      return null;
    }
    return this.db.withTenant(route.business_id, async (tx) => {
      const conn = await tx.one(`SELECT * FROM power_connections WHERE id = $1 AND status = 'connected'`, [route.power_connection_id]);
      if (!conn) return null;
      const channelMessageId = `${PREFIX[m.channel]}:${m.messageId}`;
      if (await tx.one(`SELECT 1 FROM messages WHERE channel_message_id = $1`, [channelMessageId])) return null; // Meta retries; never twice.

      // The owner sending their own business a photo: it is for posts, not a customer's message.
      if (m.image && this.onOwnerPhoto) {
        const owner = await tx.one<{ id: string }>(
          `SELECT u.id FROM memberships mb JOIN users u ON u.id = mb.user_id WHERE mb.business_id = app_current_business() AND mb.status = 'active' AND mb.role IN ('owner', 'manager') AND u.phone = $1`,
          [`+${m.from.replace(/\D/g, '')}`],
        );
        const creds = owner ? open<Creds>(conn.encrypted_tokens) : null;
        if (owner && creds) {
          const media = await meta.downloadMedia(m.image, creds.token);
          const reply = await this.onOwnerPhoto(tx, { userId: owner.id, sourceId: channelMessageId, mime: media.mime, data: media.data });
          if (reply !== null) {
            if (reply) tx.afterCommit(() => meta.sendWhatsAppText(creds.accountId, creds.token, m.from, reply).catch((e) => logger.warn(`photo reply not sent: ${e.message}`, 'Channels')));
            return null;
          }
        }
      }

      // A voice note: kept as audio, understood as text (the transcript is what Aria reads).
      let voice: Record<string, unknown> | null = null;
      if (m.audio) {
        voice = { fileId: null, language: null, confidence: null, heard: false };
        try {
          const creds = open<Creds>(conn.encrypted_tokens);
          if (!creds) throw new Error('no token');
          const media = await meta.downloadMedia(m.audio, creds.token);
          voice.fileId = await this.files.save(tx, { purpose: 'voice', mime: media.mime, data: media.data });
          const t = await this.stt.transcribe(media.data, media.mime);
          if (t?.text) {
            m = { ...m, text: t.text };
            voice = { ...voice, language: t.language, confidence: t.confidence, heard: true, provider: t.provider };
          }
        } catch (e) {
          logger.warn(`voice note not understood: ${(e as Error).message}`, 'Channels');
        }
      }
      const customer = await this.customerFor(tx, m, conn);
      const optingOut = STOP.test(m.text);
      const optingIn = START.test(m.text);
      if (optingOut) await tx.q(`UPDATE customers SET opted_out_at = opted_out_at || jsonb_build_object($2::text, now()) WHERE id = $1`, [customer.id, m.channel]);
      if (optingIn) await tx.q(`UPDATE customers SET opted_out_at = opted_out_at - $2::text, consent = consent || jsonb_build_object($2::text, true) WHERE id = $1`, [customer.id, m.channel]);

      let conv = await tx.one(`SELECT id, handled_by, customer_id FROM conversations WHERE channel = $1 AND external_thread_id = $2`, [m.channel, m.from]);
      if (!conv) {
        conv = await tx.one(
          `INSERT INTO conversations (customer_id, channel, status, handled_by, external_thread_id, last_message_at) VALUES ($1, $2, 'open', 'aria', $3, now()) RETURNING id, handled_by, customer_id`,
          [customer.id, m.channel, m.from],
        );
      } else if (!conv.customer_id) {
        await tx.q(`UPDATE conversations SET customer_id = $2 WHERE id = $1`, [conv.id, customer.id]);
      }
      await this.conversations.addMessage(tx, conv.id, { direction: 'in', sender: 'customer', body: m.text, channelMessageId, language: (voice?.language as string) ?? null, meta: voice ? { voice } : undefined });
      if (optingOut || optingIn) {
        // Confirm without Aria. Customers can always stop messages from a business.
        await this.conversations.addMessage(tx, conv.id, {
          direction: 'out',
          sender: 'orbit',
          body: optingOut ? 'You will not get more messages from us here. Reply START to hear from us again.' : 'Welcome back! You will get messages from us here again.',
        });
      }
      // Meta sends this account's messages by itself: no need to go and fetch them.
      const pushed = m.channel === 'instagram' && !m.polled && ['instagram', 'unified'].includes(conn.settings?.via);
      await tx.q(`UPDATE power_connections SET last_sync_at = now(), error = NULL, settings = settings || $2 WHERE id = $1`, [conn.id, JSON.stringify(pushed ? { pushed: true } : {})]);
      return { businessId: route.business_id, conversationId: conv.id as string, answer: !optingOut && !optingIn && !m.answered };
    });
  }

  /** WhatsApp customers are their phone number (so the same person is linked across channels); others by their channel id. */
  private async customerFor(tx: Tx, m: Inbound, conn: any) {
    if (m.channel === 'whatsapp') {
      const c = await this.bookings.upsertCustomer(tx, { name: m.name, phone: `+${m.from}` }, 'whatsapp');
      // They wrote to the business first: replies on WhatsApp are welcome (unless they opted out).
      await tx.q(`UPDATE customers SET consent = consent || '{"whatsapp": true}' WHERE id = $1 AND NOT (opted_out_at ? 'whatsapp')`, [c.id]);
      return c;
    }
    const known = await tx.one(
      `SELECT c.* FROM customer_identities i JOIN customers c ON c.id = i.customer_id WHERE i.channel = $1 AND i.external_id = $2 AND c.deleted_at IS NULL`,
      [m.channel, m.from],
    );
    if (known) return known;
    const creds = open<Creds>(conn.encrypted_tokens);
    const name = creds ? await meta.senderName(m.channel, m.from, creds.token) : null;
    const c = await tx.one(`INSERT INTO customers (name, source, consent) VALUES ($1, $2, $3) RETURNING *`, [name, m.channel, JSON.stringify({ [m.channel]: true, marketing: false })]);
    await tx.q(`INSERT INTO customer_identities (customer_id, channel, external_id) VALUES ($1, $2, $3)`, [c.id, m.channel, m.from]);
    return c;
  }

  private async status(s: StatusUpdate) {
    const route = await this.route(s.channel, s.accountId);
    if (!route) return;
    await this.db.withTenant(route.business_id, async (tx) => {
      const row = await tx.one(
        `UPDATE messages SET delivery_status = $2, delivery_error = $3 WHERE channel_message_id = $1
           AND NOT (delivery_status = 'read' AND $2 IN ('sent', 'delivered')) RETURNING id, conversation_id`,
        [`${PREFIX[s.channel]}:${s.messageId}`, s.status, s.error],
      );
      if (row) liveToBusiness(tx, { type: 'conversation.updated', data: { id: row.conversation_id } });
    });
  }

  // ---------- sending ----------

  /** Sends one outbound inbox message on its conversation's channel (called by the delivery job). */
  private async send(tx: Tx, m: OutboundRow): Promise<{ channelMessageId: string }> {
    const channel = m.channel as MetaChannel;
    const conn = await this.connection(tx, channel);
    const creds = conn && open<Creds>(conn.encrypted_tokens);
    if (!conn || !creds) throw new meta.MetaError(400, `${channel} is not connected. Connect it in Powers.`);
    const to = m.external_thread_id;
    if (!to) throw new meta.MetaError(400, 'This conversation has no recipient.');
    const lastIn = await tx.one<{ at: Date | null }>(`SELECT max(created_at) AS at FROM messages WHERE conversation_id = $1 AND direction = 'in'`, [m.conversation_id]);
    const age = lastIn?.at ? Date.now() - new Date(lastIn.at).getTime() : Infinity;
    let r: meta.SendResult;
    if (channel === 'whatsapp') {
      if (age < DAY) r = await meta.sendWhatsAppText(creds.accountId, creds.token, to, m.body);
      else if (conn.settings?.templateName) r = await meta.sendWhatsAppTemplate(creds.accountId, creds.token, to, { name: conn.settings.templateName, language: conn.settings.templateLanguage || 'en' }, m.body);
      else throw new meta.MetaError(400, 'The customer last wrote more than 24 hours ago. WhatsApp then needs an approved message template: add one in Powers → WhatsApp.');
    } else {
      const byPerson = m.sender.startsWith('user:');
      const go = (human: boolean) => (meta.viaInstagram(creds.token) || meta.viaUnified(creds.token) ? meta.sendInstagram(creds.accountId, creds.token, to, m.body, human) : meta.sendPageMessage(creds.pageId!, creds.token, to, m.body, human));
      if (age < DAY) r = await go(false);
      else if (byPerson && age < 7 * DAY) r = await go(true);
      else throw new meta.MetaError(400, `The customer last wrote more than ${byPerson ? '7 days' : '24 hours'} ago, so ${channel === 'instagram' ? 'Instagram' : 'Messenger'} does not allow a new message.`);
    }
    return { channelMessageId: `${PREFIX[channel]}:${r.id}` };
  }

  /** Opens (or reuses) the customer's WhatsApp thread and queues the message; delivery picks text or template. */
  private async startWhatsApp(tx: Tx, customerId: string, phone: string, agent: string, body: string) {
    const thread = phone.replace(/\D/g, '');
    let conv = await tx.one(`SELECT id FROM conversations WHERE channel = 'whatsapp' AND external_thread_id = $1`, [thread]);
    if (!conv) {
      conv = await tx.one(`INSERT INTO conversations (customer_id, channel, status, handled_by, external_thread_id, last_message_at) VALUES ($1, 'whatsapp', 'open', 'aria', $2, now()) RETURNING id`, [customerId, thread]);
    }
    await this.conversations.addMessage(tx, conv.id, { direction: 'out', sender: agent, body });
    return { conversationId: conv.id as string };
  }
}

@UseGuards(TenantGuard)
@Controller('channels')
export class ChannelsController {
  constructor(private readonly svc: MetaChannelsService) {}

  @Get('meta/setup')
  setup() {
    return this.svc.setup();
  }

  @Roles('owner', 'manager')
  @Post('whatsapp/signup')
  whatsappSignup(@CurrentTenant() t: Tenant, @Body() body: unknown) {
    return this.svc.connectWhatsAppSignup(t, body);
  }

  @Roles('owner', 'manager')
  @Post('whatsapp/settings')
  whatsappSettings(@CurrentTenant() t: Tenant, @Body() body: unknown) {
    return this.svc.whatsappSettings(t, body);
  }

  @Roles('owner', 'manager')
  @Post('pages/login')
  pagesLogin(@CurrentTenant() t: Tenant, @Body() body: unknown) {
    return this.svc.pagesFromLogin(t, body);
  }

  @Roles('owner', 'manager')
  @Post('pages/connect')
  pagesConnect(@CurrentTenant() t: Tenant, @Body() body: unknown) {
    return this.svc.connectPage(t, body);
  }

  @Roles('owner', 'manager')
  @Post('instagram/unified')
  instagramUnified(@CurrentTenant() t: Tenant, @Body() body: unknown) {
    return this.svc.connectUnifiedLogin(t, body);
  }

  @Roles('owner', 'manager')
  @Post('instagram/login')
  instagramLogin(@CurrentTenant() t: Tenant, @Body() body: unknown) {
    return this.svc.connectInstagramLogin(t, body);
  }

  @Roles('owner', 'manager')
  @Post(':type/connect')
  connect(@CurrentTenant() t: Tenant, @Param('type') type: string, @Body() body: unknown) {
    if (!(meta.META_CHANNELS as string[]).includes(type)) throw notFound();
    return this.svc.connect(t, type as MetaChannel, body);
  }
}

/** One webhook for every business: Meta → Orbit (WhatsApp, Messenger, Instagram). */
@Controller('webhooks/meta')
export class MetaWebhookController {
  constructor(private readonly svc: MetaChannelsService) {}

  /** Meta's one-time check when the webhook URL is saved in the Meta app. */
  @Public()
  @SkipThrottle()
  @Get()
  verify(@Query('hub.mode') mode: string, @Query('hub.verify_token') token: string, @Query('hub.challenge') challenge: string, @Res() res: Response) {
    if (mode === 'subscribe' && meta.metaConfig.verifyToken && token === meta.metaConfig.verifyToken) return res.type('text/plain').send(String(challenge ?? ''));
    return res.status(403).send('forbidden');
  }

  @Public()
  @SkipThrottle()
  @Post()
  @HttpCode(200)
  async receive(@Req() req: Request, @Headers('x-hub-signature-256') signature: string | undefined) {
    if (!meta.validSignature((req as any).rawBody, signature)) throw new AppError(401, 'bad_signature', 'Invalid signature.');
    await this.svc.handleWebhook(req.body);
    return 'EVENT_RECEIVED';
  }
}

@Module({ controllers: [ChannelsController, MetaWebhookController], providers: [MetaChannelsService], exports: [MetaChannelsService] })
export class MetaChannelsModule {}
