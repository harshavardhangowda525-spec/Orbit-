const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Update } = require('../src/update');

const make = (free) => {
  const updater = Object.assign(new EventEmitter(), { runs: [], quitAndInstall(...a) { this.runs.push(a); } });
  let kept = null, now = 1e12;
  const s = { updater, free, pass: (ms) => { now += ms; } };
  s.u = new Update({ updater, free: () => s.free, install: () => s.u.apply(true), last: (x) => (x ? (kept = x) : kept), clock: () => now });
  return s;
};

test('a new version waits until nothing of Dex is open', () => {
  const s = make(false);
  assert.equal(s.u.look(), false);
  s.updater.emit('update-downloaded', { version: '2.0.0' });
  assert.deepEqual(s.updater.runs, []);
  s.free = true;
  s.u.look();
  assert.deepEqual(s.updater.runs, [[true, true]]); // unseen, and opens again
  assert.equal(s.updater.autoInstallOnAppQuit, false);
});
test('a version that does not go in is not tried in a loop; no internet is fine', () => {
  const s = make(true);
  s.updater.emit('error', new Error('offline'));
  for (let i = 0; i < 3; i++) s.updater.emit('update-downloaded', { version: '2.0.0' });
  assert.equal(s.updater.runs.length, 1);
  s.pass(25 * 3_600_000);
  s.u.look();
  assert.equal(s.updater.runs.length, 2);
  s.updater.emit('update-downloaded', { version: '2.0.1' }); // a newer one is
  assert.equal(s.updater.runs.length, 3);
});
