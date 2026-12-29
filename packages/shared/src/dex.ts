/** Dex works on the owner's laptop through the Orbit laptop app. Sold on its own, with any plan. */
export const DEX_PRICE_INR = 2499;
export const DEX_JOBS_PER_MONTH = 40;
export const DEX_FREE_JOBS = 3;

export interface DexSettings {
  email: boolean;
  files: boolean;
  browser: boolean;
  /** Any other app on the laptop. */
  other: boolean;
  /** Keep the laptop awake while it is charging. */
  awake: boolean;
  /** Websites Dex may use, as plain domains ("indiamart.com"). */
  sites: string[];
}
export const DEX_DEFAULTS: DexSettings = { email: true, files: true, browser: true, other: false, awake: false, sites: ['google.com', 'bing.com'] };

export const DEX_LIVE = ['queued', 'running', 'paused', 'asking', 'signin'] as const;
export type DexStatus = 'offline' | 'waiting' | (typeof DEX_LIVE)[number] | 'done' | 'stopped' | 'failed' | 'cancelled';
export const dexIsLive = (s: string) => (DEX_LIVE as readonly string[]).includes(s);

/** What Dex must always ask about, plus a new website and a plain question. */
export type DexAskKind = 'send' | 'delete' | 'install' | 'site' | 'question';
export interface DexAsk { id: string; kind: DexAskKind; title: string; to?: string; subject?: string; body?: string; files?: string[]; yes?: string; site?: string }
/** s: to do, doing, done. k 'ok' is the owner's yes: Orbit puts it in and ticks it itself; its own words may be empty. */
export interface DexStep { t: string; s: 0 | 1 | 2; k?: 'ok' }
export interface DexResult { headline?: string; total?: string; facts?: { label: string; value: string }[]; undo?: string }

/** "https://www.Example.com/a" -> "example.com"; null when it is not a website. */
export function dexDomain(raw: string): string | null {
  const s = raw.trim().toLowerCase();
  let host: string;
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/.test(s) && !/^[a-z0-9.-]+:\d+/.test(s) ? s : `https://${s}`);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    host = u.hostname;
  } catch {
    return null;
  }
  host = host.replace(/^www\./, '').replace(/\.$/, '');
  return /^([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host) ? host : null;
}
export const dexSiteAllowed = (host: string, sites: string[]) => sites.some((d) => host === d || host.endsWith(`.${d}`));
