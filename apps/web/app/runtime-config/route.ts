/**
 * Public settings for the browser, read from the server's environment at request
 * time (so one Docker image works on any host). Only values that are safe to be
 * public belong here: never secrets.
 */
export const dynamic = 'force-dynamic';

export function GET() {
  const env = {
    API_URL: process.env.ORBIT_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? '',
    // The sign-in buttons to show; take one out until its keys are ready in WorkOS.
    AUTH_SOCIAL: process.env.AUTH_SOCIAL ?? 'google,microsoft,apple',
    // Razorpay's Key ID (never the secret) is public.
    RAZORPAY_KEY_ID: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID ?? process.env.ORBIT_RAZORPAY_KEY_ID ?? process.env.RAZORPAY_KEY_ID ?? '',
    // Where people write for help or about their data (shown on Account and Privacy).
    SUPPORT_EMAIL: process.env.ORBIT_SUPPORT_EMAIL ?? '',
  };
  return new Response(`window.__ORBIT_ENV=${JSON.stringify(env).replace(/</g, '\\u003c')};`, {
    headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'public, max-age=60' },
  });
}
