'use client';

import '@/app/bridge/bridge.css';
import { useEffect, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { AppNav, type NavKey } from '@/components/AppNav';
import { SpaceBackdrop } from '@/components/SpaceBackdrop';
import { useSession } from '@/lib/session';
import { useSky } from '@/lib/sky';

/** A signed-in page outside the Bridge: the owner's look, the navigation, and the page itself once the business is known. */
export function AppPage({ active, badges, whiteLabel, noDock, noAsk, className = '', testId, anyone, children }: {
  active: NavKey; badges?: Partial<Record<NavKey, number>>; whiteLabel?: boolean; noDock?: boolean; noAsk?: boolean; className?: string; testId?: string;
  /** Also for people with no shop yet, or whose only page is My day: no side menu for them. */
  anyone?: boolean; children: ReactNode;
}) {
  const sky = useSky();
  const { me, business, loading } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!loading && !me) router.replace('/login');
  }, [loading, me, router]);
  const nav = !!me?.impersonation || (!!business && (!anyone || business.role !== 'staff'));
  return (
    <main className={`br ${nav ? 'has-nav' : ''} space-theme ${sky} ${noDock ? 'no-dock' : ''} ${className}`} data-testid={testId}>
      <SpaceBackdrop variant="app" />
      {nav && <AppNav active={active} badges={badges} whiteLabel={whiteLabel} noDock={noDock} noAsk={noAsk} />}
      {(anyone ? me : business || me?.impersonation) && children}
    </main>
  );
}
