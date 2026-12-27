'use strict';
/** Dex's own browser: only the owner's allowed websites, kept apart from the browsers they use themselves. */
const { BrowserWindow, app, ipcMain, session, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const rules = require('./rules');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Browser {
  /** `now()` gives { settings, folder }; `allow(kind)` uses up a yes from the owner. */
  constructor(now, allow) {
    this.now = now;
    this.allow = allow;
    this.wins = new Set();
    this.notes = [];
    this.asks = new Map();
    this.shown = new Set(); // files of the owner's that Dex opened to look at
    let n = 0;
    this.nextId = () => `${++n}`;
    this.moves = 0; // how often a page was replaced: numbers on an old page mean nothing on a new one
    this.mine = 0; // above 0 while Dex itself is pressing
    this.busy = false; // Dex is working; otherwise the window is the owner's to use
    ipcMain.on('dex:told', (_e, id, out) => this.asks.get(id)?.(out));
    const ses = (this.ses = session.fromPartition('persist:dex'));
    // The engine is Chromium itself; sites that sort by name should see that name.
    ses.setUserAgent(ses.getUserAgent().replace(new RegExp(` (Electron|${app.getName().replace(/[^\w ]/g, '')}|${app.getName().replace(/\W/g, '')}|orbit-for-laptop)/\S+`, 'gi'), ''));
    ses.setSpellCheckerEnabled(false);
    ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
    ses.setPermissionCheckHandler(() => false);
    ses.on('will-download', (e, item) => this.download(e, item));
  }
  note(s) { this.notes.push(s); }
  takeNotes() { return this.notes.splice(0).join(' '); }

  options(extra = {}) {
    const { width, height, x, y } = screen.getPrimaryDisplay().workArea;
    const w = Math.min(1180, width - 80), h = Math.min(780, height - 80);
    const step = (this.wins.size % 4) * 24;
    return {
      width: w, height: h, x: Math.round(x + (width - w) / 2) + step, y: Math.round(y + (height - h) / 2) + step, title: 'Dex', autoHideMenuBar: true, backgroundColor: '#ffffff', ...extra,
      webPreferences: { partition: 'persist:dex', preload: path.join(__dirname, 'page-preload.js'), nodeIntegrationInSubFrames: true, contextIsolation: true, sandbox: true, nodeIntegration: false, plugins: true, spellcheck: false, devTools: false, backgroundThrottling: false },
    };
  }
  setUp(win) {
    const wc = win.webContents;
    this.wins.add(win);
    win.on('closed', () => { this.wins.delete(win); this.onChange?.(); });
    for (const e of ['move', 'resize', 'show', 'hide', 'minimize', 'restore']) win.on(e, () => this.onChange?.());
    wc.on('did-navigate', () => { this.moves++; });
    // The owner's own hand in Dex's window: Dex lets go. Esc there stops the job.
    wc.on('before-mouse-event', (_e, m) => { if (m.type === 'mouseDown' && !this.mine) this.onOwner?.('mouse'); });
    wc.on('before-input-event', (_e, k) => { if (k.type === 'keyDown' && !this.mine) this.onOwner?.(k.key === 'Escape' ? 'escape' : 'key'); });
    win.setMenu?.(null);
    const guard = (e, url) => {
      if (this.shown.has(url)) return;
      const r = rules.site(url, this.now().settings);
      if (r.ok) return;
      e.preventDefault();
      this.note(`${url.split('?')[0].slice(0, 120)} was not opened: ${r.why}`);
    };
    wc.on('will-navigate', (e) => guard(e, e.url));
    wc.on('will-redirect', (e) => { if (e.isMainFrame) guard(e, e.url); });
    wc.setWindowOpenHandler(({ url }) => {
      const r = rules.site(url, this.now().settings);
      if (r.ok) return { action: 'allow', overrideBrowserWindowOptions: this.options() };
      this.note(`${url.split('?')[0].slice(0, 120)} was not opened: ${r.why}`);
      return { action: 'deny' };
    });
    wc.on('did-create-window', (w) => this.setUp(w));
    wc.on('will-prevent-unload', (e) => e.preventDefault()); // leaving is fine; "are you sure?" would block it
    this.watch(wc);
  }
  /** File choosers and pop-up questions never reach the screen: Dex is told about them instead. */
  watch(wc) {
    const d = wc.debugger;
    try { d.attach('1.3'); } catch { return; }
    const send = (m, p) => d.sendCommand(m, p).catch(() => undefined);
    if (this.busy) this.hold(wc, true);
    send('Emulation.setFocusEmulationEnabled', { enabled: true }); // works in the background, while the owner uses other windows
    d.on('message', (_e, method, p) => {
      if (method === 'Page.fileChooserOpened' && p.backendNodeId) {
        this.chooser = { wc, node: p.backendNodeId };
        this.note('The page is asking for a file. Call attach_file with its path.');
      }
      if (method === 'Page.javascriptDialogOpening') {
        const kind = p.type === 'alert' ? null : rules.labelKind(p.message) ?? (/delete|remove|discard|हटा|मिटा|ಅಳಿಸ/i.test(p.message) ? 'delete' : /send|submit|भेज|ಕಳುಹ/i.test(p.message) ? 'send' : null);
        const yes = p.type === 'alert' || (p.type !== 'prompt' && kind !== 'pay' && (!kind || this.allow(kind)));
        send('Page.handleJavaScriptDialog', { accept: yes });
        this.note(`The page said "${String(p.message).slice(0, 300)}"${p.type === 'alert' ? '' : ` and was answered ${yes ? 'OK' : 'Cancel'}`}.`);
      }
    });
  }
  hold(wc, on) {
    const send = (m, p) => wc.debugger.sendCommand(m, p).catch(() => undefined);
    if (on) { void send('Page.enable'); void send('Page.setInterceptFileChooserDialog', { enabled: true }); }
    else { void send('Page.setInterceptFileChooserDialog', { enabled: false }); void send('Page.disable'); }
  }
  /** While Dex works it answers the page's questions; when it does not, the owner gets them as in any browser. */
  work(on) {
    if (this.busy === on) return;
    this.busy = on;
    for (const w of this.wins) if (!w.isDestroyed()) this.hold(w.webContents, on);
  }
  /** Above the owner's other windows, so they can see it, without taking their keyboard. */
  raise() {
    const w = this.top();
    if (!w) return;
    if (w.isMinimized()) w.restore();
    w.setAlwaysOnTop(true);
    w.showInactive();
    w.moveTop();
    w.setAlwaysOnTop(false);
    this.onChange?.();
  }
  /** A job is over: the page stays, the numbers on it do not. */
  rest() { this.work(false); this.chooser = null; this.map = null; this.notes = []; }
  /** The website that is open, for a job that goes on from the last one. */
  page() { try { return new URL(this.top().webContents.getURL()).hostname || null; } catch { return null; } }
  async attach(file) {
    const { wc, node } = this.chooser;
    this.chooser = null;
    await wc.debugger.sendCommand('DOM.setFileInputFiles', { files: [file], backendNodeId: node });
  }

  top() { return [...this.wins].filter((w) => !w.isDestroyed()).at(-1) ?? null; }
  need() { const w = this.top(); if (!w) throw new Error('No page is open. Use open_site first.'); return w; }
  async load(url) {
    let win = this.top();
    if (!win) { win = new BrowserWindow(this.options({ show: false })); this.setUp(win); }
    if (win.isMinimized() || !win.isVisible()) this.raise();
    await Promise.race([win.loadURL(url).catch((e) => { if (e.code !== 'ERR_ABORTED') this.note(`The page did not open (${e.code ?? e.message}).`); }), sleep(20_000)]);
    return win;
  }
  async open(raw) {
    const url = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
    const r = rules.site(url, this.now().settings);
    if (!r.ok) throw new Error(r.why);
    await this.load(url);
    return 'Opened.';
  }
  /** Pictures and PDFs are shown here, so they never open among the owner's own tabs. */
  async view(file) {
    const url = pathToFileURL(file).href;
    this.shown.add(url);
    await this.load(url);
  }

  /** Asks the part of Dex that lives in the page. */
  ask(frame, what, ...args) {
    return new Promise((res) => {
      const id = this.nextId();
      const end = (v) => { clearTimeout(t); this.asks.delete(id); res(v); };
      const t = setTimeout(() => end(undefined), 4000);
      this.asks.set(id, end);
      try { frame.send('dex:ask', id, what, args); } catch { end(undefined); }
    });
  }
  frames(win) { return win.webContents.mainFrame.framesInSubtree.filter((f) => !f.detached); }
  /** Waits until the page has stopped changing for a moment. */
  async settle(win) {
    await sleep(350);
    const until = Date.now() + 12_000;
    while (!win.isDestroyed() && win.webContents.isLoadingMainFrame() && Date.now() < until) await sleep(150);
    let before = -1;
    for (let i = 0; i < 6 && !win.isDestroyed(); i++) {
      const n = (await win.webContents.executeJavaScriptInIsolatedWorld(999, [{ code: 'document.body ? document.body.innerText.length : 0' }]).catch(() => 0)) ?? 0;
      if (n === before && n > 0) return;
      before = n;
      await sleep(300);
    }
  }
  /** The page in words, all its frames one after another. */
  async read(win) {
    this.map = new Map();
    this.readAt = this.moves;
    this.readWin = win;
    const lines = [];
    this.bases ??= new Map();
    for (const f of this.frames(win)) {
      const main = f === win.webContents.mainFrame || f.parent === null;
      const key = f.frameTreeNodeId;
      if (!main && !this.bases.has(key)) this.bases.set(key, (this.bases.size + 1) * 10_000);
      const base = main ? 1 : this.bases.get(key);
      const got = await this.ask(f, 'read', base);
      if (!got?.lines) { if (main) this.note('The page did not answer. It may still be loading.'); continue; }
      this.map.set(main ? 0 : base, f);
      if (!main && got.lines.length) lines.push('-- a part of the page --');
      lines.push(...got.lines);
    }
    return lines;
  }
  /** Which frame a number belongs to; refuses numbers from a page that is gone. */
  at(n) {
    const win = this.need();
    if (!this.map || this.readAt !== this.moves || this.readWin !== win) throw new Error('The page has changed since you read it. Use look, then the new numbers.');
    const f = this.map.get(n >= 10_000 ? Math.floor(n / 10_000) * 10_000 : 0);
    if (!f || f.detached) throw new Error(`There is no [${n}] on the page now. Use look.`);
    return { win, f };
  }
  async cdp(win, method, params) {
    this.mine++;
    try { return await win.webContents.debugger.sendCommand(method, params); } finally { setTimeout(() => { this.mine--; }, 120); }
  }
  /** Is what the owner said yes to really on the page? */
  async words(win) {
    const all = await Promise.all(this.frames(win).map((f) => this.ask(f, 'all')));
    return all.filter((x) => typeof x === 'string').join('\n');
  }
  async shot() {
    const win = this.top();
    if (!win || win.isMinimized()) return null;
    const img = await win.webContents.capturePage();
    if (img.isEmpty()) return null;
    const { width } = img.getSize();
    return (width > 1200 ? img.resize({ width: 1200, quality: 'good' }) : img).toJPEG(65).toString('base64');
  }

  download(e, item) {
    const { settings, folder } = this.now();
    const name = path.basename(item.getFilename()).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 150) || 'file';
    const why = !settings.files ? 'files are switched off for Dex' : rules.RUNS.test(name) ? 'it could install something' : null;
    if (why) { e.preventDefault(); this.note(`${name} was not downloaded: ${why}.`); return; }
    const { name: base, ext } = path.parse(name);
    let to = path.join(folder, name);
    for (let i = 2; fs.existsSync(to); i++) to = path.join(folder, `${base} (${i})${ext}`);
    item.setSavePath(to);
    this.downloading = new Promise((res) => item.once('done', (_e, state) => { this.note(state === 'completed' ? `Downloaded to the folder: ${path.basename(to)}.` : `${name} did not download.`); this.downloading = null; res(); }));
  }
  close() { for (const w of [...this.wins]) w.destroy(); this.chooser = null; this.shown.clear(); this.map = null; }
}
module.exports = { Browser };
