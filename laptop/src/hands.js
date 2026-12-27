'use strict';
/** Dex's mouse and keyboard. Every press is checked here first: what it would do, and in which app. */
const { screen, shell, globalShortcut } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const rules = require('./rules');

const nut = require(`@nut-tree-fork/libnut-${process.platform}`);
const mac = process.platform === 'darwin';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** The mouse library counts real pixels on Windows and Linux, and points on a Mac. */
const real = (p) => (process.platform === 'win32' ? screen.dipToScreenPoint(p) : mac ? p : { x: p.x * screen.getPrimaryDisplay().scaleFactor, y: p.y * screen.getPrimaryDisplay().scaleFactor });
const RUDE = { pay: 'Dex never makes payments. Stop there and say so in finish.', send: 'Refused by the laptop: sending needs a fresh yes. Call ask_owner with kind "send" first, then press it again.', delete: 'Refused by the laptop: deleting needs a fresh yes. Call ask_owner with kind "delete" first.', install: 'Refused by the laptop: installing needs a fresh yes. Call ask_owner with kind "install" first.' };

class Hands {
  constructor({ browser, sight, now, allow, onMove }) {
    Object.assign(this, { browser, sight, now, allow, onMove });
    this.busy = 0;
    this.expect = null;
  }
  // ---- the owner's own hand on the mouse
  watch(onOwner) {
    this.unwatch();
    this.expect = screen.getCursorScreenPoint();
    this.timer = setInterval(() => {
      if (this.busy) return;
      const p = screen.getCursorScreenPoint();
      if (Math.hypot(p.x - this.expect.x, p.y - this.expect.y) > 14) onOwner();
    }, 80);
  }
  unwatch() { clearInterval(this.timer); this.timer = null; }

  point(c) {
    const s = this.sight.size();
    const d = screen.getPrimaryDisplay().bounds;
    if (!Array.isArray(c) || c.length !== 2 || !c.every(Number.isFinite) || c[0] < 0 || c[1] < 0 || c[0] > s.width || c[1] > s.height) throw new Error(`Give a coordinate inside the screenshot (${s.width} by ${s.height}).`);
    return { x: d.x + Math.min(c[0] / s.k, d.width - 1), y: d.y + Math.min(c[1] / s.k, d.height - 1) };
  }
  /** Glides there, so the owner can follow it. Stops at once if the owner takes the mouse. */
  async move(to) {
    const from = screen.getCursorScreenPoint();
    this.onMove(to);
    this.busy++;
    try {
      const n = Math.min(14, Math.max(1, Math.round(Math.hypot(to.x - from.x, to.y - from.y) / 40)));
      for (let i = 1; i <= n; i++) {
        const t = i / n, e = t * t * (3 - 2 * t);
        const p = real({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e });
        nut.moveMouse(Math.round(p.x), Math.round(p.y));
        await sleep(12);
      }
      await sleep(70);
      this.expect = screen.getCursorScreenPoint();
    } finally { this.busy--; }
  }
  async tap(fn) {
    this.busy++;
    try { await fn(); await sleep(60); this.expect = screen.getCursorScreenPoint(); } finally { this.busy--; }
  }
  /** Where the mouse is, as a part of the screen. */
  where() {
    const p = screen.getCursorScreenPoint(), d = screen.getPrimaryDisplay().bounds;
    const x = (p.x - d.x) / d.width, y = (p.y - d.y) / d.height;
    return x >= 0 && x <= 1 && y >= 0 && y <= 1 ? { x, y } : null;
  }
  frame(w) { return w?.kind === 'dex' ? [...this.browser.wins].find((b) => b.isVisible() && b.isFocused()) ?? this.browser.top() : null; }
  frameAt(p) { return [...this.browser.wins].filter((b) => { const r = b.getBounds(); return b.isVisible() && p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height; }).sort((a, b) => Number(b.isFocused()) - Number(a.isFocused()))[0]; }

  /** Refuses, or uses up the owner's yes. */
  gate(r) {
    if (r?.block) throw new Error(r.block);
    if (!r?.kind) return;
    if (r.kind === 'pay' || !this.allow(r.kind)) throw new Error(RUDE[r.kind]);
  }
  async mayTouch(p) {
    if (this.now().settings.other) return this.sight.at(p);
    const w = await this.sight.at(p);
    if (!w || w.kind === 'other') throw new Error('That is another app or the desktop, which is switched off for Dex. Use open_site or open_file.');
    return w;
  }
  /** The window with the keyboard. */
  async mayType() {
    const w = (await this.sight.list())[0];
    const own = this.frame(w);
    if (!this.now().settings.other && (!w || w.kind === 'other')) throw new Error('The window in front belongs to another app, which is switched off for Dex. Click your own window first.');
    const seen = own ? await this.browser.look(own) : null;
    if (seen?.blind) throw new Error('The page is still loading. Take a screenshot and try again.');
    return { w, focus: own ? seen.focus ?? {} : null };
  }

  async click(input, button, times) {
    if (input.coordinate) await this.move(this.point(input.coordinate));
    const p = screen.getCursorScreenPoint();
    const w = await this.mayTouch(p);
    if (w?.kind === 'dex') {
      const seen = await this.browser.look(this.frameAt(p));
      if (seen.blind) throw new Error('The page is still loading. Take a screenshot and try again.');
      if (button === 'left') this.gate({ kind: rules.clickKind(seen.under) });
    }
    const mods = (input.text ? rules.parseKey(input.text)?.mods : null) ?? [];
    await this.tap(async () => {
      for (const m of mods) nut.keyToggle(m, 'down', []);
      try {
        if (times === 2) nut.mouseClick(button, true);
        else for (let i = 0; i < times; i++) { nut.mouseClick(button, false); if (i < times - 1) await sleep(40); }
      } finally { for (const m of mods) nut.keyToggle(m, 'up', []); }
    });
    await sleep(250);
  }
  async key(combo, repeat = 1, hold = 0) {
    for (const one of String(combo ?? '').trim().split(/\s+/)) {
      const k = rules.parseKey(one);
      if (!k) throw new Error(`There is no key called ${one}.`);
      const { w, focus } = await this.mayType();
      this.gate(rules.keyKind(k, focus, { mac, other: !!this.now().settings.other, ownFile: w?.kind === 'file' }));
      const name = k.key ?? k.mods[0];
      const mods = k.key ? k.mods : [];
      const esc = name === 'escape';
      if (esc) globalShortcut.unregister('Escape'); // that one is the owner's: "stop"
      try {
        await this.tap(async () => {
          if (hold) { nut.keyToggle(name, 'down', mods); await sleep(hold * 1000); nut.keyToggle(name, 'up', mods); }
          else for (let i = 0; i < repeat; i++) { nut.keyTap(name, mods); await sleep(30); }
        });
        if (esc) await sleep(120);
      } finally { if (esc) this.onEsc?.(); }
    }
    await sleep(120);
  }
  async type(text) {
    const s = String(text ?? '');
    if (!s) throw new Error('There is no text to type.');
    for (const line of s.split(/(\n|\t)/).filter(Boolean)) {
      for (const part of line.match(/[\s\S]{1,40}/gu)) {
        this.halt?.();
        const { focus } = await this.mayType();
        this.gate(rules.typeKind(part, focus));
        await this.tap(async () => { if (part === '\n' || part === '\t') nut.keyTap(part === '\n' ? 'enter' : 'tab', []); else nut.typeString(part); await sleep(20); });
      }
    }
    await sleep(120);
  }

  // ---- the folder
  root() {
    const { settings, folder } = this.now();
    if (!settings.files) throw new Error('Files and sheets are switched off for Dex.');
    fs.mkdirSync(folder, { recursive: true });
    return fs.realpathSync(folder);
  }
  file(rel) {
    const root = this.root();
    const full = rules.inside(root, rel);
    if (!full || !fs.existsSync(full)) throw new Error('There is no such file in the folder. Use list_files.');
    if (!rules.inside(root, path.relative(root, fs.realpathSync(full)))) throw new Error('That file is outside the folder.');
    return full;
  }
  files() {
    const root = this.root();
    const out = [];
    const walk = (dir, depth) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (out.length >= 400 || e.name.startsWith('.') || e.name.startsWith('~$')) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory() && depth < 4) walk(full, depth + 1);
        else if (e.isFile()) { const s = fs.statSync(full); out.push(`${path.relative(root, full)}  (${Math.max(1, Math.round(s.size / 1024))} KB, ${s.mtime.toISOString().slice(0, 10)})`); }
      }
    };
    walk(root, 0);
    return out.length ? out.join('\n') : 'The folder is empty.';
  }
  async openFile(rel) {
    const full = this.file(rel);
    if (this.browser.chooser) { await this.browser.attach(full); return 'Attached to the page.'; }
    if (!rules.isDoc(full)) throw new Error('Only documents, sheets and pictures can be opened.');
    if (rules.showInBrowser(full)) { await this.browser.view(full); return 'Open in your own window.'; }
    await this.sight.before();
    const bad = await shell.openPath(full);
    if (bad) throw new Error(`It did not open: ${bad}`);
    const w = await this.sight.opened(full);
    await sleep(800);
    return w ? 'Open.' : 'It is opening, but its window has not shown up yet. Wait a little, then take a screenshot.';
  }
  /** One file, for the owner's phone. The answer must stay under what the server takes in one go. */
  take(rel) {
    const full = this.file(rel);
    if (fs.statSync(full).size > 3_000_000) throw new Error('The file is too big to send to the phone.');
    return { name: path.basename(full), data: fs.readFileSync(full).toString('base64') };
  }

  /** Carry out one action. Gives { text } and maybe { image } or { file }; throws with the reason when it cannot. */
  async run(name, input) {
    const CLICKS = { left_click: ['left', 1], right_click: ['right', 1], middle_click: ['middle', 1], double_click: ['left', 2], triple_click: ['left', 3] };
    if (CLICKS[name]) { await this.click(input, ...CLICKS[name]); return {}; }
    switch (name) {
      case 'screenshot': return { image: await this.sight.shot() };
      case 'zoom': return { image: await this.sight.shot(input.region) };
      case 'mouse_move': await this.move(this.point(input.coordinate)); return {};
      case 'cursor_position': {
        const p = screen.getCursorScreenPoint(), d = screen.getPrimaryDisplay().bounds, { k } = this.sight.size();
        return { text: `X=${Math.round((p.x - d.x) * k)}, Y=${Math.round((p.y - d.y) * k)}` };
      }
      case 'left_mouse_down': case 'left_mouse_up': {
        await this.mayTouch(screen.getCursorScreenPoint());
        await this.tap(() => nut.mouseToggle(name === 'left_mouse_down' ? 'down' : 'up', 'left'));
        return {};
      }
      case 'left_click_drag': {
        const a = this.point(input.start_coordinate), b = this.point(input.coordinate);
        await this.mayTouch(a);
        await this.mayTouch(b);
        await this.move(a);
        await this.tap(() => nut.mouseToggle('down', 'left'));
        try { await this.move(b); } finally { await this.tap(() => nut.mouseToggle('up', 'left')); }
        return {};
      }
      case 'scroll': {
        if (input.coordinate) await this.move(this.point(input.coordinate));
        await this.mayTouch(screen.getCursorScreenPoint());
        const n = Math.min(50, Math.max(1, Math.round(input.scroll_amount ?? 3))) * (process.platform === 'win32' ? 120 : mac ? 40 : 1);
        const by = { up: [0, n], down: [0, -n], left: [-n, 0], right: [n, 0] }[input.scroll_direction];
        if (!by) throw new Error('Scroll up, down, left or right.');
        await this.tap(() => nut.scrollMouse(...by));
        await sleep(200);
        return {};
      }
      case 'type': await this.type(input.text); return {};
      case 'key': await this.key(input.text, Math.min(100, Math.max(1, Math.round(input.repeat ?? 1)))); return {};
      case 'hold_key': await this.key(input.text, 1, Math.min(10, Math.max(0.1, input.duration ?? 1))); return {};
      case 'wait': await sleep(Math.min(20, Math.max(0, input.duration ?? 1)) * 1000); return {};
      case 'open_site': return { text: await this.browser.open(String(input.url ?? '')) };
      case 'list_files': return { text: this.files() };
      case 'open_file': return { text: await this.openFile(input.path) };
      case '_file': return { file: this.take(input.path) };
      default: throw new Error(`This laptop cannot do ${name}.`);
    }
  }
}
module.exports = { Hands, sleep };
