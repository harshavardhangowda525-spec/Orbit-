class Component extends DCLogic {
  constructor(p) {
    super(p);
    this.state = { tab: 0, pos: null, stretch: 0, lift: false };
    this.g = null;
    const c = (v, a, b) => Math.max(a, Math.min(b, v));
    this.listen = (on) => {
      const w = window, f = on ? 'addEventListener' : 'removeEventListener';
      w[f]('pointermove', this.onMove, true); w[f]('pointerup', this.onUp, true); w[f]('pointercancel', this.onUp, true);
    };
    this.onBarDown = (e) => {
      const r = e.currentTarget.getBoundingClientRect();
      this.g = { kind: 'bar', left: r.left + 6, w: r.width - 12, x: e.clientX, t: performance.now(), v: 0 };
      this.listen(true);
      this.setState({ pos: this.barPos(e.clientX), lift: true, stretch: 0 });
    };
    this.barPos = (x) => c(((x - this.g.left) / this.g.w) * 4 - 0.5, 0, 3);
    this.onPaneDown = (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      this.g = { kind: 'pane', x0: e.clientX, y0: e.clientY, w: e.currentTarget.getBoundingClientRect().width, x: e.clientX, t: performance.now(), v: 0, axis: null, start: this.state.tab };
      this.listen(true);
    };
    this.onMove = (e) => {
      const g = this.g;
      if (!g) return;
      const now = performance.now();
      g.v = (e.clientX - g.x) / Math.max(1, now - g.t);
      g.x = e.clientX; g.t = now;
      if (g.kind === 'bar') { this.setState({ pos: this.barPos(e.clientX), stretch: Math.min(Math.abs(g.v) * 0.3, 0.38) }); return; }
      const dx = e.clientX - g.x0, dy = e.clientY - g.y0;
      if (!g.axis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        g.axis = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
      }
      if (g.axis !== 'x') return;
      if (e.cancelable) e.preventDefault();
      let p = g.start - dx / g.w;
      if (p < 0) p /= 3;
      if (p > 3) p = 3 + (p - 3) / 3;
      this.setState({ pos: p, lift: true, stretch: Math.min(Math.abs(g.v) * 0.22, 0.3) });
    };
    this.onUp = () => {
      const g = this.g;
      this.g = null;
      this.listen(false);
      if (!g || this.state.pos == null) return;
      let t = Math.round(this.state.pos);
      if (g.kind === 'pane') {
        if (g.v < -0.3) t = g.start + 1;
        else if (g.v > 0.3) t = g.start - 1;
      }
      this.setState({ tab: c(t, 0, 3), pos: null, stretch: 0, lift: false });
    };
    this.go = (i) => this.setState({ tab: i, pos: null, stretch: 0, lift: false });
  }
  componentWillUnmount() { this.listen(false); }
  renderVals() {
    const T = this.theme();
    const live = this.state.pos != null;
    const p = live ? this.state.pos : this.state.tab;
    const pc = Math.max(0, Math.min(3, p));
    const near = Math.round(pc);
    const ICONS = [
      ['Today', 'M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10'],
      ['Inbox', 'M4 13.5 6.5 5h11L20 13.5M4 13.5V19h16v-5.5M4 13.5h4.5l1.5 2.5h4l1.5-2.5H20'],
      ['Money', 'M3 6.5h18v11H3zM12 9.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 1 0 0-5.2M6.5 9.5v5M17.5 9.5v5'],
      ['Crew', 'M12 9.6a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 1 0 0-4.8M3.5 12a8.5 8.5 0 0 1 14.6-5.9M20.5 12a8.5 8.5 0 0 1-14.6 5.9M19.5 5.5h.01M4.5 18.5h.01'],
    ].map(([label, d], i) => {
      const k = Math.max(0, 1 - Math.abs(i - pc));
      const sc = live ? 1 + 0.24 * k : 1;
      return { label, d, color: i === near ? T.on : T.off, weight: i === near ? 650 : 500, scale: sc, current: i === this.state.tab ? 'page' : null, badge: T.badges[i] || 0, hasBadge: !!T.badges[i], pick: () => this.go(i) };
    });
    const sx = 1 + this.state.stretch, sy = this.state.lift ? 1.1 : 1;
    return Object.assign({
      tabs: ICONS,
      trackX: -(p * 25),
      trackTr: live ? 'none' : 'transform .62s cubic-bezier(.2,1.18,.32,1)',
      pillT: 'translateX(' + (pc * 100) + '%) scale(' + (sx + (this.state.lift ? 0.06 : 0)) + ',' + sy + ')',
      pillTr: live ? 'transform .14s ease-out, background .2s' : 'transform .58s cubic-bezier(.2,1.5,.3,1), background .3s',
      pillBg: this.state.lift ? T.pillLift : T.pill,
      c0: near === 0 ? 'on' : '', c1: near === 1 ? 'on' : '', c2: near === 2 ? 'on' : '', c3: near === 3 ? 'on' : '',
      onBarDown: this.onBarDown, onPaneDown: this.onPaneDown,
      goToday: () => this.go(0), goInbox: () => this.go(1), goMoney: () => this.go(2), goCrew: () => this.go(3),
    }, T.extra || {});
  }
