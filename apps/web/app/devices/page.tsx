'use client';

import '@/components/link/link.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useI18n } from '@/lib/i18n';
import { AnimatePresence, Collapse, haptic, useToast } from '@/components/motion/Kit';
import { timeAgo } from '@/components/bridge/Feed';

interface Device { id: string; label: string; createdAt: string; lastSeenAt: string }

/** Pull the six-letter code out of what the camera read (the /link?c= address, or the code itself). */
function codeFrom(raw: string): string | null {
  const m = raw.match(/[?&]c=([A-Za-z0-9]{6})/) ?? raw.trim().match(/^([A-Za-z0-9]{6})$/);
  return m ? m[1]!.toUpperCase() : null;
}

/**
 * Use on computer (the phone): send yourself the /pc address, scan the code it
 * shows (or type it), and see — and log out — the computers signed in as you.
 */
export default function DevicesPage() {
  const { t, lang } = useI18n();
  const { me, loading } = useSession();
  const router = useRouter();
  const toast = useToast();
  const [list, setList] = useState<Device[] | null>(null);
  const [typed, setTyped] = useState('');
  const [sure, setSure] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [canScan, setCanScan] = useState(false);
  const [pcUrl, setPcUrl] = useState('');

  useEffect(() => {
    if (!loading && !me) router.replace('/login');
  }, [loading, me, router]);

  useEffect(() => {
    setPcUrl(`${window.location.origin}/pc`);
    setCanScan('BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia);
  }, []);

  const load = useCallback(() => {
    api<Device[]>('/link/devices', { business: false }).then(setList).catch(() => setList([]));
  }, []);
  useEffect(() => {
    if (me) load();
  }, [me, load]);

  const go = (code: string) => router.push(`/link?c=${code}`);
  const share = `${t('link.devices.share_text')} ${pcUrl}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(pcUrl);
      toast?.show({ title: t('link.devices.copied'), sub: pcUrl, color: '#0A64FF', initial: '⧉' });
    } catch { /* no clipboard */ }
  };

  const logOut = async (d: Device) => {
    if (sure !== d.id) {
      setSure(d.id);
      haptic(6);
      setTimeout(() => setSure((s) => (s === d.id ? null : s)), 3000);
      return;
    }
    try {
      await api(`/link/devices/${d.id}`, { method: 'DELETE', business: false });
      haptic(14);
      setList((l) => (l ?? []).filter((x) => x.id !== d.id));
      toast?.show({ title: t('link.devices.logged_out'), sub: d.label, color: '#D92D20', initial: '⏻' });
    } catch (e) {
      toast?.show({ title: e instanceof ApiError ? e.message : t('link.devices.failed'), color: '#D92D20', initial: '!' });
    }
    setSure(null);
  };

  const date = (iso: string) => new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { day: 'numeric', month: 'short' }).format(new Date(iso));

  return (
    <main className="lk-page" data-testid="devices-page">
      <div className="lk-blob b1" aria-hidden />
      <div className="lk-blob b2" aria-hidden />
      <div className="dv-wrap">
        <div className="dv-bar">
          <Link href="/chat" className="dv-round" aria-label={t('link.approve.back')}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m15 5-7 7 7 7" /></svg>
          </Link>
          <h1>{t('link.devices.title')}</h1>
        </div>

        <section className="dv-hero lk-glass">
          <h2>{t('link.devices.open_title')}</h2>
          <p>{t('link.devices.open_sub')}</p>
          <div className="dv-url" data-testid="pc-url">{pcUrl.replace(/^https?:\/\//, '')}</div>
          <div className="dv-share">
            <button className="lk-btn ghost" onClick={copy}>{t('link.devices.copy')}</button>
            <a className="lk-btn wa" href={`https://wa.me/?text=${encodeURIComponent(share)}`} target="_blank" rel="noreferrer">WhatsApp</a>
            <a className="lk-btn ghost" href={`mailto:?subject=${encodeURIComponent('Orbit')}&body=${encodeURIComponent(share)}`}>{t('link.devices.email')}</a>
          </div>
        </section>

        <section className="dv-scan lk-glass">
          <h2>{t('link.devices.scan_title')}</h2>
          <p>{t('link.devices.scan_sub')}</p>
          {canScan && <button className="lk-btn wide" onClick={() => setScanning(true)} data-testid="scan-btn">{t('link.devices.scan')}</button>}
          <form className="dv-type" onSubmit={(e) => { e.preventDefault(); const c = codeFrom(typed); if (c) go(c); }}>
            <input value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} placeholder="ABC123" aria-label={t('link.devices.type')} inputMode="text" autoCapitalize="characters" autoComplete="off" data-testid="code-input" />
            <button className="lk-btn" disabled={typed.length !== 6} type="submit">{t('link.devices.go')}</button>
          </form>
        </section>

        <section className="dv-list" aria-live="polite">
          <h2>{t('link.devices.signed_in')}</h2>
          {!list && [0, 1].map((i) => <div key={i} className="dv-sk" />)}
          {list && list.length === 0 && <p className="dv-empty">{t('link.devices.none')}</p>}
          {list && list.length > 0 && (
            <ul data-testid="device-list">
              <AnimatePresence initial={false}>
                {list.map((d) => (
                  <Collapse as="li" key={d.id}>
                    <div className="dv-row" data-testid="device-row">
                      <span className="ic"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg></span>
                      <span className="mid">
                        <b>{d.label}</b>
                        <small>{t('link.devices.row', { date: date(d.createdAt), ago: timeAgo(d.lastSeenAt, t) })}</small>
                      </span>
                      <button className={`dv-out${sure === d.id ? ' sure' : ''}`} onClick={() => logOut(d)} data-testid="device-logout">
                        {sure === d.id ? t('link.devices.sure') : t('link.devices.log_out')}
                      </button>
                    </div>
                  </Collapse>
                ))}
              </AnimatePresence>
            </ul>
          )}
        </section>
      </div>
      {scanning && <Scanner onCode={(c) => { setScanning(false); go(c); }} onClose={() => setScanning(false)} />}
    </main>
  );
}

/** The camera, reading QR codes with the browser's own detector. */
function Scanner({ onCode, onClose }: { onCode: (c: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let done = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (done) return;
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const detector = new (window as any).BarcodeDetector({ formats: ['qr_code'] });
        timer = setInterval(async () => {
          try {
            const found = await detector.detect(v);
            for (const f of found) {
              const c = codeFrom(String(f.rawValue ?? ''));
              if (c && !done) {
                done = true;
                haptic(20);
                onCode(c);
              }
            }
          } catch { /* a frame that could not be read */ }
        }, 300);
      } catch {
        setFailed(true);
      }
    })();
    return () => {
      done = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [onCode]);
  return (
    <div className="dv-cam" role="dialog" aria-label={t('link.devices.scan')} data-testid="scanner">
      <video ref={video} playsInline muted />
      <div className="frame" aria-hidden />
      <p className="tip">{failed ? t('link.devices.no_camera') : t('link.devices.point')}</p>
      <button className="lk-btn ghost close" style={{ background: 'rgba(255,255,255,.9)' }} onClick={onClose}>{t('link.devices.close')}</button>
    </div>
  );
}
