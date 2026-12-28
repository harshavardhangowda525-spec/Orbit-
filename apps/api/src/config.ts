import { existsSync } from 'node:fs';
import { join } from 'node:path';

// Load apps/api/.env if present (Node 22 built-in; no dotenv dependency). Tests set their own env.
for (const p of process.env.NODE_ENV === 'test' ? [] : [join(__dirname, '..', '.env'), join(process.cwd(), '.env')]) {
  if (existsSync(p)) {
    try {
      process.loadEnvFile(p);
    } catch {
      /* ignore malformed env file */
    }
    break;
  }
}

function toOrigin(v: string): string {
  try {
    return new URL(v).origin;
  } catch {
    return v;
  }
}

function req(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`Missing environment variable ${name}`);
  return v;
}

/** Cloudflare: one server that sleeps when nobody uses it (cloud/api). */
const onCloudflare = process.env.ORBIT_HOST === 'cloudflare';
/** A host that sleeps between requests. Vercel only names itself when the project allows it, so ORBIT_HOST=vercel says it outright. */
export const sleepyHost = onCloudflare || !!process.env.VERCEL || process.env.ORBIT_HOST === 'vercel';

export const config = {
  env: process.env.NODE_ENV ?? 'development',
  port: Number(process.env.PORT ?? 4000),
  databaseUrl: req('DATABASE_URL', 'postgres://orbit_app:orbit_app_dev@localhost:5432/orbit'),
  databaseAdminUrl: req('DATABASE_ADMIN_URL', 'postgres://orbit_admin:orbit_admin_dev@localhost:5432/orbit'),
  databaseMigrationUrl: req('DATABASE_MIGRATION_URL', 'postgres://orbit_migrator:orbit_migrator_dev@localhost:5432/orbit'),
  jwtSecret: req('JWT_SECRET', 'dev-only-secret-change-me'),
  // Browsers send only scheme://host[:port], so "https://x.onrender.com/" or ".../login" is trimmed to that.
  webOrigins: (process.env.WEB_ORIGIN ?? 'http://localhost:3000').split(',').map((s) => s.trim()).filter(Boolean).map(toOrigin),
  publicBaseUrl: (process.env.PUBLIC_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, ''),
  googleClientId: process.env.GOOGLE_CLIENT_ID ?? '',
};

if (config.env === 'production' && config.jwtSecret.startsWith('dev-only')) {
  throw new Error('JWT_SECRET must be set in production');
}

export const runtime = {
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  /** "bullmq" runs background jobs on Redis; "db" keeps them in Postgres (Vercel and Cloudflare, which have no always-on server); "inline" in memory (tests). */
  jobsMode: (process.env.JOBS_MODE ?? (process.env.NODE_ENV === 'test' ? 'inline' : sleepyHost ? 'db' : 'bullmq')) as 'bullmq' | 'db' | 'inline',
  /** "redis" fans live updates out across API instances; "db" does it through Postgres (Vercel); "local" is single-process (Cloudflare, tests). */
  realtimeMode: (process.env.REALTIME_MODE ?? (process.env.NODE_ENV === 'test' ? 'local' : onCloudflare ? 'local' : sleepyHost ? 'db' : 'redis')) as 'redis' | 'db' | 'local',
  /** AI_PROVIDER if set; otherwise whichever key is present (Groq, then Claude), else the offline demo brain. */
  aiProvider: (process.env.AI_PROVIDER?.trim() ||
    (process.env.GROQ_API_KEY ? 'groq' : process.env.ANTHROPIC_API_KEY ? 'claude' : process.env.NODE_ENV === 'test' ? 'fake' : 'claude')).toLowerCase() as 'claude' | 'groq' | 'fake',
  aiModel: process.env.AI_MODEL ?? 'claude-opus-5-5',
  /** 32-byte key (base64) for encrypting Power tokens. */
  powersKey: process.env.POWERS_ENCRYPTION_KEY ?? '',
  googleClientSecret: process.env.GOOGLE_CLIENT_SECRET ?? '',
  googleRedirectUri: process.env.GOOGLE_REDIRECT_URI ?? 'http://localhost:4000/powers/oauth/callback',
  webBaseUrl: (process.env.WEB_BASE_URL ?? process.env.PUBLIC_BASE_URL ?? 'http://localhost:3000').replace(/\/$/, ''),
  /** Development: messages to channels that are not connected are recorded as sent (not delivered). */
  devDeliver: process.env.DEV_DELIVER === 'true',
};

/** TLS to Postgres: "off" (local), "require" (encrypted; hosted pools such as Supabase), "verify" (also checks DATABASE_CA_CERT). */
export function pgSsl(): false | { rejectUnauthorized: boolean; ca?: string } {
  const mode = process.env.DATABASE_SSL ?? 'off';
  if (mode === 'require') return { rejectUnauthorized: false };
  if (mode === 'verify') return { rejectUnauthorized: true, ca: process.env.DATABASE_CA_CERT?.replace(/\\n/g, '\n') };
  return false;
}

/**
 * Sign-in: "orbit" (Orbit's own email + password, for local development) or "workos".
 * Sites still set to "supabase" count as "workos": without its keys sign-in stays shut, never falls back to "orbit".
 * Read live so tests can switch.
 */
export const auth = {
  get provider(): 'orbit' | 'workos' {
    return (process.env.AUTH_PROVIDER || 'orbit') === 'orbit' ? 'orbit' : 'workos';
  },
  get workosKey() {
    return process.env.WORKOS_API_KEY ?? '';
  },
  get workosClientId() {
    return process.env.WORKOS_CLIENT_ID ?? '';
  },
  /** Only for tests: another address for WorkOS's API. */
  get workosApi() {
    return process.env.NODE_ENV === 'production' ? '' : (process.env.WORKOS_API_URL ?? '');
  },
  get adminEmails() {
    return (process.env.PLATFORM_ADMIN_EMAILS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  },
};
