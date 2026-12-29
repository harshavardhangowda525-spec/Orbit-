'use strict';
/**
 * Runs apart from the page's own code, in every frame of Dex's browser. Reads the page as text,
 * with a number on each thing that can be used, and finds those things again when asked.
 */
const { ipcRenderer } = require('electron');

const clean = (s, n = 200) => String(s ?? '').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const BUTTON = 'button,a[href],summary,input[type=submit],input[type=button],input[type=image],input[type=reset],input[type=checkbox],input[type=radio],input[type=file],[role=button],[role=link],[role=menuitem],[role=menuitemcheckbox],[role=menuitemradio],[role=tab],[role=option],[role=checkbox],[role=radio],[role=switch],[onclick],label[for]';
const BOX = 'input:not([type=submit]):not([type=button]):not([type=image]):not([type=reset]):not([type=checkbox]):not([type=radio]):not([type=file]):not([type=hidden]),textarea,select,[contenteditable=""],[contenteditable=true],[contenteditable=plaintext-only],[role=textbox]';
const SECRET = /pass(word|code|phrase)|\bpwd\b|\botp\b|one.?time|\bcvv\b|\bcvc\b|\bpin\b|card.?(number|no)|captcha|\bupi.?pin\b|verification.?code|security.?code/i;

const byId = (e, a) => (e.getAttribute(a) || '').split(/\s+/).map((i) => i && e.ownerDocument.getElementById(i)?.innerText).filter(Boolean).join(' ');
function label(e) {
  return clean(e.getAttribute('aria-label') || byId(e, 'aria-labelledby') || e.getAttribute('data-tooltip') || (e.tagName === 'INPUT' && /^(submit|button|reset)$/.test(e.type) ? e.value || e.type : '') || (e.matches(BOX) ? '' : e.innerText) || e.labels?.[0]?.innerText || e.placeholder || e.getAttribute('data-placeholder') || e.title || e.alt
    || e.querySelector?.('[aria-label]')?.getAttribute('aria-label') || e.querySelector?.('[title]')?.title || e.querySelector?.('img[alt]')?.alt || e.querySelector?.('svg title')?.textContent || e.name || '');
}
function secret(e) {
  if (!('type' in e) && !e.isContentEditable) return false;
  const names = [e.name, e.id, e.autocomplete, e.placeholder, e.getAttribute('aria-label'), e.labels?.[0]?.innerText].map((x) => clean(x)).join(' ');
  return e.type === 'password' || /one-time-code|cc-(number|csc)|current-password|new-password/.test(e.autocomplete || '') || SECRET.test(names.replace(/[_-]/g, ' '));
}
/** What pressing it is: its words, and whether it hands in a form that changes something. */
function press(e) {
  const b = e?.closest?.(BUTTON);
  if (!b) return null;
  const f = b.form;
  const submits = !!f && /^(submit|image)$/i.test(b.type) && (b.formMethod || f.method) === 'post' && !f.querySelector('input[type=password],input[type=search],[role=searchbox]');
  // All its names: a button drawn as "OK" but named "Send" is a send.
  const names = [label(b), clean(b.innerText), clean(b.getAttribute('aria-label')), clean(b.title), clean(b.getAttribute('data-tooltip')), clean(b.tagName === 'INPUT' ? b.value : '')].filter(Boolean);
  return { label: label(b), names: [...new Set(names)], submits, file: b.type === 'file' };
}

// ---- numbers
const numbers = new WeakMap();
const things = new Map();
let next = 0;
const number = (e) => {
  let n = numbers.get(e);
  if (!n) { n = next++; numbers.set(e, n); }
  things.set(n, new WeakRef(e));
  return n;
};
const kids = (e) => (e.shadowRoot ? [...e.shadowRoot.childNodes] : e.tagName === 'SLOT' && e.assignedNodes().length ? e.assignedNodes() : [...e.childNodes]);
const seen = (e) => e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: false }) ?? true;
const valueOf = (e) => (e.tagName === 'SELECT' ? clean(e.selectedOptions[0]?.text) : e.isContentEditable ? clean(e.innerText, 3000) : clean(e.value ?? e.innerText, 3000));

function line(e) {
  const n = `[${number(e)}]`;
  const l = label(e);
  if (e.matches(BOX)) {
    const v = secret(e) ? '(private)' : valueOf(e);
    if (e.tagName === 'SELECT') return `${n} list "${l}" = "${v}" (choices: ${[...e.options].slice(0, 25).map((o) => clean(o.text, 40)).join(', ')}${e.options.length > 25 ? ', ...' : ''})`;
    return `${n} box "${l}"${e.type && !/^(text|textarea|search|email|select-one)$/.test(e.type) ? ` (${e.type})` : ''} = "${v}"`;
  }
  const role = e.getAttribute('role');
  if (/^(checkbox|radio)$/.test(e.type) || /checkbox|radio|switch/.test(role || '')) return `${n} tick "${l}" ${e.checked || e.getAttribute('aria-checked') === 'true' ? 'on' : 'off'}`;
  if (e.type === 'file') return `${n} file chooser "${l}"`;
  const off = e.disabled || e.getAttribute('aria-disabled') === 'true' ? ' (off)' : '';
  return `${n} ${e.tagName === 'A' || role === 'link' ? 'link' : 'button'} "${clean(l, 160)}"${off}`;
}
/** The page as lines of text. */
function read(start) {
  if (!next) next = start;
  things.clear();
  const out = [];
  let cur = '';
  const done = new Set();
  const flush = () => { const s = clean(cur, 2000); if (s) out.push(s); cur = ''; };
  const walk = (node, depth) => {
    if (out.length > 4000 || depth > 120) return;
    if (node.nodeType === 3) { cur += node.data; return; }
    if (node.nodeType !== 1 || done.has(node) || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|HEAD|SVG|svg|IFRAME|CANVAS|VIDEO|AUDIO)$/.test(node.tagName) || node.getAttribute('aria-hidden') === 'true') return;
    if (!node.checkVisibility || (getComputedStyle(node).display !== 'contents' && !seen(node))) return;
    if (node.matches(BOX) || (node.matches(BUTTON) && node.tagName !== 'LABEL')) {
      const own = line(node);
      if (/list|box/.test(own.split(' ')[1])) { flush(); out.push(own); return; }
      cur += ` ${own} `;
      // Something to press that holds other things to press (a mail in a list): those too.
      for (const x of node.querySelectorAll(`${BUTTON},${BOX}`)) if (seen(x) && x.tagName !== 'LABEL' && !x.parentElement.closest(BUTTON)?.isSameNode?.(x)) cur += ` ${line(x)} `;
      return;
    }
    const d = getComputedStyle(node).display;
    const block = !/^(inline|contents|ruby|table-cell)/.test(d) && !(node.parentElement && /flex|grid/.test(getComputedStyle(node.parentElement).display) && node.parentElement.childElementCount < 9 && node.innerText.length < 60);
    if (block) flush(); else cur += d === 'table-cell' ? ' | ' : ' ';
    if (/^H[1-6]$/.test(node.tagName)) cur += '# ';
    if (node.tagName === 'IMG' && node.alt) cur += ` (picture: ${clean(node.alt, 80)}) `;
    for (const k of kids(node)) walk(k, depth + 1);
    if (block) flush(); else cur += ' ';
  };
  // What opened over the page first: a mail being written sits at the very end of a mailbox.
  const over = [...document.querySelectorAll('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]')].filter((e) => seen(e) && !e.parentElement?.closest('dialog[open],[role=dialog],[role=alertdialog],[aria-modal=true]'));
  for (const e of over.reverse()) { walk(e, 0); flush(); done.add(e); }
  if (out.length) out.push('-- the page behind it --');
  if (document.body) walk(document.body, 0);
  flush();
  return { lines: out, next };
}
/** Everything on the page that a send could contain: for comparing with what the owner said yes to. */
function all() {
  const mail = [...document.querySelectorAll('[email],[data-hovercard-id]')].filter(seen).map((e) => e.getAttribute('email') || e.getAttribute('data-hovercard-id'));
  const boxes = [...document.querySelectorAll('input,textarea')].filter((e) => seen(e) && !secret(e)).map((e) => e.value);
  return `${document.body?.innerText ?? ''}\n${boxes.join('\n')}\n${mail.join('\n')}`.slice(0, 400_000);
}
const get = (n) => { const e = things.get(n)?.deref(); return e?.isConnected ? e : null; };

/** From this frame to the whole window; null inside another site's frame. */
function up(at) {
  for (let w = window; at && w !== w.top; w = w.parent) {
    let f = null;
    try { f = w.frameElement; } catch { /* another site */ }
    if (!f) return null;
    const b = f.getBoundingClientRect();
    at.x += b.left + f.clientLeft; at.y += b.top + f.clientTop;
  }
  return at;
}
/** Where the last typed letter is, for Dex's pointer. */
function caret(n) {
  const e = get(n);
  if (!e) return null;
  const b = e.getBoundingClientRect();
  let x = b.left + 12, y = b.top + Math.min(b.height / 2, 18);
  if (e.isContentEditable) {
    const s = getSelection();
    const r = s.rangeCount ? s.getRangeAt(0).cloneRange() : null;
    if (r) { r.collapse(false); let c = r.getClientRects()[0]; if (!c && r.endOffset > 0) { r.setStart(r.endContainer, r.endOffset - 1); c = [...r.getClientRects()].at(-1); } if (c) { x = c.right; y = c.top + c.height / 2; } }
  } else {
    const c = getComputedStyle(e);
    const g = (caret.pen ??= document.createElement('canvas').getContext('2d'));
    g.font = `${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;
    const lines = String(e.value ?? '').slice(0, e.selectionEnd ?? undefined).split('\n');
    const pad = parseFloat(c.paddingLeft) || 0, wide = Math.max(40, b.width - 2 * pad), long = g.measureText(lines.at(-1)).width;
    x = b.left + pad + (e.tagName === 'TEXTAREA' ? long % wide : long - e.scrollLeft);
    if (e.tagName === 'TEXTAREA') {
      const rows = lines.slice(0, -1).reduce((a, l) => a + Math.max(1, Math.ceil(g.measureText(l).width / wide)), 0) + Math.floor(long / wide);
      y = b.top + (parseFloat(c.paddingTop) || 0) + (rows + 0.5) * (parseFloat(c.lineHeight) || parseFloat(c.fontSize) * 1.3) - e.scrollTop;
    }
  }
  return up({ x: Math.min(b.right, Math.max(b.left, x)) + 3, y: Math.min(b.bottom, Math.max(b.top, y)) + 4 });
}
/** The boxes of a new email in Gmail, or null while there is none. */
function mail() {
  const subject = [...document.querySelectorAll('input[name=subjectbox]')].filter(seen).at(-1);
  if (!subject) return null;
  const before = (e) => !!(e.compareDocumentPosition(subject) & Node.DOCUMENT_POSITION_FOLLOWING);
  const body = [...document.querySelectorAll('[contenteditable=true][role=textbox],[contenteditable=true][g_editable=true],[contenteditable=true][aria-label]')].filter(seen).find((e) => !before(e));
  const who = [...document.querySelectorAll('input[peoplekit-id],input[role=combobox],input[name=to],textarea[name=to]')].filter((e) => seen(e) && before(e) && !/search/i.test(`${e.type} ${e.name} ${label(e)}`));
  const to = who.find((e) => e.hasAttribute('peoplekit-id')) ?? who.at(-1);
  return to && body ? { to: number(to), subject: number(subject), body: number(body) } : null;
}

/** Where it is in the window, and what is really there. `at` is null inside another site's frame. */
function aim(n) {
  const e = get(n);
  if (!e) return null;
  if (!e.matches('body')) e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  const r = [...e.getClientRects()].find((x) => x.width > 1 && x.height > 1) ?? e.getBoundingClientRect();
  let x = r.left + r.width / 2, y = r.top + r.height / 2;
  const root = e.getRootNode();
  const top = (root.elementFromPoint ? root : document).elementFromPoint(x, y);
  const clear = !!top && (e === top || e.contains(top) || top.contains(e) && !top.closest(BUTTON) || e.labels?.[0]?.contains(top));
  const at = clear ? up({ x, y }) : null;
  return { at, press: press(e), box: e.matches(BOX), off: !!e.disabled, tag: e.tagName };
}
/** For things under something else or in another site's frame. */
function tap(n) {
  const e = get(n);
  if (!e) return false;
  const r = e.getBoundingClientRect();
  const o = { bubbles: true, cancelable: true, composed: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
  e.focus?.({ preventScroll: true });
  for (const [T, t, b] of [[PointerEvent, 'pointerdown', 1], [MouseEvent, 'mousedown', 1], [PointerEvent, 'pointerup', 0], [MouseEvent, 'mouseup', 0]]) e.dispatchEvent(new T(t, { ...o, buttons: b }));
  e.click();
  return true;
}
/** Gets a box ready for typing, or fills it right away when it is not one you type in. */
function ready(n, text, where) {
  const e = get(n);
  if (!e) return { gone: true };
  if (!e.matches(BOX)) return { not: true };
  if (secret(e)) return { secret: true };
  if (e.disabled || e.readOnly) return { off: true };
  e.scrollIntoView({ block: 'center', behavior: 'instant' });
  const tell = () => { e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); };
  if (e.tagName === 'SELECT') {
    const want = clean(text).toLowerCase();
    const opts = [...e.options];
    const o = opts.find((x) => clean(x.text).toLowerCase() === want) ?? opts.find((x) => x.value.toLowerCase() === want) ?? opts.find((x) => want && clean(x.text).toLowerCase().includes(want));
    if (!o) return { choices: opts.slice(0, 40).map((x) => clean(x.text, 40)) };
    e.value = o.value; tell();
    return { done: clean(o.text) };
  }
  e.focus();
  if (/^(date|time|datetime-local|month|week|range|color)$/.test(e.type)) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, text); tell();
    return e.value ? { done: e.value } : { choices: [`a ${e.type} like ${{ date: '2026-11-30', time: '18:00', month: '2026-11', week: '2026-W48' }[e.type] ?? '2026-11-30T18:00'}`] };
  }
  if ('selectionStart' in e && e.tagName !== 'DIV') {
    try { e.setSelectionRange(where === 'end' ? e.value.length : 0, where === 'start' ? 0 : e.value.length); } catch { e.select?.(); }
  } else {
    const r = document.createRange();
    r.selectNodeContents(e);
    if (where === 'start') r.collapse(true); else if (where === 'end') r.collapse(false);
    const s = getSelection(); s.removeAllRanges(); s.addRange(r);
  }
  return { type: true, empty: !valueOf(e) };
}
function check(n, text, only) {
  const e = get(n);
  if (!e) return { gone: true };
  const flat = (s) => clean(s, 20_000).replace(/\s/g, '');
  const has = () => flat(e.isContentEditable ? e.innerText : e.value ?? e.innerText).includes(flat(text).slice(0, 200));
  if (!only && !has()) document.execCommand('insertText', false, text);
  return { ok: has(), value: valueOf(e).slice(0, 200) };
}
/** What has the keyboard, for the Enter key. */
function focus() {
  let e = document.activeElement;
  while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
  if (!e || e.tagName === 'IFRAME' || e === document.body) return null;
  const text = e.matches(BOX) && e.tagName !== 'SELECT';
  return { tag: e.tagName.toLowerCase(), rich: e.isContentEditable, text, host: location.hostname, secret: text && secret(e), on: text ? null : press(e), search: e.type === 'search' || /search/i.test(`${e.getAttribute('role')} ${e.name} ${label(e)}`), posts: !!e.form && e.form.method === 'post' };
}
const DO = { read, all, aim, tap, ready, check, focus, caret, mail };
ipcRenderer.on('dex:ask', (_e, id, what, args) => {
  let out = null;
  try { out = DO[what](...args); } catch (e) { out = { error: String(e).slice(0, 200) }; }
  ipcRenderer.send('dex:told', id, out);
});
