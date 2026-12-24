'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useI18n } from '@/lib/i18n';
import { haptic } from '@/components/motion/Kit';
import { Btn, Ic, List, Row, Tile } from '@/components/ui/Ui';
import { Done, OpenPage, Title } from '@/components/ui/Open';
import { timeAgo } from '@/components/bridge/Feed';

export default function LinkPage() {
  return (
    <Suspense fallback={<OpenPage busy>{null}</OpenPage>}>
      <Approve />
    </Suspense>
  );
}

const Pc = () => <span className="op-done blue" aria-hidden><Ic n="pc" size={38} /></span>;

/**
 * The phone, after scanning the computer's code: "Sign in on this computer?"
 * Yes signs it in as you; "Not me" turns it away.
 */
function Approve() {
  const { t } = useI18n();
  const { me, loading } = useSession();
  const router = useRouter();
  const code = (useSearchParams().get('c') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const [peek, setPeek] = useState<{ label: string; at: string } | null>(null);
  const [state, setState] = useState<'loading' | 'ask' | 'busy' | 'done' | 'denied' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !me) router.replace(`/login?next=${encodeURIComponent(`/link?c=${code}`)}`);
  }, [loading, me, router, code]);

  useEffect(() => {
    if (loading || !me) return;
    if (code.length !== 6) {
      setError(t('link.approve.bad_code'));
      setState('error');
      return;
    }
    api<{ label: string; at: string }>('/link/peek', { method: 'POST', body: { code }, business: false })
      .then((p) => { setPeek(p); setState('ask'); })
      .catch((e) => { setError(e instanceof ApiError && e.code === 'code_expired' ? t('link.approve.expired') : e instanceof ApiError ? e.message : t('link.approve.bad_code')); setState('error'); });
  }, [loading, me, code, t]);

  const answer = async (allow: boolean) => {
    setState('busy');
    try {
      await api('/link/approve', { method: 'POST', body: { code, allow } });
      haptic(allow ? 18 : 8);
      setState(allow ? 'done' : 'denied');
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'code_expired' ? t('link.approve.expired') : e instanceof ApiError ? e.message : t('link.approve.bad_code'));
      setState('error');
    }
  };

  const back = <Btn kind="text" href="/chat">{t('link.approve.back')}</Btn>;
  const page = (testId: string | undefined, icon: React.ReactNode, title: string, sub: string | null, foot: React.ReactNode, body?: React.ReactNode) => (
    <OpenPage testId="link-page" foot={foot}>
      <div className="op-hero" data-testid={testId}>{icon}<Title center sub={sub}>{title}</Title></div>
      {body}
    </OpenPage>
  );
  if (state === 'done') return page('link-done', <Done />, t('link.approve.done'), t('link.approve.done_sub', { label: peek?.label ?? '' }), <><Btn href="/devices">{t('link.approve.see_all')}</Btn>{back}</>);
  if (state === 'denied') return page('link-denied', <Pc />, t('link.approve.turned_away'), t('link.approve.turned_away_sub'), <Btn href="/chat">{t('link.approve.back')}</Btn>);
  if (state === 'error') return page('link-error', <Pc />, t('link.approve.oops'), error, <><Btn href="/devices">{t('link.approve.scan_again')}</Btn>{back}</>);
  if (state === 'loading' || !peek) return <OpenPage testId="link-page" busy><div className="u-sk" style={{ height: 260 }} /></OpenPage>;
  return page(undefined, <Pc />, t('link.approve.title'), null, (
    <>
      <Btn disabled={state === 'busy'} onClick={() => answer(true)} data-testid="link-allow">{t('link.approve.yes')}</Btn>
      <Btn kind="bad" disabled={state === 'busy'} onClick={() => answer(false)} data-testid="link-deny">{t('link.approve.not_me')}</Btn>
    </>
  ), (
    <>
      <List><Row lead={<Tile n="pc" />} t={peek.label} sub={t('link.approve.asked', { ago: timeAgo(peek.at, t) })} data-testid="link-label" /></List>
      <p className="u-err">{t('link.approve.warn')}</p>
    </>
  ));
}
