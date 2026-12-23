'use client';

import './muse.css';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';
import { homeFor, useSession } from '@/lib/session';
import { loadImage, type Place } from './data';

const Svg = ({ children, size = 20, w = 1.9 }: { children: ReactNode; size?: number; w?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
);
export const Tick = ({ size = 24 }: { size?: number }) => <Svg size={size} w={2.6}><path d="M5 12.5l4.5 4.5L19 7.5" /></Svg>;
export const Camera = () => <Svg size={22}><path d="M4 8.5h3.2L9 6h6l1.8 2.5H20v10H4z" /><circle cx="12" cy="13" r="3.2" /></Svg>;
export const Plus = () => <Svg size={26}><path d="M12 5v14M5 12h14" /></Svg>;
export function PlaceIcon({ place }: { place: Place }) {
  if (place === 'instagram') return <Svg size={18}><rect x="4" y="4" width="16" height="16" rx="5" /><circle cx="12" cy="12" r="3.6" /><path d="M16.8 7.2h.01" /></Svg>;
  if (place === 'facebook') return <Svg size={18}><path d="M14 21v-8h3l.5-3.5H14V7.6c0-1 .4-1.7 1.8-1.7h1.8V3c-.4 0-1.4-.1-2.5-.1-2.6 0-4.1 1.5-4.1 4.3v2.3H8V13h3v8" /></Svg>;
  return <Svg size={18}><path d="M12 21s6.5-6 6.5-11a6.5 6.5 0 1 0-13 0c0 5 6.5 11 6.5 11z" /><circle cx="12" cy="10" r="2.4" /></Svg>;
}

export const Face = ({ size = 40, name = 'Muse' }: { size?: number; name?: string }) => (
  <span className="mu-face" aria-hidden style={{ width: size, height: size, fontSize: Math.round(size * 0.43) }}>{(name.trim()[0] ?? 'M').toUpperCase()}</span>
);

/** The page behind every Muse screen: soft colour, the title row and room for the thumb. */
export function MusePage({ title, sub, back, right, children, wide, testid }: { title: string; sub?: ReactNode; back?: string; right?: ReactNode; children: ReactNode; wide?: boolean; testid: string }) {
  const { t } = useI18n();
  const { me, loading } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!loading && !me) router.replace('/login');
  }, [loading, me, router]);
  return (
    <main className="mu" data-testid={testid}>
      <div className="mu-sky" aria-hidden><i /><i /><i /></div>
      <div className={`mu-in ${wide ? 'wide' : ''}`}>
        <header className="mu-head">
          <Link href={back ?? homeFor(me)} aria-label={t('common.back')} className="mu-back"><Svg w={2.2}><path d="M15 5l-7 7 7 7" /></Svg></Link>
          <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
          {right}
        </header>
        {children}
      </div>
    </main>
  );
}

/** A glass note with Muse's face. */
export const Note = ({ children, big, name }: { children: ReactNode; big?: boolean; name?: string }) => (
  <div className={`mu-note ${big ? 'big' : ''}`}><Face size={26} name={name} /><div>{children}</div></div>
);

export const Wait = ({ error, retry }: { error: string | null; retry: () => void }) => {
  const { t } = useI18n();
  return error ? <div className="mu-card mu-pad" role="alert"><p>{error}</p><button type="button" className="mu-pill dark" onClick={retry}>{t('common.retry')}</button></div> : <div className="mu-wait" aria-busy="true"><i /><i /><i /></div>;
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
  return <span ref={box} className={`mu-thumb ${className ?? ''}`}>{src ? <img src={src} alt={alt} /> : !fileId && <Face size={26} />}</span>;
}
