'use strict';
/** Pictures of the screen, with everything Dex may not see left out. */
const { desktopCapturer, nativeImage, screen, app } = require('electron');
const path = require('node:path');

let lister;
/** Open windows, the front one first, in the same units as the mouse. */
async function windows() {
  lister ??= import('get-windows').catch(() => null);
  const m = await lister;
  if (!m) return [];
  const list = (await m.openWindows().catch(() => [])) ?? [];
  const k = screen.getPrimaryDisplay().scaleFactor;
  return list.map((w) => {
    const b = w.bounds;
    const r = process.platform === 'win32' ? screen.screenToDipRect(null, b) : process.platform === 'linux' ? { x: b.x / k, y: b.y / k, width: b.width / k, height: b.height / k } : b;
    return { id: w.id, pid: w.owner?.processId, app: `${w.owner?.name ?? ''} ${w.owner?.path ?? ''}`, title: w.title ?? '', ...r };
  }).filter((w) => w.width > 1 && w.height > 1);
}

/** Which windows Dex may see and touch: its own browser, and files it opened from the folder. */
class Sight {
  constructor(browser, now) { this.browser = browser; this.now = now; this.reset(); }
  reset() { this.files = new Map(); this.pids = new Map(); } // file name -> true; process -> windows it had before
  async before() { this.old = await windows(); }
  /** Remember the window a file opened in. Its own pop-ups count too; other documents that were open do not. */
  async opened(file) {
    const name = path.parse(file).name;
    this.files.set(name, true);
    const old = new Set((this.old ?? []).map((w) => w.id));
    for (let i = 0; i < 40; i++) {
      const list = await windows();
      const w = list.find((x) => this.named(x)) ?? null;
      if (w) {
        const web = /chrome|chromium|edge|firefox|safari|brave|opera|vivaldi/i.test(w.app);
        if (!web && w.pid && !this.pids.has(w.pid)) this.pids.set(w.pid, new Set(list.filter((x) => x.pid === w.pid && x.id !== w.id && old.has(x.id)).map((x) => x.id)));
        return w;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    return null;
  }
  named(w) { return [...this.files.keys()].some((n) => w.title === n || w.title.startsWith(`${n}.`) || w.title.startsWith(`${n} `) || w.title.includes(` ${n}.`)); }
  /** 'dex', 'file', 'ours' (this app's own cards: not there for Dex), or 'other'. */
  kind(w) {
    if (w.pid === process.pid || (process.platform === 'linux' && [...this.browser.wins].some((b) => near(b.getBounds(), w)))) {
      return [...this.browser.wins].some((b) => b.isVisible() && near(b.getBounds(), w)) ? 'dex' : 'ours';
    }
    if (!this.now().settings.files) return 'other';
    if (this.named(w)) return 'file';
    const had = this.pids.get(w.pid);
    return had && !had.has(w.id) ? 'file' : 'other';
  }
  async list() { return (await windows()).map((w) => ({ ...w, kind: this.kind(w) })).filter((w) => w.kind !== 'ours'); }
  async at(p) { return (await this.list()).find((w) => p.x >= w.x && p.x < w.x + w.width && p.y >= w.y && p.y < w.y + w.height) ?? null; }

  /** The whole screen at full size, other apps blanked out unless they are allowed. */
  async full() {
    const d = screen.getPrimaryDisplay();
    const size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
    const all = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const img = (all.find((s) => s.display_id === String(d.id)) ?? all[0])?.thumbnail;
    if (!img || img.isEmpty()) throw new Error('The screen could not be seen. The laptop may be locked, or screen recording is not allowed for Orbit.');
    if (this.now().settings.other) return img;
    const { width: W, height: H } = img.getSize();
    const from = img.toBitmap();
    const to = Buffer.alloc(from.length, 0xdd);
    const kx = W / d.size.width, ky = H / d.size.height;
    for (const w of (await this.list()).reverse()) {
      const x0 = Math.max(0, Math.round((w.x - d.bounds.x) * kx)), y0 = Math.max(0, Math.round((w.y - d.bounds.y) * ky));
      const x1 = Math.min(W, Math.round((w.x - d.bounds.x + w.width) * kx)), y1 = Math.min(H, Math.round((w.y - d.bounds.y + w.height) * ky));
      if (x1 <= x0) continue;
      for (let y = y0; y < y1; y++) {
        const a = (y * W + x0) * 4, b = (y * W + x1) * 4;
        if (w.kind === 'other') to.fill(0xdd, a, b); else from.copy(to, a, a, b);
      }
    }
    return nativeImage.createFromBitmap(to, { width: W, height: H });
  }
  /** The size Dex sees the screen at. Its clicks come back in the same size. */
  size() {
    const { width, height } = screen.getPrimaryDisplay().size;
    const k = Math.min(1, 1280 / width, 900 / height);
    return { width: Math.round(width * k), height: Math.round(height * k), k };
  }
  async shot(region) {
    const img = await this.full();
    const s = this.size();
    if (!region) return img.resize({ width: s.width, height: s.height, quality: 'best' }).toJPEG(72).toString('base64');
    const W = img.getSize();
    const [x0, y0, x1, y1] = region.map((v, i) => Math.max(0, Math.min(i % 2 ? s.height : s.width, Number(v) || 0)));
    if (x1 - x0 < 4 || y1 - y0 < 4) throw new Error('That region is too small or outside the screen.');
    const r = { x: Math.round((x0 / s.width) * W.width), y: Math.round((y0 / s.height) * W.height), width: Math.round(((x1 - x0) / s.width) * W.width), height: Math.round(((y1 - y0) / s.height) * W.height) };
    const part = img.crop(r);
    const k = Math.min(1280 / r.width, 900 / r.height, 3);
    return part.resize({ width: Math.max(1, Math.round(r.width * k)), height: Math.max(1, Math.round(r.height * k)), quality: 'best' }).toJPEG(80).toString('base64');
  }
}
const near = (a, b) => Math.abs(a.x - b.x) < 48 && Math.abs(a.y - b.y) < 64 && Math.abs(a.width - b.width) < 64 && Math.abs(a.height - b.height) < 90;
module.exports = { Sight, windows };
