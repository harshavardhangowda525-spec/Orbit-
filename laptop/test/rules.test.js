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
test('keys: what they would do', () => {
  const k = (n, f) => r.keyKind(r.key(n), f);
  assert.equal(r.key('Page_Down').code, 'PageDown');
  assert.equal(r.key('ArrowUp').code, 'ArrowUp');
  for (const bad of ['F5', 'ctrl+Enter', 'a', '', null]) assert.equal(r.key(bad), null);
  const chat = { rich: true, text: true, tag: 'div', host: 'web.whatsapp.com' };
  assert.equal(k('Enter', chat).kind, 'send');
  assert.deepEqual(k('Enter', { ...chat, host: 'mail.google.com' }), {});
  assert.deepEqual(k('Enter', { tag: 'input', text: true, host: 'google.com' }), {});
  assert.deepEqual(k('Enter', { tag: 'input', text: true, posts: true, search: true, host: 'x.in' }), {});
  assert.equal(k('Enter', { tag: 'input', text: true, posts: true, host: 'x.in' }).kind, 'send');
  assert.equal(k('Enter', { tag: 'button', on: { label: 'Send' } }).kind, 'send');
  assert.equal(k('Space', { tag: 'button', on: { label: 'x', names: ['x', 'Delete'] } }).kind, 'delete');
  assert.ok(k('Enter', { secret: true, text: true }).block);
  assert.deepEqual(k('Tab', { secret: true, text: true }), {});
});
test('a yes is only good for what the owner saw', () => {
  const page = 'To Anil Sharma anil@sharma.in\nSubject Bills\nDear Anil,\n  the sheet is attached.\nThanks';
  const yes = { kind: 'send', to: 'anil@sharma.in', subject: 'Bills', body: 'Dear Anil, the sheet is attached. Thanks' };
  assert.equal(r.differs(yes, page), null);
  assert.match(r.differs({ ...yes, to: 'x@evil.in' }, page), /x@evil.in/);
  assert.match(r.differs({ ...yes, body: 'Dear Anil, no sheet this time' }, page), /message/);
  assert.match(r.differs({ ...yes, subject: 'Invoices' }, page), /subject/);
  assert.ok(r.differs({ kind: 'send' }, page));
  assert.equal(r.differs({ kind: 'send', to: 'अनिल', body: 'नमस्ते जी' }, 'अनिल\nनमस्ते  जी'), null);
});
test('files: only inside the folder, only documents', () => {
  const f = path.resolve('/home/m/Glow Studio');
  assert.equal(r.inside(f, 'Bills.xlsx'), path.join(f, 'Bills.xlsx'));
  assert.equal(r.inside(f, 'a/../b.csv'), path.join(f, 'b.csv'));
  for (const bad of ['../x.xlsx', '/etc/passwd', '', '.', '../Glow Studio 2/x']) assert.equal(r.inside(f, bad), null, bad);
  assert.ok(r.isDoc('a.XLSX'));
  for (const bad of ['a.exe', 'a.xlsx.lnk', 'a', 'a.sh', 'a.xlsm']) assert.ok(!r.isDoc(bad), bad);
  assert.ok(r.RUNS.test('invoice.pdf.exe'));
});
