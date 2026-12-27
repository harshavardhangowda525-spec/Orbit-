const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const r = require('../src/rules');

const S = { email: true, files: true, browser: true, other: false, awake: false, sites: ['google.com', 'indiamart.com'] };
const ok = (u, s = S) => r.site(u, s).ok;

test('websites: only what the owner allowed', () => {
  assert.ok(ok('https://www.google.com/search?q=x'));
  assert.ok(ok('https://seller.indiamart.com/a'));
  assert.ok(ok('https://mail.google.com/mail'));
  assert.ok(ok('https://accounts.google.com/signin'));
  assert.ok(!ok('https://notindiamart.com'));
  assert.ok(!ok('https://indiamart.com.evil.in'));
  assert.ok(!ok('https://hdfcbank.com'));
  assert.ok(!ok('file:///etc/passwd'));
  assert.ok(!ok('javascript:alert(1)'));
  assert.ok(!ok('https://google.com@evil.in/'));
  assert.ok(!ok('https://pay.google.com', { ...S, sites: ['pay.google.com', 'google.com'] }));
});
test('email switched off blocks mail even when google.com is allowed, and the other way round', () => {
  assert.ok(!ok('https://mail.google.com', { ...S, email: false }));
  assert.ok(ok('https://google.com', { ...S, email: false }));
  assert.ok(ok('https://mail.google.com', { ...S, browser: false }));
  assert.ok(!ok('https://google.com', { ...S, browser: false }));
});
test('buttons: what they would do', () => {
  for (const [l, k] of [['Send ‪(Ctrl-Enter)‬', 'send'], ['Submit', 'send'], ['भेजें', 'send'], ['ಕಳುಹಿಸಿ', 'send'], ['Delete', 'delete'], ['Move to trash', 'delete'], ['Discard draft', 'delete'], ['Pay ₹2,499', 'pay'], ['Place order', 'pay'], ['Buy now', 'pay'], ['Install', 'install'], ['Sent', null], ['Sender name', null], ['Compose', null], ['Reply', null], ['Payroll', null], ['Search', null], ['Save', null], ['Postal code', null], ['', null]]) assert.equal(r.labelKind(l), k, l);
  assert.equal(r.labelKind(`Please send the bills ${'x'.repeat(60)}`), null);
  assert.equal(r.clickKind({ label: 'OK', submits: true }), 'send');
  assert.equal(r.clickKind({ label: 'Search', submits: true }), null);
  assert.equal(r.clickKind({ label: 'Sign in', submits: true }), null);
});
test('keys: names, and what they would do', () => {
  assert.deepEqual(r.parseKey('ctrl+shift+Home'), { mods: ['control', 'shift'], key: 'home' });
  assert.deepEqual(r.parseKey('Return'), { mods: [], key: 'enter' });
  assert.deepEqual(r.parseKey('ctrl++'), { mods: ['control'], key: '+' });
  assert.deepEqual(r.parseKey('Page_Down'), { mods: [], key: 'pagedown' });
  assert.equal(r.parseKey('nonsense'), null);
  assert.equal(r.parseKey(''), null);
  const k = (c, f, o) => r.keyKind(r.parseKey(c), f, o);
  const compose = { rich: true, text: true, mail: true, tag: 'div' };
  const chat = { rich: true, text: true, tag: 'div' };
  assert.deepEqual(k('Return', compose), {});
  assert.equal(k('ctrl+Return', compose).kind, 'send');
  assert.equal(k('ctrl+Return', null).kind, 'send');
  assert.equal(k('Return', chat).kind, 'send');
  assert.deepEqual(k('shift+Return', chat), {});
  assert.deepEqual(k('Return', { tag: 'input', text: true }), {});
  assert.equal(k('Return', { tag: 'button', on: { label: 'Send' } }).kind, 'send');
  assert.equal(k('space', { tag: 'button', on: { label: 'Delete' } }).kind, 'delete');
  assert.ok(k('a', { secret: true }).block);
  assert.ok(k('super', null).block);
  assert.ok(k('super+r', null).block);
  assert.deepEqual(k('cmd+c', null, { mac: true }), {});
  assert.ok(k('cmd+space', null, { mac: true }).block);
  assert.equal(k('Delete', null).kind, 'delete');
  assert.deepEqual(k('Delete', null, { ownFile: true }), {});
  assert.deepEqual(k('Delete', chat), {});
  assert.equal(k('#', { mail: true }).kind, 'delete');
});
test('typing: never into a password, and a line break in a chat box sends', () => {
  assert.ok(r.typeKind('hunter2', { secret: true }).block);
  assert.equal(r.typeKind('hi\n', { rich: true, text: true }).kind, 'send');
  assert.deepEqual(r.typeKind('hi\n', { rich: true, text: true, mail: true }), {});
  assert.deepEqual(r.typeKind('hi\n', null), {});
});
test('files: only inside the folder, only documents', () => {
  const f = path.resolve('/home/m/Glow Studio');
  assert.equal(r.inside(f, 'Bills.xlsx'), path.join(f, 'Bills.xlsx'));
  assert.equal(r.inside(f, 'a/../b.csv'), path.join(f, 'b.csv'));
  for (const bad of ['../x.xlsx', '/etc/passwd', '', '.', '../Glow Studio 2/x']) assert.equal(r.inside(f, bad), null, bad);
  assert.ok(r.isDoc('a.XLSX'));
  for (const bad of ['a.exe', 'a.xlsx.lnk', 'a', 'a.sh']) assert.ok(!r.isDoc(bad), bad);
  assert.ok(r.RUNS.test('invoice.pdf.exe'));
});
