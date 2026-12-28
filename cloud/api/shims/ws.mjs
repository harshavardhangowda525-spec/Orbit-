import { EventEmitter } from 'node:events';

/** The part of the `ws` package Orbit uses, over a Cloudflare WebSocket (`req.live`). */
export class WebSocket extends EventEmitter {
  OPEN = 1;
  constructor(raw) {
    super();
    this.raw = raw;
    raw.binaryType = 'arraybuffer';
    raw.addEventListener('message', (e) => {
      const text = typeof e.data === 'string';
      this.emit('message', Buffer.from(e.data), !text);
    });
    raw.addEventListener('close', (e) => { this.over(); this.emit('close', e.code, Buffer.from(e.reason ?? '')); });
    raw.addEventListener('error', () => this.over());
    raw.accept();
  }
  get readyState() { return this.done ? 3 : this.raw.readyState; }
  over() { this.done = true; this.gone?.(); }
  send(data) { if (!this.done) this.raw.send(data); }
  // Cloudflare watches the connection itself and says when it is gone.
  ping() { queueMicrotask(() => this.emit('pong')); }
  close(code, reason) { try { this.raw.close(code, reason); } catch { /* already closed */ } }
  terminate() { this.close(1001); }
}

export class WebSocketServer extends EventEmitter {
  clients = new Set();
  constructor({ maxPayload = Infinity } = {}) { super(); this.max = maxPayload; }
  handleUpgrade(req, _socket, _head, ready) {
    const ws = new WebSocket(req.live);
    this.clients.add(ws);
    ws.gone = () => this.clients.delete(ws);
    ws.prependListener('message', (d) => { if (d.length > this.max) ws.close(1009, 'too big'); });
    ready(ws);
  }
  close() { for (const c of this.clients) c.terminate(); this.emit('close'); }
}
export default WebSocket;
