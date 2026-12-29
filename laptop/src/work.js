'use strict';
/** One job at a time: ask Orbit what to do next, do it, say what happened. */
const { sleep } = require('./hands');

class Work {
  /** `post(path, body)` with this laptop's key; `show(state)` updates the cards on the screen. */
  /** `claude()` gives the owner's own Claude when Orbit has set this laptop up for it. */
  constructor({ post, hands, files, browser, sheet, show, claude }) {
    Object.assign(this, { post, hands, files, browser, sheet, show, claude });
    hands.stop = () => !this.job || this.halted;
    browser.onOwner = (how) => { if (this.running && !this.halted) void this.act(how === 'escape' ? 'stop' : 'pause', 'hand'); };
    this.job = null;
    this.said = []; // what the owner said yes to, each good for one press
    this.kept = null; // results Orbit has not confirmed yet
    this.known = new Set(); // jobs this run of the app has worked on
  }
  yes(kind) { return this.said.findLast((g) => g.kind === kind) ?? null; }
  /** Uses it up. */
  allow(kind) { const g = this.yes(kind); if (g) this.said.splice(this.said.indexOf(g), 1); return !!g; }

  /** What the last check-in said about the job. Starts, or lets go. */
  async heard(job) {
    if (!job) { if (this.job) this.end(); return; }
    if (this.job?.id !== job.id) {
      this.end();
      this.sheet.close(); // the last job's
      this.job = { ...job };
      this.fresh = job.status === 'queued';
      this.browser.raise();
      // Work was under way before this app started: what became of the last actions is not known.
      this.lost = !this.known.has(job.id) && job.status !== 'queued';
      this.known.add(job.id);
    }
    if (this.running) return; // the loop below hears for itself
    this.job.doing = job.doing;
    this.job.pending = job.pending;
    this.set(job.status);
    if (['queued', 'running'].includes(job.status)) void this.loop();
  }
  set(status) {
    if (!this.job) return;
    this.job.status = status;
    if (['paused', 'signin'].includes(status)) this.said = [];
    if (status !== 'paused') this.job.hand = false;
    this.browser.work(!['paused', 'signin'].includes(status));
    this.show(this.job);
  }
  end() {
    const had = !!this.job;
    this.job = null;
    this.kept = null;
    this.said = [];
    this.view = null;
    this.claude?.()?.close();
    // What Dex opened stays, for the owner to see and for a job that goes on from here.
    if (had) { this.browser.rest(); this.files.end(); this.hands.spot = null; }
    this.show(null);
  }

  /** From a button here, Esc, or the owner's click in Dex's window. The laptop stops first and tells Orbit after. */
  async act(what, by) {
    const job = this.job;
    if (!job) return;
    if (what === 'pause' || what === 'stop') this.halted = true;
    if (what === 'stop') this.end();
    else if (what === 'pause') { job.hand = by === 'hand'; this.set('paused'); }
    for (let i = 0; i < 5; i++) {
      try {
        await this.post(`/dex/app/jobs/${job.id}/act`, { do: what });
        if (this.job?.id === job.id && what !== 'pause') { while (this.running) await sleep(100); this.set('running'); void this.loop(); }
        return;
      } catch (e) {
        if (e.status) return;
        await sleep(1500 * (i + 1));
      }
    }
  }

  async loop() {
    if (this.running) return;
    this.running = true;
    this.halted = false;
    const job = this.job;
    const mine = () => this.job === job && !this.halted;
    let misses = 0;
    const own = this.claude?.() ?? null;
    const state = own ? await own.state() : null;
    try {
      let send = this.kept ?? { seq: job.seq, ...(this.lost ? { lost: true } : {}), ...(this.fresh && this.browser.page() ? { open: this.browser.page() } : {}) };
      this.lost = this.fresh = false;
      while (mine()) {
        let r;
        try {
          r = await this.post(`/dex/app/jobs/${job.id}/step`, { ...send, types: true, ...(own ? { claude: { state, have: own.have } } : {}) }, 150_000);
          misses = 0;
        } catch (e) {
          if (e.status && e.status < 500 && e.status !== 429) throw e;
          if (++misses > 40) return;
          await sleep(Math.min(15_000, 1000 * misses));
          continue;
        }
        this.kept = null;
        job.seq = r.seq;
        if (!mine()) return;
        for (const g of r.grants ?? []) this.said = [...this.said.filter((x) => x.kind !== g.kind), g]; // a newer yes replaces the old one
        this.onSettings?.(r.settings);
        if (r.think || r.status === 'thinking') this.hands.say('thinking');
        if (r.think && own) {
          const answer = await own.think(r.think, this.view);
          this.view = null;
          send = { seq: r.seq, ...(answer ? { answer } : {}) };
          continue;
        }
        if (r.status === 'thinking') { send = { seq: r.seq }; await this.rest(Math.min(60_000, r.wait ?? 1500), mine); continue; }
        if (!['queued', 'running'].includes(r.status)) {
          if (['paused', 'asking', 'signin'].includes(r.status)) { this.hands.say(null); this.set(r.status); } else this.end();
          return;
        }
        if (job.status !== 'running') this.set('running');
        if (!r.actions.length) { send = { seq: r.seq }; await sleep(500); continue; }
        send = this.kept = { seq: r.seq, ...(await this.carryOut(r.actions, mine)) };
        this.view = send.shot ?? null;
      }
    } catch { /* cut off, or a job that is gone: the next check-in sorts it out */ } finally {
      this.running = false;
    }
  }
  /** Groq's free allowance needs a moment; stopping must not. */
  async rest(ms, mine) { for (const end = Date.now() + ms; mine() && Date.now() < end;) await sleep(300); }
  /** The actions in order. After one fails, the rest are not tried. */
  async carryOut(actions, mine) {
    const results = [];
    let failed = null;
    for (const [i, a] of actions.entries()) {
      if (!mine()) failed = 'Not done: the owner paused or stopped this. Look again before going on.';
      if (failed) { results.push({ id: a.id, text: failed, error: true }); continue; }
      const last = i === actions.length - 1;
      try {
        const r = await this.hands.run(a.name, a.input ?? {});
        if (r.page && last) { await this.hands.page().then((p) => { r.text += `\n${p}`; }, () => undefined); }
        if (r.sheet && this.files.last) await this.sheet.show(this.files.last);
        else if (r.page || a.name === 'look') this.sheet.hide();
        if (this.browser.downloading) await Promise.race([this.browser.downloading, sleep(20_000)]);
        const text = [this.browser.takeNotes(), r.text].filter(Boolean).join('\n');
        results.push({ id: a.id, ...(text ? { text: text.slice(0, 19_000) } : {}), ...(r.image ? { image: r.image } : {}), ...(r.file ? { file: r.file } : {}) });
      } catch (e) {
        // What the page looks like now saves asking for it.
        const now = last && ['press', 'fill', 'key'].includes(a.name) ? await this.hands.page().catch(() => '') : '';
        results.push({ id: a.id, text: [e.message, this.browser.takeNotes(), now].filter(Boolean).join('\n').slice(0, 19_000), error: true });
        failed = 'Not executed: an earlier action failed.';
      }
    }
    const out = { results };
    if (mine() && !results.some((r) => r.file)) {
      const sheet = await this.sheet.shot().catch(() => null);
      const shot = sheet ?? await this.browser.shot().catch(() => null);
      if (shot && shot.length < 2_400_000) out.shot = shot;
      if (shot && !sheet && this.hands.spot) out.pointer = this.hands.spot;
      // Everything together must fit in one request.
      let size = JSON.stringify(out).length;
      for (const r of results) if (size > 3_800_000 && r.image) { size -= r.image.length; delete r.image; r.text = 'This picture was too much to send. Read it alone.'; }
    }
    return out;
  }
}
module.exports = { Work };
