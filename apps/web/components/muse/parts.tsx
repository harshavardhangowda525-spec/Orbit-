'use client';

import './muse.css';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';
import { AppPage } from '@/components/ui/AppPage';
import { BarHead } from '@/components/ui/Head';
import { Btn, Card, Ic, Page, type IconName } from '@/components/ui/Ui';
import { loadImage } from './data';

/** The page behind every Posts screen. The week has its own place in the menu; the rest open from it. */
export function MusePage({ title, back, children, narrow, testid }: { title: ReactNode; back?: string; children: ReactNode; narrow?: boolean; testid: string }) {
  const router = useRouter();
  return (
    <AppPage active="posts" noDock testId={testid}>
      <Page className={narrow ? 'u-narrow' : ''}>
        <BarHead root={!back} title={title} back={back} onBack={back ? undefined : () => (window.history.length > 1 ? router.back() : router.push('/bridge'))} />
        {children}
      </Page>
    </AppPage>
  );
}

export const TealTile = ({ n }: { n: IconName }) => <span className="u-tile mu-ic" aria-hidden><Ic n={n} size={20} /></span>;

export const Wait = ({ error, retry }: { error: string | null; retry: () => void }) => {
  const { t } = useI18n();
  return error ? <Card><p role="alert" style={{ marginBottom: 14 }}>{error}</p><Btn onClick={retry}>{t('common.retry')}</Btn></Card> : <><div className="u-sk" style={{ height: 130 }} aria-busy="true" /><div className="u-sk" style={{ height: 240 }} /></>;
};

/** A small photo, fetched only once it is near the screen. */
export function Thumb({ fileId, alt, className }: { fileId: string | null | undefined; alt: string; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    setSrc(null);
    if (!fileId || !box.current) return;
    let gone = false;
    const see = new IntersectionObserver((es) => {
      if (!es.some((e) => e.isIntersecting)) return;
      see.disconnect();
      loadImage(fileId).then((i) => { if (!gone) setSrc(i.src); }, () => undefined);
    }, { rootMargin: '300px' });
    see.observe(box.current);
    return () => { gone = true; see.disconnect(); };
  }, [fileId]);
  return <span ref={box} className={`mu-thumb ${className ?? ''}`}>{src ? <img src={src} alt={alt} /> : !fileId && <Ic n="photo" size={22} />}</span>;
}
