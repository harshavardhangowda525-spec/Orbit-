'use client';

import { useEffect, useState } from 'react';
import { DARK_THEMES } from '@orbit/shared';

const KEY = 'orbit.theme';
export const THEME_PREVIEW = 'orbit:theme-preview';

/**
 * Show a theme at once, before the server has saved it, so the theme wipe
 * reveals the new look straight away. Pass null to drop the preview (after
 * the saved theme has loaded, or if saving failed).
 */
export function previewTheme(theme: string | null) {
  window.dispatchEvent(new CustomEvent<string | null>(THEME_PREVIEW, { detail: theme }));
}

/** Which backdrop a theme sits on: Liquid glass (default), a dark sky, or flat Light. */
export function skyOf(theme?: string | null): 'liquid' | 'dark' | 'flat' {
  if (theme === 'light') return 'flat';
  if (theme && (DARK_THEMES as readonly string[]).includes(theme)) return 'dark';
  return 'liquid';
}

/**
 * The page's sky class (`sky-liquid`, `sky-dark` or `sky-flat`), added next to
 * `space-theme`. The Bridge knows the owner's theme and passes it in (and
 * remembers it on this phone); other screens use the remembered one, so a
 * Space owner's Inbox stays dark too. Liquid until anything is known.
 */
export function useSky(theme?: string | null): string {
  const [stored, setStored] = useState<string | null>(null);
  useEffect(() => {
    try {
      if (theme) localStorage.setItem(KEY, theme);
      else setStored(localStorage.getItem(KEY));
    } catch {
      /* private mode: Liquid */
    }
  }, [theme]);
  return `sky-${skyOf(theme ?? stored)}`;
}
