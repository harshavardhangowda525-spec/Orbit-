'use client';

import { createContext, useContext } from 'react';
import type { BridgeData, View } from './bridge-types';

/** Where the owner is inside the Bridge: a view, and maybe a page inside it. All of it lives in the address. */
export interface Route { view: View; section?: string; id?: string; agent?: string }
export const routeUrl = (r: Route) => {
  if (r.view === 'today') return '/bridge';
  if (r.view === 'inbox') return '/inbox';
  const q = new URLSearchParams({ view: r.view });
  for (const k of ['section', 'id', 'agent'] as const) if (r[k]) q.set(k, r[k]!);
  return `/bridge?${q}`;
};

interface Nav {
  route: Route;
  /** Open a page. A tab replaces where you are; anything else can be left with Back (also the phone's own). */
  go: (r: Route, how?: { replace?: boolean; menu?: boolean }) => void;
  back: () => void;
  phone: boolean;
  data: BridgeData | null;
  reload: () => void;
}
export const BridgeNav = createContext<Nav | null>(null);
export function useBridgeNav(): Nav {
  const n = useContext(BridgeNav);
  if (!n) throw new Error('useBridgeNav outside the Bridge');
  return n;
}
