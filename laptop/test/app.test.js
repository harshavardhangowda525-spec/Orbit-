/**
 * The real app against a stand-in for Orbit and a practice website.
 * xvfb-run -a -s "-screen 0 1280x800x24" node --test test/app.test.js   (SHOTS=<folder> keeps pictures)
 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(80)) { const v = await fn(); if (v) return v; } throw new Error(`never happened: ${what}`); };

const sent = [];
const PAGES = {
  '/': `<title>Shop desk</title><h1>Orders</h1><a href="/compose">Write a mail</a> <a href="https://evil.test/">Elsewhere</a>
    <table><tr><th>Bill</th><th>Amount</th></tr><tr><td>Lakme</td><td>4,250</td></tr></table>
    <a href="/bill.csv" download>Download bill</a> <a href="/bad.exe" download>Get tool</a> <a href="/signin">Bank</a> <a href="/chat">Chat</a> <div hidden>secret words</div><iframe src="/inner" width=300 height=80></iframe>`,
  '/inner': '<button onclick="this.textContent=\'Inner done\'">Inner</button>',
  '/compose': `<title>Compose</title><form method=post action="/send"><label for=to>To</label><input id=to name=to><label for=s>Subject</label><input id=s name=subject>
    <div contenteditable id=b aria-label="Message Body" style="border:1px solid;min-height:60px"></div><input type=hidden name=body><input type=file id=f name=f style="display:none"><button type=button onclick="f.click()">Attach</button><span id=fn></span>
    <select aria-label="Month"><option>November<option>December</select><button onclick="this.form.body.value=b.innerText">Send</button><button type=button onclick="if(confirm('Discard this draft?'))document.title='gone'">Close</button></form><script>f.onchange=()=>fn.textContent='has '+f.files[0].name</script>`,
  '/mailbox': `<title>Inbox</title><button onclick="d.hidden=false">Compose</button> <button onclick="r.hidden=false">Reply</button>${Array.from({ length: 400 }, (_, i) => `<p>Customer ${i} wrote about order ${i}</p>`).join('')}
    <div id=r hidden><textarea aria-label="Your reply"></textarea></div><div id=d hidden role=dialog aria-label="New Message" style="position:fixed;bottom:0;right:0;background:#fff"><input aria-label="To recipients"><textarea aria-label="Message Body"></textarea></div>`,
  '/gmail': `<title>New message</title><input type=search role=combobox name=q aria-label="Search"><div role=dialog><span id=chips></span><input role=combobox aria-label="To recipients" id=t oninput="if(t.value.endsWith(',')){chips.innerHTML+='<span email='+t.value.slice(0,-1)+'>'+t.value.slice(0,-1)+'</span>';t.value=''}"><input name=subjectbox aria-label="Subject" oninput="window.keys=(window.keys||0)+1">
    <div contenteditable=true role=textbox aria-label="Message Body" style="min-height:120px;border:1px solid"><div>-- My clinic</div></div></div>`,
  '/other-mail': '<title>Filled in</title><p>Another look',
  '/signin': '<title>Bank</title><form method=post action="/in"><label>Customer ID<input name=u></label><label>Password<input type=password name=p></label><button>Sign in</button></form>',
  '/chat': `<title>Chat</title><div id=log></div><div contenteditable role=textbox aria-label="Type a message" id=c style="border:1px solid;min-height:30px" onkeydown="if(event.key==='Enter'){event.preventDefault();fetch('/chatted',{method:'POST',body:c.innerText});log.textContent+=c.innerText;c.textContent=''}"></div>`,
};
/** The practice website. */
const site = http.createServer(async (q, r) => {
  let body = ''; for await (const c of q) body += c;
  if (q.method === 'POST') { sent.push({ to: q.url, body: decodeURIComponent(body.replace(/\+/g, ' ')) }); r.setHeader('content-type', 'text/html'); return r.end('<title>Sent</title><p>Message sent'); }
  if (q.url === '/bill.csv') { r.setHeader('content-disposition', 'attachment; filename="bill.csv"'); return r.end('Lakme,4250\n'); }
  if (q.url === '/bad.exe') { r.setHeader('content-disposition', 'attachment; filename="bad.exe"'); return r.end('MZ'); }
  r.setHeader('content-type', 'text/html; charset=utf-8');
  r.end(PAGES[q.url.split('?')[0]] ?? '<p>nothing');
});

/** Stands in for Orbit's server: hands out the actions the test gives it. */
const orbit = {
  job: null, accepted: false, acts: [], bodies: [], script: [], approved: false, gone: false, claude: [], think: null, own: false, settings: { email: true, files: true, browser: true, other: false, awake: false, sites: ['shop.test'] },
};
const server = http.createServer(async (q, r) => {
  let body = ''; for await (const c of q) body += c;
  const b = JSON.parse(body || '{}');
  const say = (x, s = 200) => { r.statusCode = s; r.setHeader('content-type', 'application/json'); r.end(JSON.stringify(x)); };
  const j = orbit.job;
  if (q.url === '/dex/pair/start') { orbit.pair = b; return say({ code: 'KTM482', secret: 'x'.repeat(43), url: 'https://o.test', expiresAt: new Date(Date.now() + 600_000), qrSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 2 2"><path d="M0 0h1v1H0zM1 1h1v1H1z"/></svg>' }); }
  if (q.url === '/dex/pair/poll') return say(orbit.approved ? { status: 'approved', key: 'the-key' } : { status: 'pending' });
  if (q.headers.authorization !== 'Laptop the-key' || orbit.gone) return say({ error: { code: 'laptop_gone' } }, 401);
  if (q.url === '/dex/app/state') {
    orbit.accepted ||= !!b.accept; orbit.folder = b.folder ?? orbit.folder;
    return say({ name: 'L', business: 'Glow Studio', person: 'Meera', accepted: orbit.accepted, settings: orbit.settings, claude: orbit.own, job: j && orbit.accepted ? { id: j.id, title: 'Test job', status: j.status, seq: j.seq, doing: { t: 'Bill 3 of 3' }, pending: null } : null });
  }
  if (q.url === '/dex/app/bye') { orbit.bye = b; return say({ ok: true }); }
  if (b.claude) orbit.claude.push({ ...b.claude, answer: b.answer });
  if (q.url.endsWith('/act')) {
    orbit.acts.push(b.do);
    if (j) j.status = { pause: 'paused', resume: 'running', signed_in: 'running', skip_sign_in: 'running', stop: 'stopped' }[b.do];
    if (b.do === 'stop') orbit.job = null;
    return say({ ok: true });
  }
  if (!j) return say({ status: 'stopped', seq: b.seq, settings: orbit.settings, actions: [], grants: [] });
  if (b.open) orbit.opens?.push(b.open);
  if (b.results) { orbit.bodies.push(b); j.seq++; j.open = null; }
  const status = () => ({ seq: j.seq, settings: orbit.settings, actions: [], grants: [], status: j.status });
  if (['paused', 'asking', 'signin'].includes(j.status)) return say(status());
  if (j.open) return say(j.open);
  if (b.answer) orbit.think = null;
  if (orbit.think) return say({ ...status(), status: 'thinking', wait: 0, think: orbit.think });
  const next = orbit.script.shift();
  if (!next) { await sleep(50); return say({ ...status(), status: 'thinking', wait: 100 }); }
  if (next.status) { j.status = next.status; if (next.status === 'done') orbit.job = null; return say(status()); }
  j.status = 'running';
  j.open = { ...status(), grants: next.grants ?? [], actions: next.do.map(([name, input], i) => ({ id: `a${j.seq}-${i}`, name, input: input ?? {} })) };
  say(j.open);
});

let app, home, docs, folder;
const start = async () => {
  app = await _electron.launch({
    executablePath: require('electron'), args: [path.join(__dirname, '..'), '--no-sandbox', '--host-resolver-rules=MAP shop.test 127.0.0.1:5055, MAP evil.test 127.0.0.1:5055', '--password-store=basic', '--lang=en'],
    env: { ...process.env, PATH: `${path.join(home, 'bin')}${path.delimiter}${process.env.PATH ?? process.env.Path}`, ORBIT_API: 'http://127.0.0.1:5056', ORBIT_HOME: home, XDG_DOCUMENTS_DIR: docs },
  });
  app.on('window', (w) => w.on('dialog', () => undefined)); // the app answers these itself
  if (process.env.LOUD) app.process().stderr.on('data', (d) => process.stderr.write(d));
};
const win = (part) => until(() => app.windows().find((w) => w.url().includes(part)), part);
/** Gives the laptop these actions, and waits for what it reports. */
async function go(todo, grants) {
  const n = orbit.bodies.length;
  orbit.job ??= { id: `job-${Date.now()}`, status: 'queued', seq: 0 };
  orbit.script.push({ do: todo, grants });
  const b = await until(() => orbit.bodies[n], JSON.stringify(todo), 40000);
  return b;
}
const text = (b) => b.results.at(-1).text;
const num = (t, re) => { const l = t.split('\n').find((x) => re.test(x)); assert.ok(l, `${re} in:\n${t}`); const at = [...l.matchAll(/\[(\d+)\] ([^[]*)/g)].find((m) => re.test(m[2])) ?? l.match(/\[(\d+)\]/); return +at[1]; };
let shots = 0;
const snap = async (w, name) => { if (process.env.SHOTS) await w.screenshot({ path: path.join(process.env.SHOTS, `${++shots}-${name}.png`) }); };
const screen = (name) => { if (process.env.SHOTS && process.platform === 'linux') require('node:child_process').spawnSync('import', ['-window', 'root', path.join(process.env.SHOTS, `${++shots}-${name}.png`)]); };

before(async () => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-home-'));
  docs = path.join(home, 'Documents'); fs.mkdirSync(docs);
  // Stands in for the owner's own Claude: signed in, and says back what it was given.
  const bin = path.join(home, 'bin'); fs.mkdirSync(bin);
  const js = `#!/usr/bin/env node
const a = process.argv.slice(2);
if (a[0] === 'auth') { console.log(JSON.stringify({ loggedIn: !require('fs').existsSync(__dirname + '/out') })); process.exit(0); }
let n = 0;
require('readline').createInterface({ input: process.stdin }).on('line', (l) => {
  const c = JSON.parse(l).message.content;
  if (/LIMIT/.test(l)) return console.log(JSON.stringify({ type: 'result', is_error: true, result: "You've hit your limit" }));
  if (/CRASH/.test(l) && !n) process.exit(1);
  console.log(JSON.stringify({ type: 'system' }));
  console.log(JSON.stringify({ type: 'result', is_error: false, result: JSON.stringify({ n: ++n, key: process.env.ANTHROPIC_API_KEY ?? null, a, kinds: c.map((x) => x.type), first: c[0].text }) }));
}).on('close', () => process.exit(0));`;
  if (process.platform === 'win32') { fs.writeFileSync(path.join(bin, 'claude.js'), js.slice(js.indexOf('\n') + 1)); fs.writeFileSync(path.join(bin, 'claude.cmd'), '@ECHO off\r\n"%_prog%"  "%dp0%\\claude.js" %*\r\n'); }
  else fs.writeFileSync(path.join(bin, 'claude'), js, { mode: 0o755 });
  await new Promise((r) => site.listen(5055, '127.0.0.1', r));
  await new Promise((r) => server.listen(5056, '127.0.0.1', r));
  await start();
});
after(async () => { await app?.close().catch(() => undefined); site.closeAllConnections(); server.closeAllConnections(); site.close(); server.close(); });

test('pairs, asks on this laptop too, and only then is ready', async () => {
  const p = await win('panel.html');
  await until(async () => (await p.textContent('#code')) === 'KTM 482', 'the code');
  assert.equal(orbit.pair.machine.length, 64);
  await snap(p, 'pair');
  orbit.approved = true;
  await p.waitForSelector('#ask_sub:visible');
  await until(async () => (await p.textContent('#ask_sub')).startsWith('Meera from Glow Studio'), 'who asks');
  await snap(p, 'ask');
  assert.equal(orbit.accepted, false);
  await p.click('#yes');
  await until(() => orbit.accepted, 'accepted');
  await until(async () => (await p.textContent('#state')) === 'Dex is ready', 'ready');
  await snap(p, 'home');
  const disk = JSON.parse(fs.readFileSync(path.join(home, 'orbit.json')));
  folder = disk.folder;
  assert.equal(path.basename(folder), 'Glow Studio');
  assert.ok(!JSON.stringify(disk).includes('the-key'));
});

test('reads a page, and stays on the allowed websites', async () => {
  const b = await go([['open_site', { url: 'http://shop.test/' }]]);
  const t = text(b);
  assert.match(t, /Page: Shop desk/);
  assert.match(t, /Lakme \| 4,250/);
  assert.doesNotMatch(t, /secret words/);
  assert.match(t, /\[\d+\] button "Inner"/);
  assert.ok(b.shot.startsWith('/9j/'));
  if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, 'phone.jpg'), Buffer.from(b.shot, 'base64'));
  screen('working');
  assert.match(text(await go([['press', { n: num(t, /link "Elsewhere"/) }]])), /evil\.test.*not opened/);
  assert.match(text(await go([['open_site', { url: 'evil.test' }]])), /not allowed/);
  const back = text(await go([['look', {}]]));
  assert.match(back, /Shop desk/);
  assert.match(text(await go([['press', { n: num(back, /button "Inner"/) }]])), /Inner done/);
  assert.match(text(await go([['look', { find: 'lakme' }]])), /Lakme/);
});

test('downloads into the folder, but nothing that runs; reads and changes a sheet', async () => {
  const t = text(await go([['look', {}]]));
  assert.match(text(await go([['press', { n: num(t, /Download bill/) }]])), /Downloaded to the folder: bill\.csv/);
  assert.match(text(await go([['press', { n: num(t, /Get tool/) }]])), /was not downloaded/);
  assert.match(text(await go([['list_files']])), /bill\.csv/);
  assert.match(text(await go([['read_file', { path: 'bill.csv' }]])), /A: Lakme \| B: 4250/);
  const b = await go([['edit_sheet', { path: 'Bills.xlsx', rows: [['Supplier', 'Amount'], ['Lakme', '4,250'], ['Sharma Beauty Supplies', '5,900']] }]]);
  assert.match(text(b), /row 3 added/);
  if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, 'phone-sheet.jpg'), Buffer.from(b.shot, 'base64'));
  screen('sheet');
  assert.ok((await go([['_file', { path: 'Bills.xlsx' }]])).results[0].file.data.length > 1000);
});

test('a photo and a scan become pictures', async () => {
  fs.copyFileSync(path.join(__dirname, '..', 'build', 'icon.png'), path.join(folder, 'photo.png'));
  assert.ok((await go([['read_file', { path: 'photo.png' }]])).results[0].image.startsWith('/9j/'));
});

test('writes a mail; sending waits for a yes, and for exactly what was shown', async () => {
  let t = text(await go([['open_site', { url: 'http://shop.test/compose' }]]));
  t = text(await go([['fill', { n: num(t, /box "To"/), text: 'anil@sharma.in' }], ['fill', { n: num(t, /box "Subject"/), text: 'Bills' }], ['fill', { n: num(t, /Message Body/), text: 'Dear Anil,\nthe sheet is attached.' }], ['fill', { n: num(t, /list "Month"/), text: 'december' }]]));
  assert.match(t, /box "To" = "anil@sharma\.in"/);
  assert.match(t, /Message Body" = "Dear Anil, the sheet is attached\."/);
  assert.match(t, /list "Month" = "December"/);
  assert.match(text(await go([['press', { n: num(t, /button "Attach"/) }]])), /asking for a file/);
  assert.match(text(await go([['attach_file', { path: 'Bills.xlsx' }]])), /has Bills\.xlsx/);
  // "Discard?" is answered No without a yes.
  assert.match(text(await go([['press', { n: num(t, /button "Close"/) }]])), /answered Cancel/);
  const send = [['press', { n: num(t, /button "Send"/) }]];
  assert.match(text(await go(send)), /needs a fresh yes/);
  const yes = { kind: 'send', to: 'anil@sharma.in', subject: 'Bills', body: 'Dear Anil, the sheet is attached.' };
  assert.match(text(await go(send, [{ ...yes, body: 'Something else' }])), /not what the owner said yes to/);
  assert.equal(sent.length, 0);
  assert.match(text(await go(send, [yes])), /Message sent/);
  assert.equal(sent.length, 1);
  assert.match(sent[0].body, /anil@sharma\.in/);
});

test('a new email is typed where the owner can see it, and Dex says so', async () => {
  const url = (p) => `http://shop.test${p}?view=cm&to=anil%40sharma.in&su=Hi&body=Hello%20Anil%2C%0AWe%20are%20open.`;
  const mail = { to: 'anil@sharma.in', subject: 'Hi there', body: 'Hello Anil,\nWe are open from nine to seven, every day of the week.' };
  const done = go([['write_email', { ...mail, url: url('/gmail') }]]);
  const f = await win('frame.html');
  await until(async () => (await f.textContent('#me').catch(() => '')) === 'Dex is typing', 'typing on the pointer');
  const at = () => f.evaluate(() => document.getElementById('cur').style.transform);
  await until(async () => /Hello/.test(await (await win('/gmail')).innerText('[role=textbox]')), 'the message');
  const one = await at(); await sleep(500);
  assert.notEqual(await at(), one); // it moves along with the words
  screen('typing');
  const t = text(await done);
  assert.match(t, /Nothing is sent/);
  const w = await win('/gmail');
  assert.equal(await w.evaluate(() => window.keys), 8); // one letter at a time
  assert.match(await w.innerText('[role=textbox]'), /^Hello Anil,\s+We are open from nine to seven, every day of the week\.\s*-- My clinic/);
  assert.equal(await w.innerText('#chips'), 'anil@sharma.in');
  // A page that looks different: already filled in, as before.
  assert.match(text(await go([['write_email', { ...mail, url: url('/other-mail') }]])), /already filled in/);
  assert.match((await win('/other-mail')).url(), /su=Hi/);
});

test('sees what opened at the end of a long page', async () => {
  const t = text(await go([['open_site', { url: 'http://shop.test/mailbox' }]]));
  assert.match(t, /part 1 of/);
  assert.doesNotMatch(t, /To recipients|Your reply/);
  const reply = text(await go([['press', { n: num(t, /button "Reply"/) }]]));
  assert.match(reply, /New on the page:\n\[\d+\] box "Your reply"/);
  const mail = text(await go([['press', { n: num(reply, /button "Compose"/) }]]));
  assert.match(mail, /part 1 of \d+\n\[\d+\] box "To recipients"/);
  assert.match(text(await go([['fill', { n: num(mail, /box "To rec/), text: 'late@sharma.in' }], ['fill', { n: num(mail, /Message Body/), text: 'Hi' }]])), /To recipients" = "late@sharma\.in"[\s\S]*Body" = "Hi"/);
  const find = text(await go([['look', { find: 'To' }]]));
  assert.match(find, /To recipients/);
  assert.doesNotMatch(find, /Customer 50 /);
});

test('Enter in a chat is a send', async () => {
  let t = text(await go([['open_site', { url: 'http://shop.test/chat' }]]));
  t = text(await go([['fill', { n: num(t, /Type a message/), text: 'Hello' }], ['key', { name: 'Enter' }]]));
  assert.match(t, /needs a fresh yes/);
  await go([['key', { name: 'Enter' }]], [{ kind: 'send', to: '', body: 'Hello' }]);
  await until(() => sent.some((s) => s.body === 'Hello'), 'the chat message');
});

test('never types a password; the owner signs in unseen, then Dex goes on', async () => {
  const t = text(await go([['open_site', { url: 'http://shop.test/signin' }]]));
  assert.match(t, /box "Password" \(password\) = "\(private\)"/);
  assert.match(text(await go([['fill', { n: num(t, /box "Password"/), text: 'hunter2' }]])), /never types those/);
  orbit.script.push({ status: 'signin' });
  const c = await win('card.html');
  await until(async () => (await c.textContent('#h')) === 'Your turn: please sign in', 'the sign-in card');
  await sleep(400);
  await snap(c, 'signin');
  screen('signin');
  const n = orbit.bodies.length;
  const w = await win('shop.test/signin');
  await w.click('input[name=u]'); // the owner's hand here is no "pause"
  await sleep(300);
  assert.deepEqual(orbit.acts, []);
  assert.equal(orbit.bodies.length, n);
  await c.click('[data-do=signed_in]');
  await until(() => orbit.acts.includes('signed_in'), 'signed in');
  await go([['look', {}]]);
});

test("the owner's click in Dex's window pauses; carry on and stop work", async () => {
  orbit.acts.length = 0;
  const w = await win('shop.test/signin');
  await sleep(300);
  await w.click('input[name=u]');
  await until(() => orbit.acts.includes('pause'), 'pause');
  const c = await win('card.html');
  await until(async () => (await c.textContent('#h')) === 'You took over', 'the card');
  await sleep(300);
  await snap(c, 'paused');
  screen('paused');
  await c.click('[data-do=resume]');
  await until(() => orbit.acts.includes('resume'), 'resume');
  assert.match(text(await go([['look', {}]])), /Bank/);
  await w.click('input[name=u]');
  const c2 = await until(() => app.windows().find((x) => x.url().includes('card.html') && !x.isClosed()), 'card');
  await c2.click('[data-do=stop]');
  await until(() => orbit.acts.includes('stop'), 'stop');
  await sleep(800);
  assert.ok(!w.isClosed(), 'what Dex opened stays for the owner to see');
  // Nothing is running: the window is simply theirs.
  orbit.acts.length = 0;
  await w.click('input[name=u]');
  await sleep(300);
  assert.deepEqual(orbit.acts, []);
});

test('the next job goes on from what the last one left open', async () => {
  const t = text(await go([['open_site', { url: 'http://shop.test/compose' }]]));
  await go([['fill', { n: num(t, /box "To"/), text: 'late@sharma.in' }], ['fill', { n: num(t, /Message Body/), text: 'A draft.' }]]);
  orbit.script.push({ status: 'done' });
  await until(() => !orbit.job, 'done');
  await sleep(500);
  const w = await win('shop.test/compose');
  // Between jobs the page's own questions are the owner's to answer.
  assert.equal(await w.inputValue('#to'), 'late@sharma.in');
  orbit.opens = [];
  const again = text(await go([['look', {}]]));
  assert.deepEqual(orbit.opens, ['shop.test']);
  assert.match(again, /late@sharma\.in/);
  assert.match(text(await go([['press', { n: num(again, /button "Send"/) }]], [{ kind: 'send', to: 'late@sharma.in', body: 'A draft.' }])), /Message sent/);
  assert.match(sent.at(-1).body, /late@sharma/);
  orbit.script.push({ status: 'done' });
  await until(() => !orbit.job, 'done');
});

test("thinks with the owner's own Claude, only when Orbit has set that up", async () => {
  assert.equal(orbit.claude.length, 0); // never looked for otherwise
  if (orbit.job) { orbit.script.push({ status: 'done' }); await until(() => !orbit.job, 'done'); }
  orbit.own = true;
  await sleep(11_000); // the next check-in tells the laptop
  const ask = async (turn, after, words) => {
    const n = orbit.claude.filter((x) => x.answer).length;
    orbit.think = { turn, after, system: 'the rules', model: 'sonnet', effort: 'low', content: [{ type: 'text', text: words }] };
    orbit.job ??= { id: `job-${Date.now()}`, status: 'queued', seq: 0 };
    return (await until(() => orbit.claude.filter((x) => x.answer)[n], words, 30000)).answer;
  };
  const one = JSON.parse((await ask(1, 0, 'the job')).text);
  assert.equal(one.first, 'the job');
  assert.equal(one.key, null);
  assert.equal(one.a[one.a.indexOf('--tools') + 1], ''); // no tools of its own
  assert.equal(orbit.claude[0].state, 'ready');
  await go([['open_site', { url: 'http://shop.test/' }]]);
  const two = JSON.parse((await ask(3, 1, 'the page')).text);
  assert.equal(two.n, 2); // the same Claude, still in the picture
  assert.deepEqual(two.kinds, ['text', 'text', 'image']);
  assert.equal(orbit.claude.at(-1).have, 3);
  assert.deepEqual((await ask(5, 3, 'LIMIT')).error, 'limit');
  assert.equal((await ask(5, 0, 'CRASH')).error, 'failed'); // tried again, then said so
  orbit.script.push({ status: 'done' });
  await until(() => !orbit.job, 'done');
  orbit.own = false;
});

test('remembers after a restart; disconnecting forgets everything', async () => {
  await app.close();
  await start();
  const p = await win('panel.html');
  await until(async () => (await p.textContent('#state')) === 'Dex is ready', 'ready again');
  orbit.approved = false;
  orbit.gone = true;
  orbit.job = { id: 'x', status: 'queued', seq: 0 };
  await until(async () => (await p.textContent('#code')) === 'KTM 482' && (await p.isVisible('#code')), 'pairing again', 20000);
  assert.match(await p.textContent('#only'), /not connected any more/);
  assert.ok(!JSON.parse(fs.readFileSync(path.join(home, 'orbit.json'))).key);
});
