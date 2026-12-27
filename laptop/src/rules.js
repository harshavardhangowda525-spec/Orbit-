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
  for (const l of t.names ?? [t.label]) { const k = labelKind(l); if (k) return k; }
  // The button of a form that changes something, even when it is called "OK". Signing in and searching are fine.
  if (t.submits && !/^(sign ?in|log ?in|next|continue|search|go|find|filter|apply|show|view|साइन इन|लॉग इन|खोजें|ಸೈನ್ ಇನ್|ಲಾಗಿನ್|ಹುಡುಕಿ)\b/iu.test(String(t.label ?? '').trim())) return 'send';
  return null;
}

/** The keys Dex may press on a page. */
const KEYS = { enter: ['Enter', 13, '\r'], return: ['Enter', 13, '\r'], escape: ['Escape', 27], esc: ['Escape', 27], tab: ['Tab', 9], up: ['ArrowUp', 38], down: ['ArrowDown', 40], left: ['ArrowLeft', 37], right: ['ArrowRight', 39], pageup: ['PageUp', 33], pagedown: ['PageDown', 34], home: ['Home', 36], end: ['End', 35], backspace: ['Backspace', 8], space: ['Space', 32, ' '] };
const key = (name) => { const k = KEYS[String(name ?? '').toLowerCase().replace(/^arrow|[\s_-]/g, '')]; return k ? { key: k[0] === 'Space' ? ' ' : k[0], code: k[0], vk: k[1], text: k[2] } : null; };
/** What the key would do, where the keyboard is now: { block }, { kind } when it needs a yes, or {}. */
function keyKind(k, f) {
  if (!f) return {};
  if (f.secret && !['Tab', 'Escape'].includes(k.code)) return { block: SECRET };
  const mail = under(f.host ?? '', MAIL);
  if (k.code === 'Enter' || k.code === 'Space') {
    if (f.on) { const kind = clickKind(f.on); return kind ? { kind } : {}; }
    if (k.code === 'Space') return {};
    if (!mail && !f.search && (f.rich || f.tag === 'textarea' || f.posts)) return { kind: 'send' }; // chat boxes and forms
  }
  if (k.code === 'Backspace' && !f.text && mail) return { kind: 'delete' };
  return {};
}
const SECRET = 'This box is for a password, code or card number. Dex never types those. Use need_sign_in.';
const flat = (s) => String(s ?? '').toLowerCase().replace(/[^\p{L}\p{N}@]/gu, '');
/** What is on the page differs from what the owner said yes to: says what, or null when all of it is there. */
function differs(yes, page) {
  const on = flat(page);
  const mails = String(yes.to ?? '').match(/[^\s<>,;"']+@[^\s<>,;"']+/g);
  if (yes.kind === 'send' && !yes.to && !yes.body) return 'the owner was not shown who it goes to or what it says';
  for (const m of mails ?? (yes.to ? [yes.to] : [])) if (!on.includes(flat(m))) return `"${m}" is not on the page`;
  if (yes.subject && !on.includes(flat(yes.subject))) return 'the subject is not the same';
  if (yes.kind === 'send' && yes.body && !on.includes(flat(yes.body))) return 'the message is not the same';
  return null;
}

/** Files Dex may read. */
const DOCS = ['.xlsx', '.csv', '.tsv', '.pdf', '.docx', '.txt', '.md', '.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif'];
const isDoc = (p) => DOCS.includes(path.extname(p).toLowerCase());
/** Downloads that could run something are never kept. */
const RUNS = /\.(exe|msi|bat|cmd|com|scr|ps1|vbs|js|jse|wsf|hta|jar|lnk|url|reg|dll|app|dmg|pkg|command|sh|apk|iso|img|appx|msix)$/i;

/** `rel` inside `folder`, or null when it points outside it. */
function inside(folder, rel) {
  const full = path.resolve(folder, String(rel ?? ''));
  const back = path.relative(folder, full);
  return back && !back.startsWith('..') && !path.isAbsolute(back) ? full : null;
}

module.exports = { site, labelKind, clickKind, key, keyKind, differs, isDoc, RUNS, inside, MAIL, under, SECRET };
