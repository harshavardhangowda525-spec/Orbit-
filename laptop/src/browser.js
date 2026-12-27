'use strict';
/** Dex's own browser: only the owner's allowed websites, kept apart from the browsers they use themselves. */
const { BrowserWindow, ipcMain, session, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const rules = require('./rules');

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
    ipcMain.on('dex:told', (_e, id, out) => this.asks.get(id)?.(out));
    const ses = (this.ses = session.fromPartition('persist:dex'));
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
      webPreferences: { partition: 'persist:dex', preload: path.join(__dirname, 'page-preload.js'), nodeIntegrationInSubFrames: true, contextIsolation: true, sandbox: true, nodeIntegration: false, plugins: true, spellcheck: false, devTools: false },
    };
  }
  setUp(win) {
    const wc = win.webContents;
    this.wins.add(win);
    win.on('closed', () => this.wins.delete(win));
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
    send('Page.enable');
    send('Page.setInterceptFileChooserDialog', { enabled: true });
    d.on('message', (_e, method, p) => {
      if (method === 'Page.fileChooserOpened' && p.backendNodeId) {
        this.chooser = { wc, node: p.backendNodeId };
        this.note('The page is asking for a file. Call open_file with its path to attach it.');
      }
      if (method === 'Page.javascriptDialogOpening') {
        const kind = p.type === 'alert' ? null : rules.labelKind(p.message) ?? (/delete|remove|discard|हटा|मिटा|ಅಳಿಸ/i.test(p.message) ? 'delete' : /send|submit|भेज|ಕಳುಹ/i.test(p.message) ? 'send' : null);
        const yes = p.type === 'alert' || (p.type !== 'prompt' && kind !== 'pay' && (!kind || this.allow(kind)));
        send('Page.handleJavaScriptDialog', { accept: yes });
        this.note(`The page said "${String(p.message).slice(0, 300)}"${p.type === 'alert' ? '' : ` and was answered ${yes ? 'OK' : 'Cancel'}`}.`);
      }
    });
  }
  async attach(file) {
    const { wc, node } = this.chooser;
    this.chooser = null;
    await wc.debugger.sendCommand('DOM.setFileInputFiles', { files: [file], backendNodeId: node });
  }

  top() { return BrowserWindow.getFocusedWindow() && this.wins.has(BrowserWindow.getFocusedWindow()) ? BrowserWindow.getFocusedWindow() : [...this.wins].at(-1); }
  async load(url) {
    let win = this.top();
    if (!win) { win = new BrowserWindow(this.options()); this.setUp(win); }
    if (win.isMinimized()) win.restore();
    win.show();
    win.moveTop();
    win.focus();
    await Promise.race([win.loadURL(url).catch((e) => { if (e.code !== 'ERR_ABORTED') this.note(`The page did not open (${e.code ?? e.message}).`); }), new Promise((r) => setTimeout(r, 15_000))]);
    return win;
  }
  async open(raw) {
    const url = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
    const r = rules.site(url, this.now().settings);
    if (!r.ok) throw new Error(r.why);
    const win = await this.load(url);
    return `Open: ${win.isDestroyed() ? '' : `${win.webContents.getTitle()} (${win.webContents.getURL().split('?')[0].slice(0, 200)})`}`;
  }
  /** Pictures and PDFs are shown here, so they never open among the owner's own tabs. */
  async view(file) {
    const url = pathToFileURL(file).href;
    this.shown.add(url);
    await this.load(url);
  }

  /** What is under the mouse, and what has the keyboard, in the window at the front. */
  async look(win) {
    if (!win || win.isDestroyed()) return { under: null, focus: null };
    const told = await Promise.all(win.webContents.mainFrame.framesInSubtree.map((f) => new Promise((res) => {
      const id = this.nextId();
      const end = (v) => { clearTimeout(t); this.asks.delete(id); res(v); };
      const t = setTimeout(() => end(undefined), 1200);
      this.asks.set(id, end);
      try { f.send('dex:ask', id); } catch { end(undefined); }
    })));
    const real = told.filter(Boolean);
    const focus = real.map((x) => x.focus).find(Boolean) ?? null;
    if (focus) focus.mail = rules.under(focus.host, rules.MAIL);
    // `blind`: a page answered nothing at all, so nothing is known about what a press would do.
    return { under: real.map((x) => x.under).filter(Boolean).at(-1) ?? null, focus, blind: !real.length };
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
  close() { for (const w of [...this.wins]) w.destroy(); this.chooser = null; this.shown.clear(); }
}
module.exports = { Browser };
