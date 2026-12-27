'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { canScan, Scanner } from '@/components/link/Scanner';
import { useToast } from '@/components/motion/Kit';
import { codeFrom, useDex } from '@/components/dex/data';
import { DexPage } from '@/components/dex/parts';
import { Btn, Card } from '@/components/ui/Ui';
import { useI18n } from '@/lib/i18n';

/** Connect the laptop: open the page there, install, scan. */
export default function DexPair() {
  const { t } = useI18n();
  const router = useRouter();
  const toast = useToast();
  const { data } = useDex();
  const [url, setUrl] = useState('');
  const [scan, setScan] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [typing, setTyping] = useState(false);
  const [typed, setTyped] = useState('');
  useEffect(() => {
    setUrl(`${window.location.origin}/laptop`);
    setScan(canScan());
    if (new URLSearchParams(window.location.search).has('scan') && canScan()) setScanning(true);
  }, []);
  // Connected while this page was open.
  useEffect(() => { if (data?.laptop?.mine) router.replace('/dex'); }, [data?.laptop?.mine, router]);
  const go = (c: string) => router.push(`/dex/connect?c=${c}`);
  const send = async () => {
    try {
      if (navigator.share) return await navigator.share({ text: `${t('dex.r.share')} ${url}` });
      await navigator.clipboard.writeText(url);
      toast?.show({ title: t('link.devices.copied'), sub: url, color: '#0A64FF', initial: '⧉' });
    } catch { /* closed, or no clipboard */ }
  };
  const box = (
    <form className="dx-code" onSubmit={(e) => { e.preventDefault(); const c = codeFrom(typed); if (c) go(c); }}>
      <input className="u-input" value={typed} onChange={(e) => setTyped(e.target.value.toUpperCase().replace(/[^A-Z0-9 ]/g, '').slice(0, 7))} placeholder="KTM 482" aria-label={t('link.devices.type')} autoCapitalize="characters" autoComplete="off" data-testid="dex-code" />
      <Btn type="submit" disabled={!codeFrom(typed)}>{t('link.devices.go')}</Btn>
    </form>
  );
  return (
    <DexPage title={t('dex.r.title')} testid="dex-pair" foot={scan && !typing ? <><Btn ic="cam" onClick={() => setScanning(true)} data-testid="dex-scan">{t('dex.r.scan')}</Btn><Btn kind="text" onClick={() => setTyping(true)}>{t('dex.r.type')}</Btn></> : box}>
      <Card>
        <ol className="dx-nums">
          <li><i aria-hidden>1</i><div><b>{t('dex.r.s1')}</b><b className="addr" data-testid="dex-url">{url.replace(/^https?:\/\//, '')}</b></div></li>
          <li><i aria-hidden>2</i><div><b>{t('dex.r.s2')}</b>{t('dex.r.s2_sub')}</div></li>
          <li><i aria-hidden>3</i><div><b>{t('dex.r.s3')}</b>{t('dex.r.s3_sub')}</div></li>
        </ol>
      </Card>
      <Btn kind="white" className="dx-plain" ic="send" onClick={send}>{t('dex.r.send')}</Btn>
      {scanning && <Scanner read={codeFrom} onCode={(c) => { setScanning(false); go(c); }} onClose={() => setScanning(false)} />}
    </DexPage>
  );
}
