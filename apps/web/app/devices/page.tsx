'use client';

import '@/components/link/link.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useI18n } from '@/lib/i18n';
import { haptic, useToast } from '@/components/motion/Kit';
import { AppPage } from '@/components/ui/AppPage';
import { BarHead } from '@/components/ui/Head';
import { Btn, Card, List, Page, Row, Sec, Small, Tile } from '@/components/ui/Ui';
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
  const { me } = useSession();
  const router = useRouter();
  const toast = useToast();
  const [list, setList] = useState<Device[] | null>(null);
  const [typed, setTyped] = useState('');
  const [sure, setSure] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [canScan, setCanScan] = useState(false);
  const [typing, setTyping] = useState(false);
  const [pcUrl, setPcUrl] = useState('');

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
  /** The phone's own share sheet (WhatsApp, email, anything); otherwise the address is copied. */
  const send = async () => {
    try {
      if (navigator.share) return await navigator.share({ text: share });
      await navigator.clipboard.writeText(pcUrl);
      toast?.show({ title: t('link.devices.copied'), sub: pcUrl, color: '#0A64FF', initial: '⧉' });
    } catch { /* closed, or no clipboard */ }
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

  const back = () => (window.history.length > 1 ? router.back() : router.push('/bridge'));
  return (
    <AppPage active="computer" anyone noDock testId="devices-page">
      <Page className="u-narrow">
        <BarHead root title={t('nav.computer')} onBack={back} />
        <Card>
          <Small>{t('link.devices.open_title')}</Small>
          <div className="dv-url" data-testid="pc-url">{pcUrl.replace(/^https?:\/\//, '')}</div>
          <Btn kind="soft" small onClick={send}>{t('link.devices.send')}</Btn>
        </Card>
        <Card>
          <Small>{t('link.devices.scan_title')}</Small>
          <div className="u-stack tight" style={{ marginTop: 12 }}>
            {canScan && <Btn ic="cam" onClick={() => setScanning(true)} data-testid="scan-btn">{t('link.devices.scan')}</Btn>}
            {canScan && !typing ? <Btn kind="text" onClick={() => setTyping(true)}>{t('link.devices.type_open')}</Btn> : (
              <form className="dv-type2" onSubmit={(e) => { e.preventDefault(); const c = codeFrom(typed); if (c) go(c); }}>
                <input className="u-input" value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))} placeholder="ABC123" aria-label={t('link.devices.type')} inputMode="text" autoCapitalize="characters" autoComplete="off" data-testid="code-input" />
                <Btn disabled={typed.length !== 6} type="submit">{t('link.devices.go')}</Btn>
              </form>
            )}
          </div>
        </Card>
        <Sec title={t('link.devices.signed_in')}>
          {!list && <div className="u-sk" style={{ height: 64 }} aria-busy="true" />}
          {list && !list.length && <List><Row plain t={t('link.devices.none')} /></List>}
          {!!list?.length && (
            <List data-testid="device-list">
              {list.map((d) => <Row key={d.id} lead={<Tile n="pc" />} t={d.label} sub={t('link.devices.row', { date: date(d.createdAt), ago: timeAgo(d.lastSeenAt, t) })} data-testid="device-row" end={<button type="button" className={`u-link tap ${sure === d.id ? 'dv-sure' : ''}`} onClick={() => logOut(d)} data-testid="device-logout">{t(sure === d.id ? 'link.devices.sure' : 'link.devices.log_out')}</button>} />)}
            </List>
          )}
        </Sec>
      </Page>
      {scanning && <Scanner onCode={(c) => { setScanning(false); go(c); }} onClose={() => setScanning(false)} />}
    </AppPage>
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
