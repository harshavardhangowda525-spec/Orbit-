'use client';

import { useSyncExternalStore } from 'react';
import { publicEnv } from './env';

/**
 * The server can be asleep (hosting that sleeps when idle) or restarting. This
 * nudges it until it answers, once for the whole page however many screens ask,
 * and lets the UI say "Waking Orbit up…" meanwhile.
 */
export type WakeState = 'ok' | 'waking' | 'down';

const AWAKE_FOR = 10 * 60_000; // it sleeps after about 15 idle minutes, so an answer is good for 10
const QUIET = 2500; // an awake server answers well within this: say nothing
const TRY_MS = 25_000;
const GIVE_UP = 150_000;

let state: WakeState = 'ok';
let awakeAt = 0;
let running: Promise<boolean> | null = null;
let answered: (() => void) | null = null;
const listeners = new Set<() => void>();
const set = (s: WakeState) => {
  if (s === state) return;
  state = s;
  listeners.forEach((l) => l());
};

const health = () => `${publicEnv('API_URL') || 'http://localhost:4000'}/health`;
const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Any answer from the server means it is up. */
export function markAwake() {
  awakeAt = Date.now();
  answered?.();
  set('ok');
}

/** Resolves true once the server answers, false if it stays silent (or this device is offline). `again`: do not trust the last answer. */
export function wakeServer(again = false): Promise<boolean> {
  if (running) return running;
  if (again) awakeAt = 0;
  if (Date.now() - awakeAt < AWAKE_FOR) return Promise.resolve(true);
  if (offline()) return Promise.resolve(false);
  const started = Date.now();
  let up = false;
  const signal = new Promise<void>((r) => { answered = () => { up = true; r(); }; });
  const notice = setTimeout(() => set('waking'), QUIET);
  running = (async () => {
    while (!up && !offline() && Date.now() - started < GIVE_UP) {
      const answer = fetch(health(), { cache: 'no-store', signal: AbortSignal.timeout(TRY_MS) }).then((r) => { if (r.ok) up = true; }).catch(() => undefined);
      await Promise.race([answer, signal]);
      if (!up) await Promise.race([new Promise((r) => setTimeout(r, 2000)), signal]);
    }
    return up;
  })().finally(() => {
    clearTimeout(notice);
    answered = null;
    running = null;
    if (up) markAwake();
    else set(offline() ? 'ok' : 'down');
  });
  return running;
}

export function useWake(): WakeState {
  return useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => state, () => 'ok' as WakeState);
}
