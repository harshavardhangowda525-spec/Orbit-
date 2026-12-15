'use client';

import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { needsTerms, useSession } from '@/lib/session';

/** Signed-in screens that need the current Terms first. Public pages (customer chat, booking links, /terms) never do. */
const GATED = ['/bridge', '/onboarding', '/inbox', '/chat', '/books', '/manage', '/admin', '/print'];

/** Sends an owner who has not agreed to the current Terms to /agree, from any signed-in screen. */
export function TermsGate() {
  const { me, loading } = useSession();
  const path = usePathname() ?? '';
  const router = useRouter();
  useEffect(() => {
    if (loading || !needsTerms(me)) return;
    if (GATED.some((p) => path === p || path.startsWith(`${p}/`))) router.replace(`/agree?next=${encodeURIComponent(path)}`);
  }, [loading, me, path, router]);
  return null;
}
