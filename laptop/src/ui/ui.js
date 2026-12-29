'use strict';
/** Fills whichever window this is from what the app says. */
const $ = (id) => document.getElementById(id);
const put = (id, s) => { const e = $(id); if (e) e.textContent = s ?? ''; };
const fill = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');
let words = {}, clicked = 0;
window.orbit.on((s) => {
  if (s.at) { const c = $('cur'); if (c) { c.hidden = false; c.style.transform = `translate(${s.at.x * innerWidth - 4}px, ${s.at.y * innerHeight - 3}px)`;
    const d = s.at.doing;
    put('me', d && words[d] ? words[d] : 'Dex');
    c.classList.toggle('busy', !!(d && words[d]));
    c.classList.toggle('idle', d === 'thinking');
    if (d === 'press') { clearTimeout(clicked); c.classList.remove('press'); void c.offsetWidth; c.classList.add('press'); clicked = setTimeout(() => c.classList.remove('press'), 500); }
  } return; }
  const t = (words = s.text);
  document.documentElement.lang = s.lang;
  for (const e of document.querySelectorAll('[data-t]')) e.textContent = t[e.dataset.t];
  for (const e of document.querySelectorAll('[data-on]')) e.hidden = e.dataset.on !== s.view;
  if ($('qr')) {
    // Orbit's own picture of the code, shown as an image so nothing in it can run.
    $('qr').innerHTML = '';
    if (s.qr) { const i = new Image(250, 250); i.alt = ''; i.src = `data:image/svg+xml;utf8,${encodeURIComponent(s.qr)}`; $('qr').append(i); }
    put('code', s.code ? `${s.code.slice(0, 3)} ${s.code.slice(3)}` : '');
    put('only', s.offline ? t.offline : s.why ? t[s.why] : t.only);
    put('ask_sub', fill(t.ask_sub, s));
    put('folder', s.folder); put('folder2', s.folder);
    put('state', s.job ? (s.job.status === 'paused' ? t.paused : ['asking', 'signin'].includes(s.job.status) ? t.waiting : t.working) : t.ready);
    put('state_sub', s.offline ? t.offline : s.job ? s.job.title : t.ready_sub);
    $('jobstop').hidden = !s.job; $('sure').hidden = !s.sure; $('cut').hidden = !!s.sure;
  }
  if ($('h')) {
    put('h', s.view === 'signin' ? t.sign : s.hand ? t.moved_hand : t.moved);
    put('p', s.view === 'signin' ? t.sign_sub : s.job?.doing?.t ? fill(t.moved_sub, { doing: s.job.doing.t }) : t.moved_plain);
    document.fonts.ready.then(() => window.orbit.size(Math.ceil(document.querySelector('.card').getBoundingClientRect().height) + 48));
  }
  if ($('grid')) {
    put('name', s.sheet.name);
    const g = $('grid');
    g.replaceChildren(...s.sheet.rows.map((r) => { const tr = document.createElement('tr'); if (r.on) tr.className = 'on'; for (let i = 0; i < s.sheet.cols; i++) { const td = document.createElement('td'); td.textContent = r.cells[i] ?? ''; tr.append(td); } return tr; }));
    g.querySelector('tr.on:last-of-type, tr.on')?.scrollIntoView({ block: 'center' });
  }
  if ($('pill')) put('pill', s.job?.status === 'asking' ? t.esc_wait : t.esc);
});
document.addEventListener('click', (e) => { const b = e.target.closest('[data-do]'); if (b) window.orbit.do(b.dataset.do); });
window.orbit.hello();
