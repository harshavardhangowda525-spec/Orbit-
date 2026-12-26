'use client';

import { api } from './api';
import { publicEnv } from './env';

export const SOCIAL = ['google', 'microsoft', 'apple'] as const;
export type Social = (typeof SOCIAL)[number];

/** The sign-in buttons to show (AUTH_SOCIAL on orbit-web; all three unless told otherwise). */
export const socialShown = (): Social[] => {
  const on = publicEnv('AUTH_SOCIAL').split(',').map((s) => s.trim().toLowerCase());
  return SOCIAL.filter((s) => on.includes(s));
};

const KEY = 'orbit.social';
const LIFE = 15 * 60_000;
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));

/**
 * Leaves for Google, Microsoft or Apple. This browser keeps a secret (PKCE) and a
 * random state, so the code that comes back works here and nowhere else.
 */
export async function leaveFor(provider: Social): Promise<void> {
  const verifier = random();
  const state = random();
  const challenge = b64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const { url } = await api<{ url: string }>('/auth/social/start', { body: { provider, state, challenge }, business: false });
  localStorage.setItem(KEY, JSON.stringify({ verifier, state, at: Date.now() }));
  window.location.assign(url);
}

/** The secret for the sign-in that just came back; null when this browser did not start it. Works once. */
export function takeVerifier(state: string | null): string | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    localStorage.removeItem(KEY);
    return s && state && s.state === state && Date.now() - s.at < LIFE ? s.verifier : null;
  } catch {
    return null;
  }
}
