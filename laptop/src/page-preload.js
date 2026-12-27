'use strict';
/** Runs apart from the page's own code, in every frame of Dex's browser: says what is under the mouse and what has the keyboard. */
const { ipcRenderer } = require('electron');

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
const label = (e) => clean(e.getAttribute('aria-label') || e.getAttribute('data-tooltip') || (e.tagName === 'INPUT' ? e.value : e.innerText) || e.title || e.querySelector('[aria-label],[title],img[alt]')?.getAttribute('aria-label') || e.querySelector('[title]')?.title || e.querySelector('img[alt]')?.alt);
const BUTTON = 'button,a,summary,label,input[type=submit],input[type=button],input[type=image],[role=button],[role=link],[role=menuitem],[role=tab],[role=option],[onclick]';
function press(e) {
  const b = e?.closest?.(BUTTON);
  if (!b) return null;
  const f = b.form;
  const submits = !!f && /^(submit|image)$/i.test(b.type) && (b.formMethod || f.method) === 'post' && !f.querySelector('input[type=password],input[type=search],[role=searchbox]');
  return { label: label(b), submits };
}
function hovered(root) {
  const all = root.querySelectorAll(':hover');
  const e = all[all.length - 1];
  return e?.shadowRoot ? hovered(e.shadowRoot) ?? e : e;
}
function focused() {
  let e = document.activeElement;
  while (e?.shadowRoot?.activeElement) e = e.shadowRoot.activeElement;
  return e;
}
const SECRET = /pass(word|code|phrase)|\bpwd\b|\botp\b|one.?time|\bcvv\b|\bcvc\b|\bpin\b|card.?(number|no)|captcha|\bupi.?pin\b|verification.?code|security.?code/i;
function focus() {
  const e = focused();
  if (!e || e.tagName === 'IFRAME' || !document.hasFocus()) return null;
  const tag = e.tagName.toLowerCase();
  const typed = tag === 'input' && !/^(button|submit|checkbox|radio|file|image|range|color|reset)$/.test(e.type);
  const rich = e.isContentEditable;
  const names = [e.name, e.id, e.autocomplete, e.placeholder, e.getAttribute('aria-label'), e.labels?.[0]?.innerText].map(clean).join(' ');
  const text = typed || rich || tag === 'textarea';
  return {
    tag, rich, text, host: location.hostname, sheet: /spreadsheets/.test(location.pathname) && /(^|\.)google\.com$/.test(location.hostname),
    secret: text && (e.type === 'password' || /one-time-code|cc-(number|csc)|current-password|new-password/.test(e.autocomplete || '') || SECRET.test(names.replace(/[_-]/g, ' '))),
    on: text ? null : press(e),
  };
}
ipcRenderer.on('dex:ask', (_e, id) => {
  let out = null;
  try {
    const e = hovered(document);
    out = { under: e && e.tagName !== 'IFRAME' ? { ...(press(e) ?? {}), file: e.closest('input[type=file]') !== null } : null, focus: focus() };
  } catch { /* a page being replaced */ }
  ipcRenderer.send('dex:told', id, out);
});
