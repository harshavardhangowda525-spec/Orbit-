import { NextResponse, type NextRequest } from 'next/server';

/**
 * One codebase, two hosted sites (ORBIT_SURFACE, read when the server runs):
 * - "app":   the business app. The admin console is not here at all.
 * - "admin": the admin console's own site. Its front door is the console sign-in;
 *            the business app's welcome, login and setup pages send you there.
 *            (Viewing a business from the console still opens its screens here.)
 * Unset (local development): both, as before.
 */
export function middleware(req: NextRequest) {
  const surface = process.env.ORBIT_SURFACE;
  const p = req.nextUrl.pathname;
  if (surface === 'app' && (p === '/admin' || p.startsWith('/admin/'))) return NextResponse.redirect(new URL('/', req.url));
  if (surface === 'admin' && (p === '/' || p === '/login' || p.startsWith('/onboarding'))) return NextResponse.redirect(new URL('/admin', req.url));
  return NextResponse.next();
}

export const config = { matcher: ['/', '/admin', '/admin/:path*', '/login', '/onboarding', '/onboarding/:path*'] };
