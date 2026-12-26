import { Global, Injectable, Module, OnModuleDestroy } from '@nestjs/common';
import { EventEmitter } from 'node:events';
import Redis from 'ioredis';
import { Client } from 'pg';
import { config, pgSsl, runtime } from '../config';
import { DbService } from '../db/db.service';
import { logger } from '../logger';
import { setLiveBus } from './live';

/** A live update pushed to The Bridge, the inbox or a customer's chat. */
export interface LiveEvent {
  type:
    | 'feed.new'
    | 'card.new'
    | 'card.decided'
    | 'stats.changed'
    | 'task.status'
    | 'message.new'
    | 'conversation.updated'
    | 'notification.new'
    | 'booking.changed'
    | 'invoice.updated'
    | 'call.started'
    | 'call.ended'
    | 'held.changed'
    | 'changes.updated'
    | 'muse.changed'
    | 'dex.changed';
  data?: unknown;
}

/**
 * Pub/sub for live updates. Channels are "biz:<businessId>" (owner and staff
 * screens) and "conv:<conversationId>" (one customer's chat). With Redis, every
 * API instance receives every event; Postgres (LISTEN/NOTIFY) does the same on Vercel; locally an in-process emitter is used.
 */
@Injectable()
export class RealtimeService implements OnModuleDestroy {
  private local = new EventEmitter();
  private pub?: Redis;
  private sub?: Redis;

  private listening = 0;
  private listener: Client | null = null;
  private sending: Promise<unknown> = Promise.resolve();
  private relisten?: NodeJS.Timeout;

  constructor(private readonly db: DbService) {
    this.local.setMaxListeners(0);
    setLiveBus(this);
    if (runtime.realtimeMode === 'redis') {
      const opts = { lazyConnect: false, maxRetriesPerRequest: null as null, enableOfflineQueue: true };
      this.pub = new Redis(runtime.redisUrl, opts);
      this.sub = new Redis(runtime.redisUrl, opts);
      for (const r of [this.pub, this.sub]) r.on('error', (e) => logger.warn(`redis: ${e.message}`, 'Realtime'));
      this.sub.psubscribe('orbit:*').catch(() => undefined);
      this.sub.on('pmessage', (_p, channel, msg) => {
        try {
          this.local.emit(channel.slice('orbit:'.length), JSON.parse(msg));
        } catch {
          /* ignore malformed */
        }
      });
    }
  }

  publish(channel: string, event: LiveEvent) {
    if (runtime.realtimeMode === 'db') {
      const text = JSON.stringify({ channel, event });
      // Postgres carries up to 8000 bytes; a bigger event goes without its details and the screen reads them itself.
      const body = Buffer.byteLength(text) < 7900 ? text : JSON.stringify({ channel, event: { type: event.type } });
      // One after another, so two updates in the same instant arrive in order.
      this.sending = this.sending.then(() => this.db.q(`SELECT pg_notify('orbit_live', $1)`, [body])).catch(() => this.local.emit(channel, event));
      return;
    }
    if (this.pub && this.pub.status === 'ready') {
      this.pub.publish(`orbit:${channel}`, JSON.stringify(event)).catch(() => this.local.emit(channel, event));
    } else {
      this.local.emit(channel, event);
    }
  }

  toBusiness(businessId: string, event: LiveEvent) {
    this.publish(`biz:${businessId}`, event);
  }

  toConversation(conversationId: string, event: LiveEvent) {
    this.publish(`conv:${conversationId}`, event);
  }

  subscribe(channel: string, fn: (e: LiveEvent) => void): () => void {
    this.local.on(channel, fn);
    this.listening++;
    if (runtime.realtimeMode === 'db') this.listen();
    let on = true;
    return () => {
      if (!on) return;
      on = false;
      this.local.off(channel, fn);
      if (--this.listening === 0) this.unlisten();
    };
  }

  /** One database connection per server, held only while a screen is open (so the database can sleep). */
  private listen() {
    if (this.listener) return;
    // Listening needs a direct connection: Neon's pooled address does not carry notifications.
    const c = new Client({ connectionString: config.databaseUrl.replace('-pooler.', '.'), ssl: pgSsl(), keepAlive: true });
    this.listener = c;
    const lost = (e?: Error) => {
      if (this.listener !== c) return;
      if (e) logger.warn(`live updates: ${e.message}`, 'Realtime');
      this.listener = null;
      c.end().catch(() => undefined);
      clearTimeout(this.relisten);
      this.relisten = setTimeout(() => this.listening && this.listen(), 2000);
    };
    c.on('error', lost);
    c.on('end', () => lost());
    c.on('notification', (m) => {
      try {
        const { channel, event } = JSON.parse(m.payload ?? '');
        this.local.emit(channel, event);
      } catch {
        /* ignore malformed */
      }
    });
    c.connect().then(() => c.query('LISTEN orbit_live')).catch(lost);
  }

  private unlisten() {
    clearTimeout(this.relisten);
    const c = this.listener;
    this.listener = null;
    c?.end().catch(() => undefined);
  }

  async onModuleDestroy() {
    this.unlisten();
    await Promise.all([this.pub?.quit().catch(() => undefined), this.sub?.quit().catch(() => undefined)]);
  }
}

@Global()
@Module({ providers: [RealtimeService], exports: [RealtimeService] })
export class RealtimeModule {}
