'use client';

import './welcome.css';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useI18n } from '@/lib/i18n';
import { homeFor, useSession } from '@/lib/session';
import { Agent, Btn, List, Row, agentColor } from '@/components/ui/Ui';
import { OpenPage, OpenTop, Title } from '@/components/ui/Open';

const CREW = ['aria', 'vox', 'nudge', 'ledger', 'spark', 'muse', 'khata'];

/** The first screen: what Orbit does, in one look. Signed-in owners go straight to their home. */
export default function Welcome() {
  const { t } = useI18n();
  const { me, loading } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!loading && me) router.replace(homeFor(me));
  }, [loading, me, router]);
  return (
    <OpenPage className="wl" foot={
      <>
        <Btn href="/login?mode=signup" data-testid="welcome-start">{t('welcome.start')}</Btn>
        <Btn kind="text" href="/login">{t('welcome.have')}</Btn>
      </>
    }>
      <OpenTop brand />
      <div className="wl-orbit" role="img" aria-label={t('welcome.orbit_label')}>
        <svg width="232" height="212" viewBox="0 0 232 212" aria-hidden><circle className="path" cx="116" cy="106" r="92" /><circle className="core" cx="116" cy="106" r="50" /><circle cx="116" cy="106" r="13" fill="#0a64ff" /></svg>
        {CREW.map((a, i) => {
          const r = (i / CREW.length) * Math.PI * 2;
          return <span key={a} aria-hidden style={{ left: 116 + 92 * Math.sin(r), top: 106 - 92 * Math.cos(r), background: agentColor(a), animationDelay: `${0.1 + i * 0.06}s` }}>{a[0]!.toUpperCase()}</span>;
        })}
      </div>
      <Title sub={t('welcome.sub')}>{t('welcome.title1')}</Title>
      <List>{['aria', 'ledger', 'khata'].map((a) => <Row key={a} lead={<Agent agent={a} size={36} />} t={a[0]!.toUpperCase() + a.slice(1)} sub={t(`welcome.does.${a}`)} />)}</List>
    </OpenPage>
  );
}
