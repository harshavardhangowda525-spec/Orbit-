'use strict';
/**
 * What Dex may do on this laptop. The laptop decides this itself: even if the server or the
 * model asks for something else, it does not happen here.
 */
const path = require('node:path');

const MAIL = ['mail.google.com', 'outlook.live.com', 'outlook.office.com', 'outlook.office365.com', 'outlook.cloud.microsoft', 'mail.yahoo.com', 'mail.zoho.com', 'mail.zoho.in', 'mail.rediff.com'];
/** Where the owner signs in for the sites above, and for "Sign in with Google" elsewhere. */
const LOGIN = ['accounts.google.com', 'accounts.youtube.com', 'login.microsoftonline.com', 'login.live.com', 'login.microsoft.com', 'login.yahoo.com', 'accounts.zoho.com', 'accounts.zoho.in'];
/** Never, whatever the owner has allowed: money moves here. */
const PAY = ['pay.google.com', 'payments.google.com', 'wallet.google.com', 'checkout.razorpay.com', 'api.razorpay.com', 'checkout.stripe.com', 'paypal.com'];

const under = (host, list) => list.some((d) => host === d || host.endsWith(`.${d}`));

/** May Dex's browser go here? Gives the reason when it may not. */
function site(url, s) {
  let u;
  try { u = new URL(url); } catch { return { ok: false, why: 'That is not a website address.' }; }
  if (u.href === 'about:blank') return { ok: true };
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { ok: false, why: 'Only websites can be opened here.' };
  const host = u.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '');
  if (under(host, PAY)) return { ok: false, why: 'This is a payment page. Dex never makes payments.' };
  if (under(host, MAIL)) return s.email ? { ok: true } : { ok: false, why: 'Email is switched off for Dex.' };
  if (under(host, LOGIN)) return s.email || s.browser ? { ok: true } : { ok: false, why: 'Websites are switched off for Dex.' };
  if (!s.browser) return { ok: false, why: 'Websites are switched off for Dex.' };
  return under(host, s.sites) ? { ok: true } : { ok: false, why: `The owner has not allowed ${host}. Ask with ask_owner, kind "site", site "${host}".` };
}

const words = (list) => new RegExp(`(^|[^\\p{L}\\p{M}])(${list})(?![\\p{L}\\p{M}])`, 'iu');
const KINDS = [
  ['pay', words('pay|pay now|pay ₹.*|pay rs.*|make payment|proceed to pay|proceed to payment|place order|place your order|buy now|checkout|upi|transfer funds|add beneficiary|भुगतान करें|भुगतान|ಪಾವತಿಸಿ|ಪಾವತಿ')],
  ['delete', words('delete|delete forever|remove permanently|move to trash|move to bin|trash|bin|discard|empty trash|empty bin|erase|हटाएं|हटाएँ|मिटाएं|मिटाएँ|ಅಳಿಸಿ')],
  ['install', words('install|install now|add to chrome|add extension|run anyway|इंस्टॉल करें|ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಿ')],
  ['send', words('send|send now|resend|schedule send|send all|submit|post|publish|tweet|share now|भेजें|भेजो|सबमिट करें|पोस्ट करें|ಕಳುಹಿಸಿ|ಕಳಿಸಿ|ಸಲ್ಲಿಸಿ|ಪೋಸ್ಟ್ ಮಾಡಿ')],
];
/** What pressing something with these words on it would do: 'pay', 'delete', 'install', 'send', or null. */
function labelKind(label) {
  const s = String(label ?? '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 60) return null; // a whole message or row, not a button
  return KINDS.find(([, re]) => re.test(s))?.[0] ?? null;
}

/** A click on `t` (what the page has under the mouse). */
function clickKind(t) {
  if (!t) return null;
  const k = labelKind(t.label);
  if (k) return k;
  // The button of a form that changes something, even when it is called "OK". Signing in and searching are fine.
  if (t.submits && !/^(sign ?in|log ?in|next|continue|search|go|find|filter|apply|show|view|साइन इन|लॉग इन|खोजें|ಸೈನ್ ಇನ್|ಲಾಗಿನ್|ಹುಡುಕಿ)\b/iu.test(String(t.label ?? '').trim())) return 'send';
  return null;
}

const MODS = { ctrl: 'control', control: 'control', control_l: 'control', control_r: 'control', alt: 'alt', alt_l: 'alt', alt_r: 'alt', option: 'alt', shift: 'shift', shift_l: 'shift', shift_r: 'shift', super: 'command', super_l: 'command', super_r: 'command', cmd: 'command', command: 'command', meta: 'command', win: 'command', windows: 'command' };
const KEYS = {
  return: 'enter', enter: 'enter', kp_enter: 'enter', tab: 'tab', backspace: 'backspace', delete: 'delete', del: 'delete', escape: 'escape', esc: 'escape', space: 'space', up: 'up', down: 'down', left: 'left', right: 'right',
  home: 'home', end: 'end', page_up: 'pageup', pageup: 'pageup', prior: 'pageup', page_down: 'pagedown', pagedown: 'pagedown', next: 'pagedown', insert: 'insert', menu: 'menu',
  minus: '-', plus: '+', equal: '=', comma: ',', period: '.', slash: '/', backslash: '\\', semicolon: ';', apostrophe: "'", bracketleft: '[', bracketright: ']', grave: '`',
};
/** "ctrl+shift+Home" -> { mods: ['control','shift'], key: 'home' }; null when there is no such key. */
function parseKey(combo) {
  const parts = String(combo ?? '').trim() === '+' ? ['+'] : String(combo ?? '').trim().replace(/\+\+$/, '+plus').split('+').map((p) => p.trim());
  const mods = [];
  let key = null;
  for (const [i, p] of parts.entries()) {
    const low = p.toLowerCase();
    if (MODS[low] && (i < parts.length - 1 || parts.length === 1)) { if (!mods.includes(MODS[low])) mods.push(MODS[low]); continue; }
    if (key !== null) return null;
    key = KEYS[low] ?? (/^f([1-9]|1[0-2])$/.test(low) ? low : p.length === 1 ? low : null);
    if (key === null) return null;
  }
  return key === null && !mods.length ? null : { mods, key };
}

const enterSends = (f) => !!f && !f.mail && (f.rich || f.tag === 'textarea') && !f.sheet;
/**
 * What pressing this key does. `f` is what has the keyboard in Dex's browser, or null in another app.
 * Gives { block } with a reason, or { kind } when it needs a yes, or {}.
 */
function keyKind(k, f, { mac = false, other = false, ownFile = false } = {}) {
  const has = (m) => k.mods.includes(m);
  if (f?.secret && !['tab', 'escape'].includes(k.key)) return { block: SECRET };
  const main = has('control') || has('command');
  if (!other) {
    if (!mac && has('command')) return { block: 'The Windows key opens other apps, which are switched off for Dex.' };
    if (mac && has('command') && ['space', 'q'].includes(k.key)) return { block: 'That is switched off for Dex.' };
    if (!mac && has('control') && k.key === 'escape') return { block: 'That is switched off for Dex.' };
  }
  if (has('control') && has('alt') && k.key === 'delete') return { block: 'That is switched off for Dex.' };
  if (k.key === 'enter' && main) return { kind: 'send' };
  if (k.key === 'enter' && !has('shift') && enterSends(f)) return { kind: 'send' };
  if (k.key === 'enter' && f?.on) { const kind = clickKind(f.on); if (kind) return { kind }; }
  if (k.key === 'space' && f?.on) { const kind = labelKind(f.on.label); if (kind) return { kind }; }
  if (k.key === 'delete' || (k.key === 'backspace' && main)) {
    if (f ? !f.text && !f.sheet : !ownFile) return { kind: 'delete' };
  }
  // Gmail's own shortcuts, when nothing is being typed.
  if (f?.mail && !f.text && !k.mods.includes('control') && (k.key === '#' || (k.key === '3' && has('shift')))) return { kind: 'delete' };
  return {};
}
/** Typing text: a line break in a chat box sends it. */
const typeKind = (text, f) => (f?.secret ? { block: SECRET } : /\n/.test(text) && enterSends(f) ? { kind: 'send' } : {});
const SECRET = 'This box is for a password, code or card number. Dex never types those. Use need_sign_in.';

/** Files Dex may open: documents and pictures, never anything that runs. */
const DOCS = ['.xlsx', '.xls', '.xlsm', '.csv', '.tsv', '.ods', '.numbers', '.docx', '.doc', '.odt', '.rtf', '.txt', '.md', '.pages', '.pdf', '.pptx', '.ppt', '.odp', '.key', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.heic'];
const VIEW = ['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp'];
const ext = (p) => path.extname(p).toLowerCase();
const isDoc = (p) => DOCS.includes(ext(p));
const showInBrowser = (p) => VIEW.includes(ext(p));
/** Downloads that could run something are never kept. */
const RUNS = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|js|jse|wsf|hta|jar|lnk|url|reg|dll|app|dmg|pkg|command|sh|apk|iso|img|appx|msix)$/i;

/** `rel` inside `folder`, or null when it points outside it. */
function inside(folder, rel) {
  const full = path.resolve(folder, String(rel ?? ''));
  const back = path.relative(folder, full);
  return back && !back.startsWith('..') && !path.isAbsolute(back) ? full : null;
}

module.exports = { site, labelKind, clickKind, parseKey, keyKind, typeKind, isDoc, showInBrowser, RUNS, inside, MAIL, under };
