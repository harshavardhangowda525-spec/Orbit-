'use strict';
/** Carries out one action at a time. Every press is checked here first: what it would do, and whether the owner said yes to it. */
const rules = require('./rules');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PART = 4500;
const RUDE = {
  pay: 'Dex never makes payments. Stop there and say so in finish.', install: 'Dex never installs anything. Stop there and say so in finish.',
  send: 'Refused by the laptop: sending needs a fresh yes. Call ask_owner with kind "send" first, then press it again.', delete: 'Refused by the laptop: deleting needs a fresh yes. Call ask_owner with kind "delete" first.',
};

class Hands {
  /** `yes(kind)` gives what the owner said yes to, or null; `allow(kind)` uses it up; `onMove({x, y})` shows where Dex is, as parts of its window. */
  constructor({ browser, files, yes, allow, onMove }) { Object.assign(this, { browser, files, yes, allow, onMove }); this.spot = null; }

  /** Refuses, or uses up the owner's yes. */
  async gate(kind, win) {
    if (!kind) return;
    const y = kind === 'pay' || kind === 'install' ? null : this.yes(kind);
    if (!y) throw new Error(RUDE[kind]);
    if (kind === 'send') {
      const off = rules.differs(y, await this.browser.words(win));
      if (off) throw new Error(`Refused by the laptop: ${off}, so this is not what the owner said yes to. Make the page match it, or ask the owner again.`);
    }
    this.allow(kind);
  }
  async page(find, part) {
    const win = this.browser.need();
    await this.browser.settle(win);
    if (win.isDestroyed()) return this.browser.top() ? this.page(find, part) : 'That window closed.';
    const lines = await this.browser.read(win);
    const url = win.webContents.getURL();
    const head = `Page: ${win.webContents.getTitle().slice(0, 120)} (${url.split('?')[0].slice(0, 150)})`;
    let got = lines;
    // What the last action changed, when it is too far down to be in the first part.
    const old = this.was?.win === win && this.was.moves === this.browser.moves ? this.was.lines : null;
    this.was = { win, moves: this.browser.moves, lines: new Set(lines) };
    if (find) {
      const want = String(find).toLowerCase().split(/\s+/).filter(Boolean);
      const where = (has) => lines.map((l, i) => (want.every((w) => has(l.toLowerCase(), w)) ? i : -1)).filter((i) => i >= 0);
      const starts = (l, w) => l.split(/[^\p{L}\p{M}\p{N}]+/u).some((x) => x.startsWith(w));
      let hit = where(starts); // "To" is not in "Customer"
      if (!hit.length) hit = where((l, w) => l.includes(w));
      if (!hit.length) return `${head}\nNothing on the page has "${find}".`;
      const near = new Set(hit.flatMap((i) => [i - 1, i, i + 1, i + 2]));
      got = lines.filter((_, i) => near.has(i));
    }
    const all = [''];
    for (const l of got) {
      const s = l.length > 1500 ? `${l.slice(0, 1500)} ...` : l;
      if (all.at(-1).length + s.length > PART && all.at(-1)) all.push('');
      all[all.length - 1] += `${s}\n`;
    }
    const n = Math.min(Math.max(1, part || 1), all.length);
    let fresh = '';
    if (old && !find && !part && all.length > 1) {
      const more = lines.filter((l) => !old.has(l) && !all[0].includes(l.slice(0, 1500))).join('\n').slice(0, 1400);
      if (more) fresh = `New on the page:\n${more}\n-- the whole page --\n`;
    }
    return `${head}${all.length > 1 ? `, part ${n} of ${all.length}` : ''}\n${fresh}${all[n - 1].trim() || '(nothing to read here)'}`;
  }
  move(win, at, doing) {
    const [w, h] = win.getContentSize();
    this.spot = { x: Math.min(1, Math.max(0, at.x / w)), y: Math.min(1, Math.max(0, at.y / h)) };
    this.say(doing);
  }
  /** What the pointer says next to Dex's name: 'typing', 'reading', 'thinking', 'press' or nothing. */
  say(doing) { this.onMove?.({ ...(this.spot ?? { x: 0.46, y: 0.42 }), doing: doing ?? null }); }
  /** Letter by letter, with the pointer at the last letter. A long text goes in bigger bites, so it never takes long. */
  async type(win, f, n, text) {
    const all = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((x) => x.segment);
    const bite = Math.max(1, Math.ceil(all.length / 130));
    for (let i = 0, k = 0; i < all.length; i += bite, k++) {
      if (this.stop?.()) throw new Error('The owner stopped or paused this.');
      await this.browser.cdp(win, 'Input.insertText', { text: all.slice(i, i + bite).join('') });
      if (k % 4 === 0) { const at = await this.browser.ask(f, 'caret', n); if (at && !at.error) this.move(win, at, 'typing'); }
      await sleep(22 + Math.random() * 34);
    }
  }
  /** A new email, written where the owner can see it. If Gmail looks different from what is expected, it opens already filled in instead. */
  async writeEmail({ to, subject, body, url }) {
    const blank = new URL(url);
    for (const k of ['to', 'su', 'body']) blank.searchParams.delete(k);
    this.say('reading');
    await this.browser.open(blank.href);
    const win = this.browser.need();
    let m = null;
    for (let i = 0; i < 16 && !m; i++) {
      await this.browser.settle(win);
      await this.browser.read(win);
      const x = await this.browser.ask(win.webContents.mainFrame, 'mail');
      if (x && !x.error) m = x; else if (!/(^|\.)mail\.google\.com$/.test(new URL(win.webContents.getURL()).hostname)) break; // its sign-in page
    }
    if (m) {
      try {
        if (to) await this.fill(m.to, `${to.replace(/[,\s]+$/, '')},`, 'end', true);
        if (subject) await this.fill(m.subject, subject);
        if (body) await this.fill(m.body, body, 'start');
        await sleep(400);
        if (!rules.differs({ to, subject, body }, await this.browser.words(win))) return 'Written in a new email. Nothing is sent.';
      } catch (e) { if (this.stop?.()) throw e; }
    }
    await this.browser.open(url);
    return 'Opened a new email, already filled in. Nothing is sent.';
  }

  async press(n) {
    const { win, f } = this.browser.at(n);
    let t = await this.browser.ask(f, 'aim', n);
    if (!t || t.error) throw new Error(`There is no [${n}] on the page now. Use look.`);
    if (t.off) throw new Error(`[${n}] is switched off on the page.`);
    if (t.press?.file) throw new Error('This is a file chooser. Call attach_file with the path.');
    const kind = rules.clickKind(t.press);
    if (t.at) { this.move(win, t.at); await sleep(440); }
    await this.gate(kind, win);
    // Once more, right before pressing: the page may have moved something else under it.
    const again = await this.browser.ask(f, 'aim', n);
    if (!again || rules.clickKind(again.press) !== kind) throw new Error('The page changed just before pressing, so nothing was pressed. Use look.');
    t = again;
    if (this.stop?.()) throw new Error('The owner stopped or paused this.');
    this.say('press');
    if (t.at) {
      const p = { x: t.at.x, y: t.at.y, button: 'left', clickCount: 1 };
      await this.browser.cdp(win, 'Input.dispatchMouseEvent', { ...p, type: 'mouseMoved', button: 'none' });
      await this.browser.cdp(win, 'Input.dispatchMouseEvent', { ...p, type: 'mousePressed', buttons: 1 });
      await this.browser.cdp(win, 'Input.dispatchMouseEvent', { ...p, type: 'mouseReleased' });
    } else {
      this.browser.mine++;
      try { await this.browser.ask(f, 'tap', n); } finally { setTimeout(() => { this.browser.mine--; }, 120); }
    }
    return 'Pressed.';
  }
  /** `loose`: the page turns what is typed into something else, such as an address into a name. */
  async fill(n, text, where = 'replace', loose = false) {
    const { win, f } = this.browser.at(n);
    const aim = await this.browser.ask(f, 'aim', n);
    if (aim?.at) { this.move(win, aim.at); await sleep(400); }
    const r = await this.browser.ask(f, 'ready', n, text, where);
    if (!r || r.gone || r.error) throw new Error(`There is no [${n}] on the page now. Use look.`);
    if (r.secret) throw new Error(rules.SECRET);
    if (r.not) throw new Error(`[${n}] is not a box to type in. Use press.`);
    if (r.off) throw new Error(`[${n}] cannot be changed.`);
    if (r.choices) throw new Error(`Not one of the choices. There are: ${r.choices.join(', ')}.`);
    if (r.done !== undefined) return `Set to "${r.done}".`;
    if (!text) { if (!r.empty) await this.keyDown(win, rules.key('backspace')); return 'Emptied.'; }
    await this.type(win, f, n, text);
    await sleep(120);
    this.say(null);
    if (loose) return 'Typed.';
    const typed = await this.browser.ask(f, 'check', n, text, true);
    if (typed?.ok || typed?.gone) return 'Typed.';
    if (where !== 'replace') return `Typed, but the box now says "${typed?.value ?? ''}".`;
    // The page changed it on the way: once more, all in one go.
    await this.browser.ask(f, 'ready', n, text, where);
    await this.browser.cdp(win, 'Input.insertText', { text });
    await sleep(150);
    const c = await this.browser.ask(f, 'check', n, text);
    if (c && !c.gone && !c.ok) return `Typed, but the box now says "${c.value}".`;
    return 'Typed.';
  }
  async keyDown(win, k) {
    const p = { key: k.key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk };
    await this.browser.cdp(win, 'Input.dispatchKeyEvent', { ...p, type: k.text ? 'keyDown' : 'rawKeyDown', ...(k.text ? { text: k.text } : {}) });
    await this.browser.cdp(win, 'Input.dispatchKeyEvent', { ...p, type: 'keyUp' });
  }
  async key(name) {
    const k = rules.key(name);
    if (!k) throw new Error(`There is no key called ${name} here.`);
    const win = this.browser.need();
    const f = (await Promise.all(this.browser.frames(win).map((x) => this.browser.ask(x, 'focus')))).filter((x) => x && !x.error).at(-1) ?? null;
    const r = rules.keyKind(k, f);
    if (r.block) throw new Error(r.block);
    await this.gate(r.kind, win);
    await this.keyDown(win, k);
    return 'Done.';
  }

  /** Gives { text } and maybe { image } or { file }; throws with the reason when it cannot. */
  async run(name, input) {
    switch (name) {
      case 'open_site': this.say('reading'); return { text: await this.browser.open(String(input.url ?? '')), page: true };
      case 'write_email': return { text: await this.writeEmail(input), page: true };
      case 'look': this.say('reading'); return { text: await this.page(input.find, input.part) };
      case 'press': return { text: await this.press(input.n), page: true };
      case 'fill': return { text: await this.fill(input.n, String(input.text ?? ''), input.where ?? undefined), page: true };
      case 'key': return { text: await this.key(input.name), page: true };
      case 'list_files': return { text: this.files.list() };
      case 'read_file': return this.files.read(input.path, input.sheet, input.part);
      case 'edit_sheet': return { text: await this.files.edit(input), sheet: true };
      case 'attach_file': {
        const full = this.files.find(input.path);
        if (!this.browser.chooser) throw new Error('No page is asking for a file. Press its attach button first.');
        await this.browser.attach(full);
        return { text: 'Attached.', page: true };
      }
      case '_file': return { file: this.files.take(input.path) };
      default: throw new Error(`This laptop cannot do ${name}.`);
    }
  }
}
module.exports = { Hands, sleep };
