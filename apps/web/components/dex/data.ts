'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { DexAsk, DexResult, DexSettings, DexStatus, DexStep, Sentence } from '@orbit/shared';
import { api, apiBlobUrl, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { ownerLiveQuery, useLive } from '@/lib/live';
import { useLoad } from '@/lib/useLoad';
import { useSession } from '@/lib/session';

export interface DexJob {
  id: string; ask: string; title: string; status: DexStatus; steps: DexStep[] | null; doing: { t: string; n: string | null } | null;
  pending: (Omit<DexAsk, 'kind'> & { kind: DexAsk['kind'] | 'signin' }) | null; result: DexResult | null; error: string | null; actions: number;
  pointer: { x: number; y: number } | null; shotAt: string | null; file: string | null; undone: boolean; repeatId: string | null; at: string; endedAt: string | null;
}
export interface DexLaptop { id: string; name: string; os: string; on: boolean; accepted: boolean; folder: string | null; settings: DexSettings; mine: boolean }
export interface DexRepeat { id: string; title: string; ask: string; dow: number; time: string; enabled: boolean; nextAt: string }
export interface DexMessage { id: string; jobId: string | null; mine: boolean; body: { text?: string; ask?: string } & Partial<Sentence>; at: string }
export interface DexView {
  ready: boolean; timezone: string; laptop: DexLaptop | null; live: DexJob | null; jobs: DexJob[]; messages: DexMessage[]; repeats: DexRepeat[];
  access: { paid: boolean; freeLeft: number; used: number; cap: number; until: string | null; ending: boolean; canBuy: boolean; price: number };
}

/** Everything about Dex, kept fresh: over the live socket, and by asking again while a job runs. */
export function useDex() {
  const { me } = useSession();
  const r = useLoad<DexView>(me ? '/dex' : null);
  const { reload, data } = r;
  useLive(me ? ownerLiveQuery() : null, (e) => { if (e.type === 'dex.changed') void reload(); });
  const every = data?.live ? 4000 : data?.laptop?.mine ? 20_000 : 0;
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') void reload(); };
    const timer = every ? setInterval(look, every) : undefined;
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look); };
  }, [reload, every]);
  return r;
}

/** Do one thing, then show what is true now. Problems come back as words for the owner. */
export function useDo(reload: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ApiError | null>(null);
  const run = useCallback(async (path: string, o: { method?: string; body?: unknown } = {}) => {
    setBusy(true);
    setProblem(null);
    try {
      const out = await api<any>(path, { method: o.method ?? 'POST', body: o.body });
      await reload();
      return out ?? true;
    } catch (e) {
      setProblem(e as ApiError);
      await reload();
      return null;
    } finally {
      setBusy(false);
    }
  }, [reload]);
  return { run, busy, problem, setProblem };
}

/** The newest picture of the laptop's screen (it needs the sign-in, so a plain <img src> cannot fetch it). */
export function useShot(job: DexJob | null | undefined) {
  const [src, setSrc] = useState<string | null>(null);
  const last = useRef<string | null>(null);
  const [id, at] = [job?.id, job?.shotAt];
  useEffect(() => {
    if (!id || !at) return;
    let gone = false;
    apiBlobUrl(`/dex/jobs/${id}/shot`).then((url) => {
      if (gone) return URL.revokeObjectURL(url);
      if (last.current) URL.revokeObjectURL(last.current);
      last.current = url;
      setSrc(url);
    }, () => undefined);
    return () => { gone = true; };
  }, [id, at]);
  useEffect(() => () => { if (last.current) URL.revokeObjectURL(last.current); }, []);
  return src;
}

/** Days and times in the owner's language and the business's own time. */
export function useDexTime(timezone = 'Asia/Kolkata') {
  const { lang } = useI18n();
  const loc = `${lang}-IN`;
  // 4 January 2026 was a Sunday.
  const weekday = (dow: number) => new Intl.DateTimeFormat(loc, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, 0, 4 + dow)));
  const clock = (time: string) => {
    const s = new Intl.DateTimeFormat(loc, { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'UTC' }).format(new Date(`2026-01-04T${time}:00Z`));
    return s.replace(':00', '');
  };
  const today = () => new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: timezone }).format(new Date());
  const day = (iso: string) => {
    const d = (x: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone }).format(x);
    const ago = Math.round((Date.parse(d(new Date())) - Date.parse(d(new Date(iso)))) / 86_400_000);
    const s = ago < 2 ? new Intl.RelativeTimeFormat(loc, { numeric: 'auto' }).format(-ago, 'day')
      : new Intl.DateTimeFormat(loc, { timeZone: timezone, ...(ago < 7 ? { weekday: 'long' } : { day: 'numeric', month: 'short' }) }).format(new Date(iso));
    return s.charAt(0).toLocaleUpperCase(loc) + s.slice(1);
  };
  const date = (iso: string) => new Intl.DateTimeFormat(loc, { timeZone: timezone, day: 'numeric', month: 'long' }).format(new Date(iso));
  return { weekday, clock, day, date, dow: () => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(today()) };
}

/** The laptop's code, from what the camera read (its address) or what was typed. */
export function codeFrom(raw: string): string | null {
  const m = raw.match(/\/dex\/connect\?c=([A-Za-z]{3}\d{3})\b/) ?? raw.replace(/[\s-]/g, '').match(/^([A-Za-z]{3}\d{3})$/);
  return m ? m[1]!.toUpperCase() : null;
}
