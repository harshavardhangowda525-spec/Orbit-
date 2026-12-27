'use strict';
/**
 * Keeps the app up to date by itself. A new version is fetched in the background, checked against
 * its fingerprint, and put in only while nothing of Dex's is open. It never interrupts a job.
 */
const HOUR = 3_600_000;

class Update {
  /** `free()` is true when nothing would be interrupted; `install()` ends the app and calls `apply`; `last(x?)` remembers the last try. */
  constructor({ updater, free, install, last, clock = Date.now }) {
    Object.assign(this, { updater, free, install, last, clock, ready: null });
    updater.autoDownload = true;
    updater.autoInstallOnAppQuit = false; // not while Windows is shutting down
    updater.disableDifferentialDownload = true; // every version has the same file name
    updater.logger = null;
    updater.on('error', () => undefined); // no internet: next time
    updater.on('update-downloaded', (i) => { this.ready = i.version; this.look(); });
  }
  start() {
    const check = () => { if (!this.ready) void Promise.resolve(this.updater.checkForUpdates()).catch(() => undefined); };
    setTimeout(check, 15_000);
    setInterval(check, HOUR);
    setInterval(() => this.look(), 60_000);
  }
  /** If a version does not go in, it is not tried again and again. */
  tried() { const t = this.last(); return t?.version === this.ready && this.clock() - t.at < 24 * HOUR; }
  look() {
    if (!this.ready || this.tried() || !this.free()) return false;
    this.install();
    return true;
  }
  /** `again`: open the app afterwards. */
  apply(again) {
    this.last({ version: this.ready, at: this.clock() });
    this.updater.quitAndInstall(true, again);
  }
}
module.exports = { Update };
