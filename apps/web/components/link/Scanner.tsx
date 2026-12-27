'use client';

import './link.css';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { haptic } from '@/components/motion/Kit';

/** The camera, reading QR codes with the browser's own detector. `read` finds the code in what it saw. */
export function Scanner({ read, onCode, onClose }: { read: (raw: string) => string | null; onCode: (c: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const cb = useRef({ read, onCode });
  cb.current = { read, onCode };
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let done = false;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (done) return stream.getTracks().forEach((tr) => tr.stop());
        const v = video.current!;
        v.srcObject = stream;
        await v.play();
        const detector = new (window as any).BarcodeDetector({ formats: ['qr_code'] });
        timer = setInterval(async () => {
          try {
            for (const f of await detector.detect(v)) {
              const c = cb.current.read(String(f.rawValue ?? ''));
              if (c && !done) {
                done = true;
                haptic(20);
                cb.current.onCode(c);
              }
            }
          } catch { /* a frame that could not be read */ }
        }, 300);
      } catch {
        if (!done) setFailed(true);
      }
    })();
    return () => {
      done = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);
  return (
    <div className="dv-cam" role="dialog" aria-label={t('link.devices.scan')} data-testid="scanner">
      <video ref={video} playsInline muted />
      <div className="frame" aria-hidden />
      <p className="tip">{failed ? t('link.devices.no_camera') : t('link.devices.point')}</p>
      <button className="lk-btn ghost close" style={{ background: 'rgba(255,255,255,.9)' }} onClick={onClose}>{t('link.devices.close')}</button>
    </div>
  );
}

/** Only some browsers can read a QR code; elsewhere the code is typed. */
export const canScan = () => 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
