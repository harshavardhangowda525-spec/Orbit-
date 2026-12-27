'use client';

import { Suspense, useEffect, useState, type ReactNode } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useI18n } from '@/lib/i18n';
import { haptic } from '@/components/motion/Kit';
import { Btn, Ic, List, Row, Tile } from '@/components/ui/Ui';
import { Done, OpenPage, Title } from '@/components/ui/Open';
import { timeAgo } from '@/lib/time';
import { codeFrom } from '@/components/dex/data';

export default function DexConnect() {
  return <Suspense fallback={<OpenPage busy>{null}</OpenPage>}><Approve /></Suspense>;
}
const Pc = () => <span className="op-done blue" aria-hidden><Ic n="pc" size={38} /></span>;

/** The phone, after scanning the laptop's code: give this laptop to Dex? */
function Approve() {
  const { t } = useI18n();
  const { me, loading } = useSession();
  const router = useRouter();
  const code = codeFrom(useSearchParams().get('c') ?? '');
  const [peek, setPeek] = useState<{ name: string; at: string } | null>(null);
  const [state, setState] = useState<'loading' | 'ask' | 'busy' | 'done' | 'denied' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!loading && !me) router.replace(`/login?next=${encodeURIComponent(`/dex/connect?c=${code ?? ''}`)}`);
  }, [loading, me, router, code]);
  useEffect(() => {
    if (loading || !me) return;
    const bad = (e?: unknown) => { setError(e instanceof ApiError && !['code_expired', 'invalid_input'].includes(e.code) ? e.message : t('dex.r.expired')); setState('error'); };
    if (!code) return bad();
    api<{ name: string; at: string }>('/dex/laptop/peek', { body: { code } }).then((p) => { setPeek(p); setState((s) => (s === 'loading' ? 'ask' : s)); }, bad);
  }, [loading, me, code, t]);
  const answer = async (allow: boolean) => {
    setState('busy');
    try {
      await api('/dex/laptop/connect', { body: { code, allow } });
      haptic(allow ? 18 : 8);
      setState(allow ? 'done' : 'denied');
    } catch (e) {
      setError(e instanceof ApiError && e.code !== 'code_expired' ? e.message : t('dex.r.expired'));
      setState('error');
    }
  };
  const page = (icon: ReactNode, title: string, sub: string | null, foot: ReactNode, body?: ReactNode, id?: string) => (
    <OpenPage testId="dex-connect" foot={foot}><div className="op-hero" data-testid={id}>{icon}<Title center sub={sub}>{title}</Title></div>{body}</OpenPage>
  );
  if (state === 'done') return page(<Done />, t('dex.r.ok'), t('dex.r.ok_sub', { name: peek?.name ?? '' }), <Btn href="/dex">{t('dex.r.go')}</Btn>, undefined, 'dex-connected');
  if (state === 'denied') return page(<Pc />, t('dex.r.denied'), t('dex.r.denied_sub'), <Btn href="/dex">{t('dex.r.go')}</Btn>);
  if (state === 'error') return page(<Pc />, t('dex.r.bad'), error, <Btn href="/dex/pair?scan">{t('dex.r.again')}</Btn>, undefined, 'dex-connect-error');
  if (state === 'loading' || !peek) return <OpenPage testId="dex-connect" busy><div className="u-sk" style={{ height: 260 }} /></OpenPage>;
  return page(<Pc />, t('dex.r.ask'), null, (
    <>
      <Btn disabled={state === 'busy'} onClick={() => answer(true)} data-testid="dex-allow">{t('dex.r.yes')}</Btn>
      <Btn kind="bad" disabled={state === 'busy'} onClick={() => answer(false)} data-testid="dex-deny">{t('dex.r.no')}</Btn>
    </>
  ), (
    <>
      <List><Row lead={<Tile n="pc" />} t={peek.name} sub={t('link.approve.asked', { ago: timeAgo(peek.at, t) })} /></List>
      <p className="u-err">{t('dex.r.warn')}</p>
    </>
  ));
}
