'use client';

import './ui.css';
import Link from 'next/link';
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { SegPill } from '@/components/premium/SegPill';
import { useI18n } from '@/lib/i18n';

/* Line icons (24 px grid, one stroke), shared by every screen. */
const P = {
  back: <path d="M15 5l-7 7 7 7" />, chev: <path d="M9 6l6 6-6 6" />, search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4 4" /></>,
  cam: <><path d="M4 8h3l1.5-2.5h7L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.3" /></>, phone: <path d="M6 3.5h3l1.5 4.5-2 1.5a12 12 0 0 0 6 6l1.5-2 4.5 1.5v3a2 2 0 0 1-2.2 2A17 17 0 0 1 4 5.7 2 2 0 0 1 6 3.5Z" />,
  mic: <path d="M12 3.5a3 3 0 0 0-3 3V12a3 3 0 0 0 6 0V6.5a3 3 0 0 0-3-3ZM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" />, send: <path d="M12 19V5M6 11l6-6 6 6" />, plus: <path d="M12 5v14M5 12h14" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />, x: <path d="M6 6l12 12M18 6L6 18" />, star: <path d="M12 4l2.5 5.2 5.7.8-4.1 4 1 5.7L12 17l-5.1 2.7 1-5.7-4.1-4 5.7-.8z" />,
  doc: <path d="M6 3.5h8l4 4v13H6zM14 3.5v4h4M9 12h6M9 16h6" />, lock: <><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>, clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>,
  pin: <><path d="M12 21c4-4.5 6.5-7.8 6.5-11a6.5 6.5 0 0 0-13 0c0 3.2 2.5 6.500 6.500 11Z" /><circle cx="12" cy="10" r="2.3" /></>, pc: <><rect x="3.5" y="5" width="17" height="11" rx="2" /><path d="M9 20h6M12 16v4" /></>,
  tag: <><path d="M4 12V4h8l8 8-8 8z" /><path d="M8.5 8.5h.01" /></>, shield: <path d="M12 3.5l7 2.5v5.5c0 4.5-3 7.5-7 9-4-1.500-7-4.500-7-9V6z" />, kb: <><rect x="3.5" y="6.5" width="17" height="11" rx="2" /><path d="M7 10h.01M10.5 10h.01M14 10h.01M17 10h.01M8 14h8" /></>,
  down: <path d="M12 4v12M7 11.5l5 5 5-5M5 20h14" />, trash: <path d="M5 7h14M10 7V4.5h4V7M7 7l1 13h8l1-13" />, bulb: <path d="M9 17.5h6M10 20.5h4M12 3.5a6 6 0 0 0-3.5 10.9V17h7v-2.600A6 6 0 0 0 12 3.500Z" />, out: <path d="M10 4H5v16h5M14 8l4 4-4 4M18 12H9" />,
  drop: <><path d="M12 3.5c3.5 4.2 6 7.6 6 10.6a6 6 0 0 1-12 0c0-3 2.5-6.4 6-10.6Z" /><path d="M9 14.5a3 3 0 0 0 3 3" /></>, chat: <><path d="M4.5 18.5V7a3 3 0 0 1 3-3h9a3 3 0 0 1 3 3v6.5a3 3 0 0 1-3 3H9z" /><path d="M9.5 10.3h.01M14.5 10.3h.01" /></>,
  cal: <><rect x="4" y="5" width="16" height="15" rx="2.5" /><path d="M4 9.5h16M9 3v4M15 3v4" /></>, bolt: <path d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z" />, shop: <><path d="M4 20V9l8-5 8 5v11" /><path d="M9 20v-6h6v6" /></>,
  card: <><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><path d="M3.5 9.5h17M7 15h4" /></>, people: <><circle cx="9" cy="9" r="3.2" /><path d="M3.5 19c.8-3 3-4.5 5.5-4.5s4.7 1.5 5.5 4.5" /><circle cx="17" cy="9.5" r="2.4" /><path d="M16 14.6c2.3.1 3.9 1.5 4.5 4.4" /></>,
  team: <><circle cx="8" cy="8.5" r="3" /><path d="M2.5 19c.7-3 2.8-4.5 5.500-4.500s4.800 1.500 5.500 4.500" /><path d="M16 11.5v6M13 14.5h6" /></>, bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" /></>, play: <><circle cx="12" cy="12" r="9" /><path d="M10 8.5v7l5.500-3.500z" /></>,
  gift: <><rect x="3" y="8" width="18" height="13" rx="2" /><path d="M12 8v13M3 12h18M12 8c-2-4-6-4-6-1.5S10 8 12 8zM12 8c2-4 6-4 6-1.5S14 8 12 8z" /></>, photo: <><rect x="4" y="4" width="16" height="16" rx="4" /><path d="m4.5 16 4.5-4.5 4 4 2.5-2.5 4 4" /><circle cx="15" cy="8.8" r="1.4" /></>,
  grid: <><rect x="4" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" /></>, inbox: <path d="M4 13.5 6.5 5h11L20 13.5M4 13.5V19h16v-5.5M4 13.5h4.5l1.5 2.5h4l1.5-2.5H20" />,
  share: <path d="M12 15V4M8 8l4-4 4 4M6 12v7h12v-7" />, globe: <><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.500c-5 5-5 12 0 17" /></>, money: <path d="M3 6.5h18v11H3zM12 9.4a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 1 0 0-5.2M6.5 9.5v5M17.5 9.5v5" />,
} as const;
export type IconName = keyof typeof P;
export function Ic({ n, size = 24, w = 1.8 }: { n: IconName; size?: number; w?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ flex: 'none' }}>{P[n]}</svg>;
}
export const Chev = () => <span className="u-chev"><Ic n="chev" size={18} w={2} /></span>;

/* ---------------------------------------------------------------- people */
const TINT = [['#dfe9ff', '#1a47a3'], ['#ddf3e6', '#13633b'], ['#ffe7d8', '#8f3706'], ['#ece5fb', '#4f2ca3'], ['#d9f0ef', '#0a5753']];
const AGENT: Record<string, string> = { orbit: '#0b0b0f', aria: '#0a64ff', vox: '#6d3fd8', nudge: '#c2500a', ledger: '#17803f', spark: '#8a6100', muse: '#0b7a75', khata: '#3a3a42', dex: '#c2255c' };
export const agentColor = (a: string) => AGENT[a] ?? '#0b0b0f';
function Dot({ text, bg, ink = '#fff', size }: { text: string; bg: string; ink?: string; size: number }) {
  return <span className="u-av" aria-hidden style={{ width: size, height: size, background: bg, color: ink, fontSize: Math.round(size * 0.38) }}>{text}</span>;
}
/** A person: their initials on a tint that is always the same for that name. */
export function Person({ name, size = 40 }: { name: string | null | undefined; size?: number }) {
  const who = name?.trim() || '?';
  const [bg, ink] = TINT[[...who].reduce((a, c) => a + c.charCodeAt(0), 0) % 5]!;
  return <Dot text={who.split(/\s+/).slice(0, 2).map((w) => [...w][0]!.toUpperCase()).join('')} bg={bg!} ink={ink} size={size} />;
}
/** A Crew member: their initial on their own colour. */
export function Agent({ agent, size = 40 }: { agent: string; size?: number }) {
  return <Dot text={(agent[0] ?? '?').toUpperCase()} bg={agentColor(agent)} size={size} />;
}
export const Tile = ({ n, ok }: { n: IconName; ok?: boolean }) => <span className={`u-tile ${ok ? 'ok' : ''}`} aria-hidden><Ic n={n} size={20} /></span>;

/* ---------------------------------------------------------------- layout */
type Div = { children?: ReactNode; className?: string; style?: CSSProperties; id?: string; 'data-testid'?: string; 'aria-labelledby'?: string; 'aria-busy'?: boolean };
export const Page = ({ children, className = '', ...r }: Div) => <div className={`u-page ${className}`} {...r}>{children}</div>;
export const Stack = ({ children, tight, className = '', ...r }: Div & { tight?: boolean }) => <div className={`u-stack ${tight ? 'tight' : ''} ${className}`} {...r}>{children}</div>;
export const Card = ({ children, className = '', pad = true, ...r }: Div & { pad?: boolean }) => <div className={`u-card ${pad ? 'pad' : ''} ${className}`} {...r}>{children}</div>;
export const Glass = ({ children, className = '', ...r }: Div) => <div className={`u-glass ${className}`} {...r}>{children}</div>;
/** A titled block. `end` is a short note or link on the right of the title. */
export function Sec({ title, end, children, className = '', ...r }: Omit<Div, 'title'> & { title?: ReactNode; end?: ReactNode }) {
  return (
    <section className={`u-sec ${className}`} {...r}>
      {title && <div className="u-sec-head"><h2>{title}</h2>{typeof end === 'string' ? <span className="u-note">{end}</span> : end}</div>}
      {children}
    </section>
  );
}
export const Note = ({ children, tone = '' }: { children: ReactNode; tone?: '' | 'ok' | 'attn' }) => <span className={`u-note ${tone}`}>{children}</span>;
export const Small = ({ children }: { children: ReactNode }) => <p className="u-small">{children}</p>;
export const List = ({ children, className = '', ...r }: Div) => <div className={`u-list ${className}`} {...r}>{children}</div>;

export interface RowProps { pressed?: boolean;
  t: ReactNode; sub?: ReactNode; lead?: ReactNode; end?: ReactNode; when?: ReactNode; whenTone?: '' | 'attn' | 'ok'; href?: string; onClick?: () => void;
  clip?: boolean; plain?: boolean; on?: boolean; dim?: boolean; bad?: boolean; go?: boolean; first?: boolean; disabled?: boolean; label?: string; as?: 'label'; expanded?: boolean; children?: ReactNode; className?: string;
}
/** One line in a list: a link, a button, or plain text. A chevron shows only when it opens something. */
export function Row({ t, pressed, sub, lead, end, when, whenTone = '', href, onClick, clip, plain, on, dim, bad, go, first, disabled, label, as, expanded, children, className = '', ...data }: RowProps & Record<`data-${string}`, unknown>) {
  const cls = ['u-row', sub && 'sub', clip && 'clip', plain && 'plain', on && 'on', dim && 'dim', bad && 'bad', first && 'first', className].filter(Boolean).join(' ');
  const inner = (
    <>
      {lead}
      <span className="u-row-in">
        <span className="u-row-tx">
          <span className="u-row-t"><span style={{ minWidth: 0 }}>{t}</span>{when != null && <Note tone={whenTone}>{when}</Note>}</span>
          {sub && <span className="u-row-s">{sub}</span>}
          {children}
        </span>
        {end}
        {(go ?? !!(href || onClick)) && <Chev />}
      </span>
    </>
  );
  if (href && /^(https?:|tel:|mailto:)/.test(href)) return <a href={href} className={cls} aria-label={label} {...(href.startsWith('http') ? { target: '_blank', rel: 'noopener noreferrer' } : {})} {...data}>{inner}</a>;
  if (href) return <Link href={href} className={cls} aria-label={label} aria-current={on ? 'true' : undefined} onClick={onClick} {...data}>{inner}</Link>;
  if (onClick) return <button type="button" className={cls} aria-label={label} aria-pressed={pressed} aria-expanded={expanded} onClick={onClick} disabled={disabled} {...data}>{inner}</button>;
  if (as === 'label') return <label className={cls} {...data}>{inner}</label>;
  return <div className={cls} {...data}>{inner}</div>;
}
export const Val = ({ children, mut, tone }: { children: ReactNode; mut?: boolean; tone?: string }) => <span className={`u-val ${mut ? 'mut' : ''}`} style={tone ? { color: tone } : undefined}>{children}</span>;
export const Chip = ({ children, tone = '' }: { children: ReactNode; tone?: '' | 'attn' | 'ok' | 'blue' }) => <span className={`u-chip ${tone}`}>{children}</span>;
export const Quote = ({ children }: { children: ReactNode }) => <div className="u-quote">{children}</div>;
export const Meter = ({ value, max = 100, tone = '' }: { value: number; max?: number; tone?: '' | 'ok' | 'full' }) => <span className={`u-meter ${tone}`} aria-hidden><i style={{ width: `${Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100))}%` }} /></span>;

/* ---------------------------------------------------------------- controls */
type Kind = 'main' | 'soft' | 'white' | 'text' | 'bad';
type BtnProps = { kind?: Kind; ic?: IconName; small?: boolean; href?: string; /** Open a web address in this tab, not a new one. */ here?: boolean; children: ReactNode; className?: string } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'>;
export function Btn({ kind = 'main', ic, small, href, here, children, className = '', ...r }: BtnProps) {
  const cls = `u-btn ${kind} ${small ? 'h46' : ''} ${className}`;
  const inner = <>{ic && <Ic n={ic} size={20} />}{children}</>;
  if (href) {
    const { onClick, ...rest } = r as Record<string, unknown>;
    void onClick;
    return /^(https?:|tel:|mailto:)/.test(href) ? <a href={href} className={cls} {...(href.startsWith('http') && !here ? { target: '_blank', rel: 'noopener noreferrer' } : {})} {...rest}>{inner}</a> : <Link href={href} className={cls} {...rest}>{inner}</Link>;
  }
  return <button type="button" className={cls} {...r}>{inner}</button>;
}
export const Two = ({ children }: { children: ReactNode }) => <div className="u-two">{children}</div>;
export function Pill({ kind = 'line', href, children, className = '', ...r }: { kind?: 'line' | 'main' | 'soft'; href?: string; children: ReactNode } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'>) {
  const cls = `u-pill ${kind} ${className}`;
  return href ? <Link href={href} className={cls}><span>{children}</span></Link> : <button type="button" className={cls} {...r}><span>{children}</span></button>;
}
export function Round({ n, label, href, onClick, ...r }: { n: IconName; label: string; href?: string; onClick?: () => void } & Record<`data-${string}`, unknown>) {
  if (href) return /^tel:/.test(href) ? <a className="u-round" href={href} aria-label={label} {...r}><Ic n={n} size={21} w={2} /></a> : <Link className="u-round" href={href} aria-label={label} onClick={onClick} {...r}><Ic n={n} size={21} w={2} /></Link>;
  return <button type="button" className="u-round" aria-label={label} onClick={onClick} {...r}><Ic n={n} size={21} w={2} /></button>;
}
/** A real checkbox drawn as a switch (so keyboards and screen readers get it for free). */
export function Toggle({ on, label, onChange, disabled, ...r }: { on: boolean; label: string; onChange: (v: boolean) => void; disabled?: boolean } & Record<`data-${string}`, unknown>) {
  return <span className="u-tog"><i /><input type="checkbox" role="switch" checked={on} aria-label={label} disabled={disabled} onChange={(e) => onChange(e.target.checked)} {...r} /></span>;
}
export function Seg<K extends string>({ items, value, onChange, label, attr }: { items: { k: K; label: ReactNode; testId?: string }[]; value: K; onChange: (k: K) => void; label: string; attr?: `data-${string}` }) {
  return (
    <div className="u-seg" role="tablist" aria-label={label}>
      <SegPill index={Math.max(0, items.findIndex((x) => x.k === value))} count={items.length} pad={2} />
      {items.map((x) => <button key={x.k} type="button" role="tab" aria-selected={value === x.k} onClick={() => onChange(x.k)} data-testid={x.testId} {...(attr ? { [attr]: x.k } : {})}>{x.label}</button>)}
    </div>
  );
}
export function Find({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return <label className="u-find"><Ic n="search" size={20} /><input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} /></label>;
}
export function Field({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  return <label className="u-field"><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
/** A sheet from the bottom (a centred card on a laptop). Escape or a tap outside closes it. */
export function Sheet({ title, onClose, children, testId }: { title: string; onClose: () => void; children: ReactNode; testId?: string }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current(); } };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); before?.focus?.(); };
  }, []);
  // Rendered inside the themed page, so it wears the same look.
  const host = typeof document === 'undefined' ? null : document.querySelector('.space-theme') ?? document.body;
  if (!host) return null;
  return createPortal(
    <div className="u-scrim" onClick={(e) => e.target === e.currentTarget && onClose()} data-noswipe>
      <div ref={ref} tabIndex={-1} style={{ outline: 0 }} className="u-sheet" role="dialog" aria-modal="true" aria-label={title} data-testid={testId}>
        <div className="u-sheet-head"><h2>{title}</h2><button type="button" className="u-x" aria-label={t('common.close')} onClick={onClose}><Ic n="x" size={20} w={2.2} /></button></div>
        {children}
      </div>
    </div>,
    host,
  );
}
