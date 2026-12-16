'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { adminSession, api, ApiError, session } from '@/lib/api';
import { SpaceBackdrop } from '@/components/SpaceBackdrop';
import { AdminGate, PREVIEW_PLANS } from '../centre';
import '../admin.css';
import './preview.css';

/** Real screen sizes (CSS pixels): each frame lays the app out exactly as that device would. */
const DEVICES = {
  phone: { label: 'Phone', w: 390, h: 844, note: '390 × 844' },
  laptop: { label: 'Laptop', w: 1366, h: 768, note: '1366 × 768' },
  desktop: { label: 'Desktop', w: 1920, h: 1080, note: '1920 × 1080' },
} as const;
type Device = keyof typeof DEVICES;
type View = Device | 'all';
const ADMIN_TOKEN = 'orbit.admin.token';

/**
 * Try a plan on every screen: the team's sample salon on the chosen plan, shown in
 * phone, laptop and desktop frames at their real sizes (scaled to fit). Everything
 * inside works as it does for the owner; switch plans here without leaving.
 */
export default function DevicePreview() {
  return (
    <div className="space-theme">
      <SpaceBackdrop variant="app" />
      <main className="page wide admin dp">
        <AdminGate>{() => <Previewer />}</AdminGate>
      </main>
    </div>
  );
}

function Previewer() {
  const initial = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const [plan, setPlan] = useState(initial?.get('plan') ?? 'pro');
  const [view, setView] = useState<View>((initial?.get('view') as View) || 'all');
  const [round, setRound] = useState(0); // bumps to reload every frame
  const [busy, setBusy] = useState(true);
  const [note, setNote] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  /** The console's own sign-in, kept aside while the frames act as the sample owner. */
  const consoleToken = () => sessionStorage.getItem(ADMIN_TOKEN) || session.token() || '';
  const open = useCallback(async (code: string, reset = false) => {
    setBusy(true);
    setErr(null);
    try {
      const mine = consoleToken();
      sessionStorage.setItem(ADMIN_TOKEN, mine);
      session.setToken(mine);
      session.setBusinessId(null);
      const r = await api<{ token: string; businessId: string; refreshed: boolean }>('/admin/preview', { body: { plan: code, reset }, business: false });
      session.setToken(r.token);
      session.setBusinessId(r.businessId);
      setNote(r.refreshed ? 'Fresh sample data for today.' : null);
      setRound((n) => n + 1);
      window.history.replaceState(null, '', `/admin/preview?plan=${code}&view=${view}`);
    } catch (e) {
      setErr((e as ApiError).message);
      const mine = sessionStorage.getItem(ADMIN_TOKEN);
      if (mine) session.setToken(mine);
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  useEffect(() => {
    open(plan);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pick = (code: string) => {
    if (code === plan || busy) return;
    setPlan(code);
    open(code);
  };
  const show = (v: View) => {
    setView(v);
    window.history.replaceState(null, '', `/admin/preview?plan=${plan}&view=${v}`);
  };
  const leave = () => {
    const mine = sessionStorage.getItem(ADMIN_TOKEN);
    if (mine) session.setToken(mine);
    session.setBusinessId(null);
    window.location.href = '/admin?tab=preview';
  };
  const fullScreen = () => {
    // The frames already act as the sample owner: just open the app in this tab.
    window.location.href = '/bridge';
  };
  const devices: Device[] = view === 'all' ? ['phone', 'laptop', 'desktop'] : [view];

  return (
    <div className="dp-wrap" data-testid="device-preview">
      <header className="dp-bar card">
        <div className="dp-title">
          <b>Try a plan</b>
          <span className="small muted">Plan Preview Salon · sample data · nothing is charged</span>
        </div>
        <div className="seg dp-plans" role="tablist" aria-label="Plan">
          {PREVIEW_PLANS.map((p) => (
            <button key={p.code} role="tab" className="chip" aria-selected={plan === p.code} aria-current={plan === p.code} disabled={busy && plan !== p.code} onClick={() => pick(p.code)} data-testid={`dp-plan-${p.code}`}>{p.name}</button>
          ))}
        </div>
        <div className="seg dp-devices" role="tablist" aria-label="Screen">
          {(['phone', 'laptop', 'desktop', 'all'] as View[]).map((v) => (
            <button key={v} role="tab" className="chip" aria-selected={view === v} aria-current={view === v} onClick={() => show(v)} data-testid={`dp-view-${v}`}>{v === 'all' ? 'All three' : DEVICES[v].label}</button>
          ))}
        </div>
        <div className="row dp-actions">
          <button className="chip" onClick={() => setRound((n) => n + 1)} disabled={busy} title="Reload every screen">Reload</button>
          <button className="chip" onClick={() => confirm('Rebuild the sample salon with fresh data on this plan?') && open(plan, true)} disabled={busy}>Fresh data</button>
          <button className="chip" onClick={fullScreen} disabled={busy}>Full screen</button>
          <button className="chip" onClick={leave} data-testid="dp-exit">Exit</button>
        </div>
      </header>
      {err && <p className="error">{err}</p>}
      {note && !busy && <p className="small muted dp-note">{note}</p>}
      <p className="small muted dp-tip">Higher plan than before? Each screen shows the owner&apos;s upgrade moment once. Everything is clickable, exactly as the owner sees it.</p>
      <div className={`dp-stage ${view === 'all' ? 'all' : 'one'}`}>
        {busy && round === 0 ? <p className="muted">Opening the sample salon…</p> : devices.map((d) => <Frame key={d} device={d} round={round} busy={busy} />)}
      </div>
    </div>
  );
}

/** One device: the app at its real size, scaled down to the space available. */
function Frame({ device, round, busy }: { device: Device; round: number; busy: boolean }) {
  const spec = DEVICES[device];
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      const w = el.clientWidth;
      const h = window.innerHeight - 230;
      setScale(Math.min(1, w / spec.w, Math.max(0.2, h / spec.h)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    window.addEventListener('resize', fit);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', fit);
    };
  }, [spec.w, spec.h]);
  return (
    <figure className={`dp-device ${device}`} data-device={device} ref={box}>
      <div className="dp-shell" style={{ width: spec.w * scale, height: spec.h * scale }}>
        {!busy && (
          <iframe
            key={round}
            title={`${spec.label} preview`}
            src="/bridge"
            style={{ width: spec.w, height: spec.h, transform: `scale(${scale})` }}
            data-testid={`dp-frame-${device}`}
          />
        )}
      </div>
      {device === 'laptop' && <div className="dp-base" aria-hidden />}
      {device === 'desktop' && <div className="dp-stand" aria-hidden />}
      <figcaption className="small muted">{spec.label} · {spec.note}</figcaption>
    </figure>
  );
}
