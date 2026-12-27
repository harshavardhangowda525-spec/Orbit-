'use strict';
/**
 * Dex's thinking done by the owner's own Claude: the claude program they installed and signed in to
 * themselves, unchanged. Only when Orbit says this laptop is set up for it. It gets no tools at all:
 * it reads what Dex sees and answers in words, and every action still goes through the rules here.
 */
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** From npm's little starter file to the program itself, so nothing goes through a command window. */
function behind(cmd) {
  const m = fs.readFileSync(cmd, 'utf8').match(/"%(?:~dp0|dp0%)\\([^"]+\.(exe|js))"/i);
  if (!m) return null;
  const file = path.join(path.dirname(cmd), ...m[1].split('\\'));
  return fs.existsSync(file) ? (m[2].toLowerCase() === 'js' ? ['node', file] : [file]) : null;
}
const run = (cmd, args, env) => new Promise((res) => execFile(cmd[0], [...cmd.slice(1), ...args], { windowsHide: true, timeout: 20_000, env, encoding: 'utf8' }, (e, out) => res({ ok: !e, out: String(out ?? '') })));

class Claude {
  constructor({ dir, wait = 120_000 }) { Object.assign(this, { dir, wait, cmd: null, have: 0, last: null, tries: 0, trying: 0, ok: 0 }); }
  /** The sign-in is what counts here, never a key left lying around for something else. */
  env() { const e = { ...process.env }; for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDECODE']) delete e[k]; return e; }
  async find() {
    if (this.cmd && fs.existsSync(this.cmd.at(-1))) return this.cmd;
    const win = process.platform === 'win32', home = os.homedir();
    const at = win ? [path.join(home, '.local', 'bin', 'claude.exe'), path.join(process.env.APPDATA ?? home, 'npm', 'claude.cmd')] : [path.join(home, '.local', 'bin', 'claude'), '/usr/local/bin/claude', '/opt/homebrew/bin/claude'];
    const { out } = await run([win ? 'where.exe' : 'which'], ['claude'], process.env);
    for (const f of [...at, ...out.split(/\r?\n/).map((x) => x.trim())]) {
      if (!f || !fs.existsSync(f)) continue;
      const cmd = /\.cmd$/i.test(f) ? behind(f) : !win || /\.exe$/i.test(f) ? [f] : null;
      if (cmd) return (this.cmd = cmd);
    }
    return (this.cmd = null);
  }
  /** 'ready', 'missing' or 'signed_out'. */
  async state() {
    if (this.p || Date.now() - this.ok < 600_000) return 'ready';
    const cmd = await this.find();
    if (!cmd) return 'missing';
    const { out } = await run(cmd, ['auth', 'status'], this.env());
    try { if (!JSON.parse(out).loggedIn) return 'signed_out'; this.ok = Date.now(); return 'ready'; } catch { return 'signed_out'; }
  }
  async open(t) {
    const cmd = await this.find();
    if (!cmd) throw new Error('missing');
    fs.mkdirSync(this.dir, { recursive: true });
    const file = path.join(this.dir, 'dex.txt');
    fs.writeFileSync(file, t.system);
    const p = spawn(cmd[0], [...cmd.slice(1), '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--model', t.model, '--effort', t.effort, '--system-prompt-file', file,
      '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands', '--no-session-persistence'], { cwd: this.dir, env: this.env(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.p = p;
    let buf = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (d) => {
      buf += d;
      for (let i; (i = buf.indexOf('\n')) >= 0;) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.type === 'result' && this.p === p) this.got?.(m);
      }
    });
    const gone = () => { if (this.p === p) { this.p = null; this.have = 0; this.got?.(null); } };
    p.on('error', gone); p.on('exit', gone); p.stdin.on('error', () => undefined);
  }
  /** One turn: what is new since the last one goes in, Dex's answer comes out. */
  async think(t, shot) {
    if (this.last?.turn === t.turn) return this.last; // asked again after a lost connection
    if (!this.p && t.after) { this.have = 0; return null; } // it does not remember the job: Orbit sends everything
    try { if (!this.p) await this.open(t); } catch { return { turn: t.turn, error: 'missing' }; }
    const content = [...t.content, ...(shot ? [{ type: 'text', text: 'The window now, as a picture:' }, { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: shot } }] : [])];
    const m = await new Promise((res) => {
      const timer = setTimeout(() => res(null), this.wait);
      this.got = (x) => { clearTimeout(timer); this.got = null; res(x); };
      this.p.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`);
    });
    const words = String(m?.result ?? '');
    if (m && !m.is_error && words) { this.have = t.turn; this.tries = 0; return (this.last = { turn: t.turn, text: words.slice(0, 60_000) }); }
    this.close();
    if (this.trying !== t.turn) { this.trying = t.turn; this.tries = 0; }
    this.ok = 0;
    if (/limit/i.test(words)) return { turn: t.turn, error: 'limit', text: words.slice(0, 200) };
    if (/log ?in|authenticat|oauth|401/i.test(words)) return { turn: t.turn, error: 'signed_out' };
    if (++this.tries > 2) { this.tries = 0; return { turn: t.turn, error: 'failed', text: words.slice(0, 200) }; }
    return null; // once more, from the start
  }
  close() { const p = this.p; this.p = null; this.have = 0; this.last = null; const g = this.got; this.got = null; g?.(null); if (p) { p.stdin.end(); p.kill(); } }
}
module.exports = { Claude, behind };
