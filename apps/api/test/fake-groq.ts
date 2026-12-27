import { createServer, type Server } from 'node:http';

export type Block = { type: string; [k: string]: any };
let n = 0;
export const tool = (name: string, input: object = {}): Block => ({ type: 'tool_use', id: `call_${++n}`, name, input });
export const words = (text: string): Block => ({ type: 'text', text });

/** Stands in for Groq. Each request takes the next answer; what Groq itself insists on in the conversation is checked. */
export class FakeGroq {
  calls: any[] = [];
  answers: (Block[] | ((body: any) => Block[]))[] = [];
  wrong: string[] = [];
  status = 200;
  problem = 'no';
  delay = 0;
  private server!: Server;
  async start(port = 0) {
    this.server = createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on('data', (d) => parts.push(d));
      req.on('end', async () => {
        res.setHeader('content-type', 'application/json');
        if (req.method === 'GET') return void res.end(JSON.stringify({ data: [] }));
        const body = JSON.parse(Buffer.concat(parts).toString());
        if (this.delay) await new Promise((r) => setTimeout(r, this.delay));
        if (this.status !== 200) {
          res.statusCode = this.status;
          return void res.end(JSON.stringify({ error: { message: this.problem } }));
        }
        if (body.tools) this.check(body);
        this.calls.push(body);
        const next = this.answers.shift();
        const content = typeof next === 'function' ? next(body) : next ?? [words('Nothing more to do.')];
        const calls = content.filter((c) => c.type === 'tool_use').map((c) => ({ id: c.id, type: 'function', function: { name: c.name, arguments: typeof c.input === 'string' ? c.input : JSON.stringify(c.input) } }));
        const said = content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
        res.end(JSON.stringify({ model: body.model, choices: [{ finish_reason: calls.length ? 'tool_calls' : 'stop', message: { role: 'assistant', content: said || null, ...(calls.length ? { tool_calls: calls } : {}) } }], usage: { prompt_tokens: 1000, completion_tokens: 100 } }));
      });
    });
    await new Promise<void>((r) => this.server.listen(port, '127.0.0.1', r));
    return `http://127.0.0.1:${(this.server.address() as any).port}`;
  }
  stop() { this.server.closeAllConnections(); return new Promise((r) => this.server.close(r)); }

  private check(b: any) {
    if (JSON.stringify(b).length > 40_000) this.wrong.push('too long for the free plan');
    let open: string[] = [];
    for (const [i, m] of (b.messages as any[]).entries()) {
      if (i === 0 ? m.role !== 'system' : m.role === 'system') this.wrong.push(`message ${i} is ${m.role}`);
      if (m.role === 'tool') { if (open.shift() !== m.tool_call_id) this.wrong.push(`message ${i}: an answer without its call`); continue; }
      if (open.length) this.wrong.push(`message ${i}: a call without its answer`);
      open = (m.tool_calls ?? []).map((c: any) => c.id);
    }
    if (open.length) this.wrong.push('the last call has no answer');
  }
}
