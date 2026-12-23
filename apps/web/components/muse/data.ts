'use client';

import { useCallback, useEffect } from 'react';
import type { Sentence } from '@orbit/shared';
import { apiBlobUrl } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { ownerLiveQuery, useLive } from '@/lib/live';
import { useLoad } from '@/lib/useLoad';

export type Place = 'instagram' | 'facebook' | 'google';
export interface Tint { bg: string; ink: string; full: boolean }
export interface MusePhoto { id: string; fileId: string; label: string | null; face: boolean | null; tint: Tint | null }
export type PostStatus = 'draft' | 'approved' | 'posting' | 'posted' | 'share' | 'held' | 'failed' | 'skipped' | 'expired';
export interface MusePost {
  id: string; kind: string; title: Sentence; why: Sentence; headline: string; caption: string; words: Record<string, string>; tone: string;
  at: string; status: PostStatus; targets: Place[]; hold: string | null; postedAt: string | null; pictureId: string | null; photo: MusePhoto | null;
  places: { place: Place; state: string; url: string | null }[]; shareText?: string;
}
export interface Account { place: Place; connected: boolean; account: string | null }
export interface Week {
  name: string; onPlan: boolean; enabled: boolean; planned: boolean; timezone: string; language: string; limit: { cap: number | null; used: number };
  accounts: Account[]; ready: number; posts: MusePost[]; days: { date: string; today: boolean; posts: string[]; closed: boolean; reason: string | null }[];
}

/** One Muse resource, refetched whenever something about the posts changes (another phone, a post going out). */
export function useMuse<T>(path: string | null) {
  const r = useLoad<T>(path);
  useLive(path ? ownerLiveQuery() : null, (e) => { if (e.type === 'muse.changed') void r.reload(); });
  // The phone may have been asleep while a post went out.
  const { reload } = r;
  useEffect(() => {
    const seen = () => document.visibilityState === 'visible' && void reload();
    document.addEventListener('visibilitychange', seen);
    return () => document.removeEventListener('visibilitychange', seen);
  }, [reload]);
  return r;
}

/** "Thu 11:00 am", in the business's own time. */
export function useWhen(timezone = 'Asia/Kolkata') {
  const { lang } = useI18n();
  return useCallback((iso: string, long = false) => {
    const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(`${lang}-IN`, { timeZone: timezone, ...o }).format(new Date(iso));
    return `${f({ weekday: long ? 'long' : 'short' })} ${f({ hour: 'numeric', minute: '2-digit', hour12: true })}`;
  }, [lang, timezone]);
}

/** "Instagram and Facebook", or that the owner shares it. */
export function usePlaces() {
  const { t } = useI18n();
  return useCallback((targets: Place[]) => {
    const names = targets.map((p) => t(`muse.p.${p}`));
    if (!names.length) return t('muse.p.self');
    return names.length === 1 ? names[0] : t('muse.p.and', { a: names.slice(0, -1).join(', '), b: names[names.length - 1] });
  }, [t]);
}

// ------------------------------------------------------------ pictures

const images = new Map<string, Promise<HTMLImageElement>>();
/** A stored photo as a decoded image (it needs the sign-in, so a plain <img src> cannot fetch it). */
export function loadImage(fileId: string): Promise<HTMLImageElement> {
  let p = images.get(fileId);
  if (!p) {
    p = apiBlobUrl(`/files/${fileId}`).then(async (url) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    });
    p.catch(() => images.delete(fileId));
    images.set(fileId, p);
  }
  return p;
}

/** Colours that suit a photo: a soft block of its main colour, or white words on the photo itself when its top is dark and calm. */
export function tintOf(img: CanvasImageSource & { width: number; height: number }): Tint | null {
  const W = 24;
  const H = 26;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g || !img.width) return null;
  g.drawImage(img, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data;
  let hx = 0; let hy = 0; let vivid = 0; let topSum = 0; let topMax = 0; let topN = 0;
  for (let i = 0; i < W * H; i++) {
    const [r, gg, b] = [d[i * 4] / 255, d[i * 4 + 1] / 255, d[i * 4 + 2] / 255];
    const max = Math.max(r, gg, b);
    const chroma = max - Math.min(r, gg, b);
    if (chroma > 0) {
      const h = (max === r ? ((gg - b) / chroma + 6) % 6 : max === gg ? (b - r) / chroma + 2 : (r - gg) / chroma + 4) * (Math.PI / 3);
      // The colour people notice is the strongest one, not the average grey of the room.
      hx += Math.cos(h) * chroma ** 2;
      hy += Math.sin(h) * chroma ** 2;
      if (chroma > 0.16) vivid++;
    }
    if (i < W * 9) {
      const l = 0.2126 * r + 0.7152 * gg + 0.0722 * b;
      topSum += l;
      topMax = Math.max(topMax, l);
      topN++;
    }
  }
  if (topSum / topN < 0.34 && topMax < 0.5) return { bg: '#26262b', ink: '#ffffff', full: true };
  const hue = Math.atan2(hy, hx) * (180 / Math.PI);
  const s = vivid > W * H * 0.04 ? 0.62 : 0.14;
  return { bg: hex(hue, s, 0.88), ink: hex(hue, s, 0.17), full: false };
}
function hex(h: number, s: number, l: number) {
  const f = (n: number) => {
    const k = (n + (((h % 360) + 360) % 360) / 30) % 12;
    return Math.round((l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** Colours for photos about to be uploaded. */
export const tintsFor = (files: Blob[]) => Promise.all(files.map((f) => createImageBitmap(f).then(tintOf, () => null)));

// ------------------------------------------------------------ the review pile

/** What was decided in this sitting, so "2 of 3" and the summary survive a trip to the Change screen. */
export const sitting: { at: number; done: { post: MusePost; yes: boolean }[]; reset: () => void } = { at: 0, done: [], reset() { this.done = []; } };
