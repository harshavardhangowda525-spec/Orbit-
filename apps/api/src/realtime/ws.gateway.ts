import type { Server } from 'node:http';
import { WebSocketServer, type WebSocket } from 'ws';
import type { INestApplication } from '@nestjs/common';
import { DbService } from '../db/db.service';
import { RealtimeService } from './realtime.service';
import { JwtAuthGuard } from '../auth/guards';
import { logger } from '../logger';
import { VoiceService } from '../voice/voice.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
import { hashToken } from './hash';
export { hashToken };

/**
 * WebSocket endpoints: /ws (below) and /voice/exotel/<key>, /voice/web (VoiceService).
 * Live updates at /ws:
 *   Owners/staff:  /ws?token=<jwt>&business=<id>   -> live updates for that business
 *   Customers:     /ws?visitor=<token>&conversation=<id> -> their own chat only
 * Access is checked exactly like the REST API (membership / visitor token).
 */
export function attachWebSockets(app: INestApplication, server: Server) {
  const guard = app.get(JwtAuthGuard);
  const db = app.get(DbService);
  const realtime = app.get(RealtimeService);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  let voice: VoiceService | null = null;
  try {
    voice = app.get(VoiceService, { strict: false });
  } catch {
    voice = null;
  }
  // One upgrade router: /ws for live updates, /voice/* for phone and browser calls.
  server.on('upgrade', (req, socket, head) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path === '/ws') wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
    else if (voice && (path.startsWith('/voice/exotel/') || path === '/voice/web')) voice.handleUpgrade(req, socket, head);
    else socket.destroy();
  });

  wss.on('connection', async (socket: WebSocket & { alive?: boolean }, req) => {
    const url = new URL(req.url ?? '/', 'http://x');
    const q = url.searchParams;
    let channel: string | null = null;
    let staff = false;
    try {
      if (q.get('token') && UUID_RE.test(q.get('business') ?? '')) {
        const p = await guard.resolve(q.get('token')!);
        const businessId = q.get('business')!;
        const ok = !p
          ? false
          : p.impersonation
          ? p.impersonation.businessId === businessId
          : await db.one<{ role: string }>(
              `SELECT m.role FROM memberships m JOIN businesses b ON b.id = m.business_id
               WHERE m.user_id = $1 AND m.business_id = $2 AND m.status = 'active' AND b.status <> 'suspended'`,
              [p.id, businessId],
            );
        if (ok) channel = `biz:${businessId}`;
        staff = typeof ok === 'object' && ok?.role === 'staff';
      } else if (q.get('visitor') && UUID_RE.test(q.get('conversation') ?? '') && /^[a-z0-9-]{1,64}$/.test(q.get('slug') ?? '')) {
        const biz = await db.one<{ id: string }>(`SELECT id FROM businesses WHERE slug = $1`, [q.get('slug')]);
        if (biz) {
          const conv = await db.withTenant(biz.id, (tx) =>
            tx.one(`SELECT id FROM conversations WHERE id = $1 AND visitor_token_hash = $2`, [q.get('conversation'), hashToken(q.get('visitor')!)]),
          );
          if (conv) channel = `conv:${conv.id}`;
        }
      }
    } catch {
      channel = null;
    }
    if (!channel) {
      socket.close(4401, 'unauthorized');
      return;
    }
    // Staff only learn that the day changed; never a customer's message or the owner's decisions.
    const off = realtime.subscribe(channel, (e) => {
      if (socket.readyState !== socket.OPEN) return;
      if (!staff) socket.send(JSON.stringify(e));
      else if (e.type === 'booking.changed' || e.type === 'stats.changed') socket.send(JSON.stringify({ type: e.type }));
    });
    socket.alive = true;
    socket.on('pong', () => (socket.alive = true));
    socket.on('message', () => undefined); // clients only listen
    socket.on('close', off);
    socket.send(JSON.stringify({ type: 'hello' }));
  });

  const beat = setInterval(() => {
    for (const s of wss.clients as Set<WebSocket & { alive?: boolean }>) {
      if (s.alive === false) {
        s.terminate();
        continue;
      }
      s.alive = false;
      s.ping();
    }
  }, 30_000);
  beat.unref();
  wss.on('close', () => clearInterval(beat));
  // Upgraded sockets are not tracked by the HTTP server: end them on shutdown so close() can finish.
  const close = server.close.bind(server);
  server.close = ((cb?: (err?: Error) => void) => {
    for (const c of wss.clients) c.terminate();
    voice?.closeAll();
    return close(cb);
  }) as typeof server.close;
  server.on('close', () => wss.close());
  logger.log('WebSocket endpoint ready at /ws', 'Realtime');
  return wss;
}
