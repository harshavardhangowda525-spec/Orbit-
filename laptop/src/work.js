'use strict';
/** One job at a time: ask Orbit what to do next, do it, say what happened. */
const { sleep } = require('./hands');

class Work {
  /** `post(path, body)` with this laptop's key; `show(state)` updates the cards on the screen. */
  constructor({ post, hands, sight, browser, show }) {
    Object.assign(this, { post, hands, sight, browser, show });
    this.job = null;
    this.yes = new Set();
    this.kept = null; // results Orbit has not confirmed yet
    this.known = new Set(); // jobs this run of the app has worked on
  }
  /** Uses up the owner's yes for one send, delete or install. */
  allow(kind) { return this.yes.delete(kind); }

  /** What the last check-in said about the job. Starts, or lets go. */
  async heard(job) {
    if (!job) { if (this.job) this.end(); return; }
    if (this.job?.id !== job.id) {
      this.end();
      this.job = { ...job };
      this.sight.reset();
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
    if (['paused', 'signin'].includes(status)) this.yes.clear();
    this.show(this.job);
  }
  end() {
    this.job = null;
    this.kept = null;
    this.yes.clear();
    this.hands.unwatch();
    this.browser.chooser = null;
    this.show(null);
  }

  /** From a button here, Esc, or the owner's hand on the mouse. The laptop stops first and tells Orbit after. */
  async act(what) {
    const job = this.job;
    if (!job) return;
    if (what === 'pause' || what === 'stop') { this.halted = true; this.hands.unwatch(); }
    if (what === 'stop') this.end();
    else if (what === 'pause') this.set('paused');
    for (let i = 0; i < 5; i++) {
      try {
        await this.post(`/dex/app/jobs/${job.id}/act`, { do: what });
        if (this.job?.id === job.id && what !== 'pause') { this.set('running'); void this.loop(); }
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
    try {
      this.hands.watch(() => void this.act('pause'));
      let send = this.kept ?? { seq: job.seq, ...(this.lost ? { lost: true } : {}) };
      this.lost = false;
      while (mine()) {
        let r;
        try {
          r = await this.post(`/dex/app/jobs/${job.id}/step`, send, 150_000);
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
        for (const g of r.grants ?? []) this.yes.add(g);
        this.onSettings?.(r.settings);
        if (r.status === 'thinking') { send = { seq: r.seq }; await sleep(1200); continue; }
        if (!['queued', 'running'].includes(r.status)) {
          if (['paused', 'asking', 'signin'].includes(r.status)) this.set(r.status); else this.end();
          return;
        }
        if (job.status !== 'running') this.set('running');
        if (!r.actions.length) { send = { seq: r.seq }; await sleep(500); continue; }
        send = this.kept = { seq: r.seq, ...(await this.carryOut(r.actions, mine)) };
      }
    } catch { /* cut off, or a job that is gone: the next check-in sorts it out */ } finally {
      this.running = false;
      this.hands.unwatch();
    }
  }
  /** The actions in order. After one fails, the rest are not tried. */
  async carryOut(actions, mine) {
    const results = [];
    let failed = null;
    this.hands.halt = () => { if (!mine()) throw new Error('The owner stopped or paused this.'); };
    for (const a of actions) {
      if (!mine()) failed = 'Not done: the owner paused or stopped this. Take a screenshot before going on.';
      if (failed) { results.push({ id: a.id, text: failed, error: true }); continue; }
      try {
        const r = await this.hands.run(a.name, a.input ?? {});
        if (this.browser.downloading) await Promise.race([this.browser.downloading, sleep(20_000)]);
        const text = [r.text, this.browser.takeNotes()].filter(Boolean).join('\n');
        results.push({ id: a.id, ...(text ? { text: text.slice(0, 29_000) } : {}), ...(r.image ? { image: r.image } : {}), ...(r.file ? { file: r.file } : {}) });
      } catch (e) {
        results.push({ id: a.id, text: [e.message, this.browser.takeNotes()].filter(Boolean).join('\n').slice(0, 2000), error: true });
        failed = 'Not executed: an earlier action failed.';
      }
    }
    const out = { results };
    if (mine() && !results.some((r) => r.file)) {
      const last = results.findLast((r) => r.image && actions.find((a) => a.id === r.id)?.name === 'screenshot');
      const shot = last && results.at(-1) === last ? last.image : await this.sight.shot().catch(() => null);
      if (shot) out.shot = shot;
      const p = this.hands.where();
      if (p) out.pointer = p;
      // Everything together must fit in one request.
      let size = JSON.stringify(out).length;
      for (const r of results) if (size > 3_800_000 && r.image && r !== last) { size -= r.image.length; delete r.image; r.text = 'This picture was too much to send. Take another.'; }
    }
    return out;
  }
}
module.exports = { Work };
