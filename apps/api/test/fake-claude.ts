import { createServer, type Server } from 'node:http';

export type Block = { type: string; [k: string]: unknown };
let n = 0;
/** A computer action, as Claude sends it. */
export const pc = (name: string, input: object = {}): Block => ({ type: 'tool_use', id: `toolu_${++n}`, name, input, toolset_name: 'computer' });
export const tool = (name: string, input: object = {}): Block => ({ type: 'tool_use', id: `toolu_${++n}`, name, input });
export const words = (text: string): Block => ({ type: 'text', text });

/** Stands in for the Claude API. Each request takes the next answer; the rules Claude itself enforces on the history are checked. */
export class FakeClaude {
  calls: any[] = [];
  answers: (Block[] | ((body: any) => Block[]))[] = [];
  wrong: string[] = [];
  status = 200;
  delay = 0;
  private server!: Server;
  async start(port = 0) {
    this.server = createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on('data', (d) => parts.push(d));
      req.on('end', async () => {
        const body = JSON.parse(Buffer.concat(parts).toString());
        if (this.delay) await new Promise((r) => setTimeout(r, this.delay));
        res.setHeader('content-type', 'application/json');
        if (this.status !== 200) {
          res.statusCode = this.status;
          res.end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: 'no' } }));
          return;
        }
        this.check(body);
        this.calls.push(body);
        const next = this.answers.shift();
        const content = typeof next === 'function' ? next(body) : next ?? [words('Nothing more to do.')];
        res.end(JSON.stringify({ id: `msg_${this.calls.length}`, type: 'message', role: 'assistant', model: body.model, content, stop_reason: content.some((c) => c.type === 'tool_use') ? 'tool_use' : 'end_turn', usage: { input_tokens: 1000, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }));
      });
    });
    await new Promise<void>((r) => this.server.listen(port, '127.0.0.1', r));
    return `http://127.0.0.1:${(this.server.address() as any).port}`;
  }
  stop() { this.server.closeAllConnections(); return new Promise((r) => this.server.close(r)); }

  private check(b: any) {
    const m = b.messages as { role: string; content: any[] }[];
    m.forEach((x, i) => {
      if (x.role !== (i % 2 ? 'assistant' : 'user')) this.wrong.push(`turn ${i} is ${x.role}`);
      if (x.role !== 'assistant') return;
      const uses = x.content.filter((c) => c.type === 'tool_use');
      const back = (m[i + 1]?.content ?? []).filter((c) => c.type === 'tool_result');
      if (uses.map((u) => `${u.id}/${u.toolset_name}`).join() !== back.map((r) => `${r.tool_use_id}/${r.toolset_name}`).join()) this.wrong.push(`turn ${i}: answers do not match its calls`);
    });
    // Append-only: every earlier message must be exactly as it was.
    const before = this.calls.filter((c) => JSON.stringify(c.messages[0]) === JSON.stringify(m[0])).at(-1);
    if (before && before.messages.length < m.length && JSON.stringify(m.slice(0, before.messages.length)) !== JSON.stringify(before.messages)) this.wrong.push('history was changed');
  }
}
