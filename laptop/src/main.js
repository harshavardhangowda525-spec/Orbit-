'use strict';
/** Orbit for laptop: pairs with the owner's phone, then does the work Dex is given. */
const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, powerMonitor, powerSaveBlocker, safeStorage, screen, shell } = require('electron');
const { createHash, randomUUID } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

app.setName('Orbit for laptop');
if (!app.isPackaged && process.env.ORBIT_HOME) { app.setPath('userData', process.env.ORBIT_HOME); app.setPath('documents', path.join(process.env.ORBIT_HOME, 'Documents')); }
// Dex's window keeps working while the owner's own windows cover it.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

const { post } = require('./server');
const { Browser } = require('./browser');
const { Files } = require('./files');
const { Hands, sleep } = require('./hands');
const { Work } = require('./work');
const { Update } = require('./update');
const { Claude } = require('./claude');
const TEXT = require('./text.json');

const ui = (name) => path.join(__dirname, 'ui', name);
const UI_PREFS = { preload: ui('preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false, spellcheck: false, backgroundThrottling: false };
let lang = 'en', panel, card, frame, tray, work, browser, files;
let kept = {}; // what is on disk: { key, folder, machine }
let update = null, claude = null, busyAt = 0;
let key = null, info = null, pairing = null, offline = false, sure = false, why = null, quitting = false, blocker = null;

// ---- what is remembered
const store = () => path.join(app.getPath('userData'), 'orbit.json');
function remember(patch) {
  kept = { ...kept, ...patch };
  fs.mkdirSync(path.dirname(store()), { recursive: true });
  fs.writeFileSync(store(), JSON.stringify(kept), { mode: 0o600 });
}
async function recall() {
  try { kept = JSON.parse(fs.readFileSync(store(), 'utf8')); } catch { kept = {}; }
  try { key = kept.key ? (await safeStorage.decryptStringAsync(Buffer.from(kept.key, 'base64'))).result : null; } catch { key = null; }
}
/** The same laptop gives the same answer after a new install, so free jobs are counted once. Only a mixed-up form of it leaves the laptop. */
function machine() {
  if (kept.machine) return kept.machine;
  let id = null;
  try {
    id = process.platform === 'win32' ? execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\Microsoft\\Cryptography', '/v', 'MachineGuid'], { encoding: 'utf8', windowsHide: true, timeout: 5000 }).match(/REG_SZ\s+(\S+)/)?.[1]
      : process.platform === 'darwin' ? execFileSync('ioreg', ['-rd1', '-c', 'IOPlatformExpertDevice'], { encoding: 'utf8', timeout: 5000 }).match(/"IOPlatformUUID" = "([^"]+)"/)?.[1] : null;
  } catch { /* below */ }
  const m = createHash('sha256').update(`orbit-laptop:${id ?? randomUUID()}`).digest('hex');
  remember({ machine: m });
  return m;
}
const folder = () => kept.folder ?? path.join(app.getPath('documents'), (info?.business ?? 'Orbit').replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/[. ]+$/, '').trim() || 'Orbit');
const now = () => ({ settings: info?.settings ?? { email: false, files: false, browser: false, sites: [] }, folder: folder() });

// ---- windows
const send = (w, s) => { if (w && !w.isDestroyed()) w.webContents.send('ui', s); };
const base = () => ({ text: TEXT[lang], lang, offline, job: work?.job ? { title: work.job.title, status: work.job.status, doing: work.job.doing } : null });
const view = () => (!key ? 'pair' : info && !info.accepted ? 'ask' : 'home');
const panelState = () => ({ ...base(), view: view(), qr: pairing?.qrSvg, code: pairing?.code, why, business: info?.business, person: info?.person, folder: folder(), sure });
function uiWindow(opts, file) {
  const w = new BrowserWindow({ show: false, autoHideMenuBar: true, icon: ui('icon.png'), ...opts, webPreferences: UI_PREFS });
  w.setMenu?.(null);
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  void w.loadFile(ui(file));
  return w;
}
function openPanel() {
  if (!panel || panel.isDestroyed()) {
    panel = uiWindow({ width: 760, height: 520, useContentSize: true, resizable: false, maximizable: false, fullscreenable: false, title: 'Orbit for laptop', backgroundColor: '#ffffff' }, 'panel.html');
    panel.once('ready-to-show', () => { panel.show(); panel.focus(); });
    panel.on('close', (e) => { if (!quitting && tray) { e.preventDefault(); panel.hide(); } });
  } else { panel.show(); panel.focus(); }
  refresh();
}
function corner(w, h) {
  const a = screen.getPrimaryDisplay().workArea;
  return { width: w, height: h, x: a.x + a.width - w - 4, y: a.y + a.height - h - 4 };
}
let cardView = null, cardHand = false;
function showCard(v, hand) {
  cardView = v; cardHand = hand;
  if (!v) { card?.destroy(); card = null; return; }
  if (!card || card.isDestroyed()) card = uiWindow({ ...corner(v === 'signin' ? 418 : 398, 190), frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false, focusable: true, title: 'Dex' }, 'card.html');
  send(card, { ...base(), view: v, hand });
}
/** The rose line and the pill around Dex's own window. It belongs to that window and lets every click through. */
let pinned = null, spot = null;
function drawFrame() {
  const on = work?.job && ['queued', 'running', 'asking'].includes(work.job.status);
  const w = on ? (sheet.win?.isVisible() ? sheet.win : browser.top()) : null;
  if (!w || w.isDestroyed() || !w.isVisible() || w.isMinimized()) { frame?.destroy(); frame = null; pinned = null; return; }
  if (pinned !== w || !frame || frame.isDestroyed()) {
    frame?.destroy();
    pinned = w;
    frame = uiWindow({ parent: w, frame: false, transparent: true, resizable: false, focusable: false, skipTaskbar: true, hasShadow: false, title: 'Dex is working', ...w.getContentBounds() }, 'frame.html');
    frame.setIgnoreMouseEvents(true);
    frame.once('ready-to-show', () => { if (frame && !frame.isDestroyed()) frame.showInactive(); });
  }
  frame.setBounds(w.getContentBounds());
  send(frame, base());
  if (spot && w !== sheet.win) send(frame, { at: spot });
}
/** The sheet Dex just changed, for the owner to see here and on the phone. */
const sheet = {
  win: null,
  async show(s) {
    if (!this.win || this.win.isDestroyed()) {
      const a = screen.getPrimaryDisplay().workArea;
      const width = Math.min(1000, a.width - 80), height = Math.min(660, a.height - 80);
      this.win = uiWindow({ width, height, x: Math.round(a.x + (a.width - width) / 2), y: Math.round(a.y + (a.height - height) / 2), title: 'Dex', backgroundColor: '#ffffff' }, 'sheet.html');
      this.win.on('close', (e) => { if (!quitting) { e.preventDefault(); this.win.hide(); } });
      for (const e of ['move', 'resize', 'hide', 'minimize', 'restore']) this.win.on(e, drawFrame);
    }
    const on = s.rows.findLastIndex((r) => r.on);
    const from = s.rows.length > 200 ? Math.max(0, Math.min(on - 100, s.rows.length - 200)) : 0;
    const rows = s.rows.slice(from, from + 200);
    this.state = { ...base(), sheet: { name: s.name, rows, cols: Math.min(20, Math.max(1, ...rows.map((r) => r.cells.length))) } };
    if (this.win.webContents.isLoading()) await new Promise((r) => this.win.webContents.once('did-finish-load', r));
    send(this.win, this.state);
    this.win.showInactive();
    this.win.moveTop();
    drawFrame();
    await sleep(350);
  },
  hide() { if (this.win && !this.win.isDestroyed() && this.win.isVisible()) { this.win.hide(); drawFrame(); } },
  close() { this.win?.destroy(); this.win = null; },
  async shot() {
    if (!this.win || this.win.isDestroyed() || !this.win.isVisible()) return null;
    const img = await this.win.webContents.capturePage();
    return img.isEmpty() ? null : (img.getSize().width > 1200 ? img.resize({ width: 1200 }) : img).toJPEG(70).toString('base64');
  },
};
/** A photo or a scanned page as a JPEG the right way up. Drawn out of sight. */
async function picture(file, page) {
  const pdf = /\.pdf$/i.test(file);
  const url = pathToFileURL(file).href;
  const w = new BrowserWindow({ show: false, width: 1100, height: 1400, frame: false, backgroundColor: '#ffffff', webPreferences: { partition: 'dex-pictures', sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: pdf, plugins: pdf, spellcheck: false, offscreen: !pdf, devTools: false } });
  try {
    w.webContents.session.webRequest.onBeforeRequest((d, cb) => cb({ cancel: /^(https?|wss?|ftp):/.test(d.url) }));
    await w.loadURL(pdf ? `${url}#toolbar=0&navpanes=0&view=Fit&page=${page}` : url);
    if (pdf) { w.setPosition(-3000, 0); w.showInactive(); }
    await sleep(pdf ? 1800 : 500);
    const img = await w.webContents.capturePage();
    if (img.isEmpty()) throw new Error('empty');
    return img.toJPEG(80).toString('base64');
  } catch { throw new Error('This picture could not be opened.'); } finally { w.destroy(); }
}

function refresh() {
  send(panel, panelState());
  if (tray) {
    const t = TEXT[lang];
    const j = work?.job;
    tray.setToolTip(`Orbit: ${j ? (j.status === 'paused' ? t.paused : t.working) : key ? t.ready : t.scan}`);
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: j ? (j.status === 'paused' ? t.paused : t.working) : key ? t.ready : t.scan, enabled: false }, { type: 'separator' },
      ...(j ? [{ label: t.stop, click: () => work.act('stop') }] : []), { label: t.show, click: openPanel }, { label: t.quit, click: () => void quit('left') }, { label: `Orbit ${app.getVersion()}`, enabled: false },
    ]));
  }
}
function show(job) {
  const s = job?.status;
  if (s === 'signin' && cardView !== 'signin') { const w = browser.top(); sheet.hide(); if (w) { w.show(); w.focus(); } }
  showCard(s === 'paused' ? 'paused' : s === 'signin' ? 'signin' : null, !!job?.hand);
  if (!job) spot = null;
  drawFrame();
  refresh();
}

// ---- pairing, and checking in
async function pair() {
  while (!key && !quitting) {
    try {
      pairing = await post('/dex/pair/start', { name: (os.hostname().replace(/\.local$/, '') || 'Laptop').slice(0, 60), os: { win32: 'windows', darwin: 'mac' }[process.platform] ?? 'linux', machine: machine() });
      offline = false;
      refresh();
      for (let end = Date.parse(pairing.expiresAt) - 5000; Date.now() < end && !quitting;) {
        await sleep(2000);
        const r = await post('/dex/pair/poll', { code: pairing.code, secret: pairing.secret }).catch((e) => { offline = !e.status; refresh(); return { status: 'pending' }; });
        if (r.status !== 'pending') offline = false;
        if (r.status === 'approved') { key = r.key; await safeStorage.encryptStringAsync(key).then((x) => remember({ key: x.toString('base64') }), () => undefined); why = null; pairing = null; openPanel(); void checkIn(); return; }
        if (r.status === 'denied') { why = 'denied'; break; }
        if (r.status === 'expired') break;
      }
    } catch (e) { offline = !e.status; refresh(); await sleep(e.status === 429 ? 30_000 : 5000); }
  }
}
let timer = null, checking = false, told = null;
async function checkIn(extra = {}) {
  clearTimeout(timer);
  if (checking && !extra.accept) return;
  checking = true;
  try {
    const name = path.basename(folder());
    const r = await post('/dex/app/state', { ...(info ? { folder: name } : {}), ...extra }, key);
    const first = !info;
    info = r; offline = false;
    if (first && !kept.folder && r.accepted) remember({ folder: folder() });
    if (first && !r.accepted) openPanel();
    awake();
    if (told !== name && !first) told = name;
    if (r.accepted) await work.heard(r.job);
  } catch (e) {
    if (e.status === 401) { forget('gone'); return; }
    offline = !e.status;
  } finally { checking = false; }
  refresh();
  const s = work.job?.status;
  if (s) busyAt = Date.now();
  timer = setTimeout(() => void checkIn(), s && s !== 'running' ? 2500 : view() === 'ask' ? 5000 : Date.now() - busyAt < 600_000 ? 4000 : 10_000); // quicker while they are at it
}
function awake() {
  const want = !!info?.settings.awake && !powerMonitor.isOnBatteryPower();
  if (want && blocker === null) blocker = powerSaveBlocker.start('prevent-app-suspension');
  if (!want && blocker !== null) { powerSaveBlocker.stop(blocker); blocker = null; }
}
function forget(reason) {
  clearTimeout(timer);
  work.end();
  key = null; info = null; sure = false; why = reason; told = null;
  const { machine: m } = kept;
  kept = {};
  remember({ machine: m });
  browser.close();
  sheet.close();
  void browser.ses.clearStorageData(); // Dex's own sign-ins go too
  openPanel();
  void pair();
}
const bye = () => (key ? post('/dex/app/bye', {}, key, 3000).catch(() => undefined) : Promise.resolve());
/** `then`: 'update' puts the new version in and opens it; 'left' is the owner's own Quit, when a waiting version goes in unseen. */
async function quit(then) {
  if (quitting) return;
  quitting = true; clearTimeout(timer); work.halted = true;
  claude?.close();
  await bye();
  if (update?.ready && (then === 'update' || (then === 'left' && !update.tried()))) {
    browser.close(); sheet.close();
    try { update.apply(then === 'update'); setTimeout(() => app.exit(0), 5000); return; } catch { /* leave as usual */ }
  }
  app.exit(0);
}
/** Nothing of Dex's is open or under way, and the owner is not in the middle of connecting. */
const free = () => !quitting && !work.job && !work.running && !browser.top() && !sheet.win?.isVisible() && !(panel?.isFocused() && powerMonitor.getSystemIdleTime() < 60);

async function pressed(what) {
  switch (what) {
    case 'folder': {
      const r = await dialog.showOpenDialog(panel, { defaultPath: fs.existsSync(folder()) ? folder() : app.getPath('documents'), properties: ['openDirectory', 'createDirectory'] });
      const f = r.filePaths[0];
      // A whole drive or the home folder would be far more than one folder.
      if (f && path.dirname(f) !== f && ![app.getPath('home'), app.getPath('desktop'), app.getPath('documents'), app.getPath('downloads'), app.getPath('appData')].includes(f)) { remember({ folder: f }); if (info?.accepted) void checkIn(); }
      break;
    }
    case 'open_folder': fs.mkdirSync(folder(), { recursive: true }); void shell.openPath(folder()); break;
    case 'accept':
      remember({ folder: folder() });
      fs.mkdirSync(folder(), { recursive: true });
      if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] });
      await checkIn({ accept: true });
      break;
    case 'sure': sure = true; break;
    case 'keep': sure = false; break;
    case 'refuse': case 'forget': await post('/dex/app/bye', { forget: true }, key).catch(() => undefined); forget(null); break;
    case 'resume': case 'stop': case 'signed_in': case 'skip_sign_in': showCard(null); await work.act(what); break;
  }
  refresh();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', openPanel);
  app.on('window-all-closed', () => undefined);
  app.on('before-quit', (e) => { if (!quitting) { e.preventDefault(); void quit(); } });
  void app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    require('electron').session.defaultSession.setSpellCheckerEnabled(false);
    if (process.platform === 'win32') app.setAppUserModelId('com.orbit.laptop');
    lang = ['hi', 'kn'].find((l) => app.getLocale().startsWith(l)) ?? 'en';
    if (process.platform === 'linux' && !app.isPackaged) safeStorage.setUsePlainTextEncryption(true); // only for tests
    await recall();
    let w;
    browser = new Browser(now, (k) => w.allow(k));
    browser.onChange = drawFrame;
    files = new Files({ now, allow: (k) => w.allow(k), picture });
    const hands = new Hands({ browser, files, yes: (k) => w.yes(k), allow: (k) => w.allow(k), onMove: (p) => { spot = p; drawFrame(); } });
    w = work = new Work({ post: (p, b, ms) => post(p, b, key, ms), hands, files, browser, sheet, show, claude: () => (info?.claude ? (claude ??= new Claude({ dir: path.join(app.getPath('userData'), 'brain') })) : null) });
    work.onSettings = (s) => { if (info) info.settings = s; };
    // Only this app's own windows may press its buttons.
    const own = (e) => [panel, card].some((x) => x && !x.isDestroyed() && x.webContents === e.sender);
    ipcMain.on('ui:do', (e, what) => { if (own(e)) void pressed(String(what)); });
    ipcMain.on('ui:hello', (e) => {
      if (e.sender === panel?.webContents) send(panel, panelState());
      if (e.sender === card?.webContents) send(card, { ...base(), view: cardView, hand: cardHand });
      if (e.sender === frame?.webContents) drawFrame();
    });
    ipcMain.on('ui:size', (e, h) => { if (e.sender === card?.webContents && h > 80 && h < 600) { card.setBounds(corner(card.getBounds().width, Math.round(h))); card.showInactive(); } });
    try { tray = new Tray(nativeImage.createFromPath(ui('icon.png')).resize({ width: 32, height: 32, quality: 'best' })); tray.on('click', openPanel); } catch { tray = null; }
    powerMonitor.on('suspend', () => void bye());
    powerMonitor.on('shutdown', () => void quit());
    powerMonitor.on('resume', () => { if (key) void checkIn(); });
    for (const e of ['on-ac', 'on-battery']) powerMonitor.on(e, awake);
    if (app.isPackaged && process.platform === 'win32') {
      update = new Update({ updater: require('electron-updater').autoUpdater, free, install: () => void quit('update'), last: (x) => { if (x) remember({ update: x }); return kept.update; } });
      update.start();
    }
    if (key) { if (!process.argv.includes('--hidden') && !process.argv.includes('--updated')) openPanel(); void checkIn(); } else { openPanel(); void pair(); }
    refresh();
  });
}
