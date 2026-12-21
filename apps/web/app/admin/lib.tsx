'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';

/** Small pieces the Liquid admin screens share. Internal tool, English only. */
export type OnError = (e: string | null) => void;

export const inr = (n: number | null | undefined) => (n == null ? '—' : `₹${Math.round(Number(n)).toLocaleString('en-IN')}`);
/** ₹4.59L, ₹31k, ₹820: short enough for a sentence. */
export const inrShort = (n: number | null | undefined) => {
  if (n == null) return '—';
  const v = Math.abs(n), sign = n < 0 ? '−' : '';
  if (v >= 1e7) return `${sign}₹${(v / 1e7).toFixed(2)}Cr`;
  if (v >= 1e5) return `${sign}₹${(v / 1e5).toFixed(2)}L`;
  if (v >= 1e3) return `${sign}₹${(v / 1e3).toFixed(v >= 1e4 ? 0 : 1)}k`;
  return `${sign}₹${Math.round(v)}`;
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** 'YYYY-MM' → 'Aug 2026' (or 'Aug'). */
export const monthName = (m: string | null | undefined, year = true) => {
  if (!m) return '—';
  const [y, mm] = m.split('-').map(Number);
  return year ? `${MONTHS[mm - 1]} ${y}` : MONTHS[mm - 1];
};
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;
export const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
/** Today's line in India time: "SUNDAY 20 DEC". */
export const todayLine = () =>
  new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' }).replace(',', '').toUpperCase();

export const useLoad = <T,>(path: string | null, onError: OnError, deps: unknown[] = []) => {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(() => {
    if (!path) return;
    setLoading(true);
    api<T>(path, { business: false })
      .then(setData)
      .catch((e) => onError((e as ApiError).message))
      .finally(() => setLoading(false));
  }, [path, onError]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [load, ...deps]);
  return { data, load, loading, setData };
};

/** Line icons, 24×24, drawn with the current colour. */
export const ICON: Record<string, string> = {
  insight: 'M4 19V9m5 10V5m5 14v-7m5 7V8',
  biz: 'M4 20V9l8-5 8 5v11M9 20v-6h6v6',
  overview: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
  reports: 'M6 3h9l4 4v14H6zM9 13l2 2 4-5',
  subs: 'M4 7h16M4 12h16M4 17h10',
  plans: 'M20 12.5 12.5 20 4 11.5V4h7.5zM8 8h.01',
  preview: 'M3 5h18v11H3zM8 20h8M12 16v4',
  coupons: 'M4 8a2 2 0 0 0 0 4v4h16v-4a2 2 0 0 1 0-4V4H4zM10 4v12',
  ai: 'M12 3v3M12 18v3M3 12h3M18 12h3M7 7h10v10H7zM10 10h4v4h-4z',
  budgets: 'M4 18h16M6 18V10M10 18V6M14 18v-5M18 18V8',
  msg: 'M4 5h16v11H8l-4 4z',
  templates: 'M4 4h16v6H4zM4 14h7v6H4zM15 14h5v6h-5z',
  ok: 'M5 12.5l4.5 4.5L19 7.5',
  sw: 'M7 8h10a4 4 0 0 1 0 8H7a4 4 0 0 1 0-8zM16 12h.01',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1',
  team: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-4-5.6',
  health: 'M3 12h4l3-7 4 14 3-7h4',
  log: 'M6 3h9l4 4v14H6zM9 10h7M9 14h7M9 18h4',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  search: 'M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.2-4.2',
  credit: 'M3 7h18v10H3zM3 11h18M7 15h3',
  trial: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  limits: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
  refund: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  login: 'M10 17l5-5-5-5M15 12H3M14 4h6v16h-6',
  note: 'M5 4h14v12l-4 4H5zM15 20v-4h4',
  refresh: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  close: 'M6 6l12 12M18 6 6 18',
};

export function Icon({ d, size = 20, className }: { d: string; size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={d} />
    </svg>
  );
}

/** iOS-style segmented control with a sliding white pill. */
export function Seg<T extends string>({ options, value, onChange, label, className }: { options: [T, string][]; value: T; onChange: (v: T) => void; label: string; className?: string }) {
  const i = Math.max(0, options.findIndex(([v]) => v === value));
  return (
    <div className={`la-seg ${className ?? ''}`} role="group" aria-label={label} style={{ ['--n' as any]: options.length, ['--i' as any]: i }}>
      <span className="la-seg-pill" aria-hidden="true" />
      {options.map(([v, l]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>
      ))}
    </div>
  );
}

/** A 0–100 ring with the number in the middle. */
export function Ring({ value, size = 96, stroke = 8, color = '#0A64FF', children }: { value: number; size?: number; stroke?: number; color?: string; children?: React.ReactNode }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const t = requestAnimationFrame(() => setShown(Math.max(0, Math.min(100, value))));
    return () => cancelAnimationFrame(t);
  }, [value]);
  const c = 2 * Math.PI * 42;
  return (
    <div className="la-ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r="42" fill="none" stroke="rgba(11,11,15,.08)" strokeWidth={stroke} />
        <circle className="la-arc" cx="50" cy="50" r="42" fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - shown / 100)} transform="rotate(-90 50 50)" />
      </svg>
      <div className="la-ring-n">{children}</div>
    </div>
  );
}

/** iOS switch. */
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} className="la-switch" onClick={() => onChange(!checked)}>
      <span className="la-knob" />
    </button>
  );
}

export const healthColor = (n: number) => (n >= 70 ? '#1E9E5A' : n >= 40 ? '#F26B1D' : '#D9480F');
