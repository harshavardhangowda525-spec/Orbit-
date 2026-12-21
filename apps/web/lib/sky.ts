'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { DARK_THEMES, themeOf, type ThemeKey } from '@orbit/shared';

const KEY = 'orbit.theme';

/** Which backdrop a theme sits on: Liquid glass (default), a dark sky, or flat Orbit (light). */
export function skyOf(theme?: string | null): 'liquid' | 'dark' | 'flat' {
  const th = themeOf(theme);
  if (th === 'light') return 'flat';
  if (th && (DARK_THEMES as readonly string[]).includes(th)) return 'dark';
  return 'liquid';
}

/*
 * The look this phone shows right now, shared by every screen. The Bridge sets it
 * from the owner's saved choice; the look button sets it the moment it is tapped
 * (before the server answers), so the whole app changes at once.
 */
let current: ThemeKey | null = null;
let loaded = false;
const subs = new Set<() => void>();
const read = (): ThemeKey | null => {
  if (!loaded && typeof window !== 'undefined') {
    loaded = true;
    try {
      current = themeOf(localStorage.getItem(KEY));
    } catch {
      /* private mode: Liquid */
    }
  }
  return current;
};

/** Show this look everywhere now, and remember it on this phone. */
export function setLook(theme: ThemeKey) {
  loaded = true;
  current = theme;
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    /* private mode: kept for this visit */
  }
  subs.forEach((f) => f());
}

/** The look shown now (Liquid until anything is known). */
export function useLook(): ThemeKey {
  return useSyncExternalStore((f) => { subs.add(f); return () => void subs.delete(f); }, () => read() ?? 'liquid', () => 'liquid');
}

/**
 * The page's sky class (`sky-liquid`, `sky-dark` or `sky-flat`), added next to
 * `space-theme`. The Bridge passes the owner's saved theme in, which becomes the
 * look for every screen; other screens follow the current look.
 */
export function useSky(theme?: string | null): string {
  const saved = themeOf(theme);
  useEffect(() => {
    if (saved && saved !== read()) setLook(saved);
  }, [saved]);
  const look = useLook();
  return `sky-${skyOf(look)}`;
}
