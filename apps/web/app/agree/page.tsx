'use client';

import './agree.css';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { TERMS_DATE, TERMS_VERSION } from '@orbit/shared';
import { TermsText } from '@/components/legal/TermsText';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Btn, List, Row, Sheet, Tile, type IconName } from '@/components/ui/Ui';
import { OpenPage, Tick, Title } from '@/components/ui/Open';
import { homeFor, needsTerms, useSession } from '@/lib/session';

const POINTS: [string, IconName][] = [['p1', 'chat'], ['p2', 'shield'], ['p3', 'card'], ['p4', 'down']];
const CHECKS = ['c1', 'c2', 'c3', 'c4'] as const;

/** Consent screen: the owner agrees to the current Terms before using Orbit (and again when they change). */
export default function Agree() {
  const { t } = useI18n();
  const { me, loading, refresh, signOut } = useSession();
  const router = useRouter();
  const [on, setOn] = useState([false, false, false, false]);
  const [hint, setHint] = useState(0);
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = on[0] && on[1] && on[2];
  const updated = !!me?.user.termsVersion && me.user.termsVersion !== TERMS_VERSION;

  const next = () => {
    let n: string | null = null;
    try { n = new URLSearchParams(window.location.search).get('next'); } catch { /* no window */ }
    return n && /^\/[a-z]/.test(n) && !n.startsWith('/agree') ? n : null;
  };

  useEffect(() => {
    if (loading) return;
    if (!me) router.replace('/login');
    else if (!needsTerms(me)) router.replace(next() ?? homeFor(me));
  }, [loading, me, router]);

  async function agree() {
    if (!ready) {
      setHint((h) => h + 1);
      requestAnimationFrame(() => document.querySelector('[data-need]')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api('/auth/terms', { body: { version: TERMS_VERSION, customerConsent: true, aiAcknowledged: true, marketing: on[3] }, business: false });
      const m = await refresh();
      router.replace(next() ?? homeFor(m));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('chat.error'));
      setBusy(false);
    }
  }

  if (loading || !me) return <OpenPage busy>{null}</OpenPage>;

  return (
    <OpenPage className="ag2" foot={
      <>
        {hint > 0 && !ready && <p className="u-err" role="alert">{t('agree.need_ticks')}</p>}
        {error && <p className="u-err" role="alert">{error}</p>}
        <Btn aria-disabled={!ready || busy} className={ready ? '' : 'wait'} data-testid="agree-continue" onClick={agree}>{busy && <span className="op-spin" aria-hidden />}{t('agree.continue')}</Btn>
      </>
    }>
      <Title sub={t('agree.sub')}>{t(updated ? 'agree.title_updated' : 'agree.title')}</Title>
      <List>{POINTS.map(([k, icon]) => <Row key={k} lead={<Tile n={icon} />} t={t(`agree.${k}.t`)} sub={t(`agree.${k}.s`)} />)}</List>
      <List className={hint ? 'shake' : ''} key={hint}>
        {CHECKS.map((c, i) => (
          <button key={c} type="button" role="checkbox" aria-checked={on[i]} data-testid={`agree-${c}`} data-need={hint > 0 && i < 3 && !on[i] ? '' : undefined}
            className="u-row sub plain" onClick={() => setOn((o) => o.map((v, j) => (j === i ? !v : v)))}>
            <span className="u-row-in">
              <span className="u-row-tx"><span className="u-row-t">{t(`agree.${c}`)}</span>{i > 1 && <span className="u-row-s">{i === 3 ? t('agree.optional') : t('agree.c3.s')}</span>}</span>
              <Tick on={on[i]!} />
            </span>
          </button>
        ))}
      </List>
      <List>
        <Row plain t={t('agree.read_full')} onClick={() => setSheet(true)} />
        <Row plain t={t('agree.sign_out')} go={false} onClick={signOut} />
      </List>
      <p className="op-small">{t('agree.version_note', { version: TERMS_VERSION, date: TERMS_DATE })}</p>
      {sheet && (
        <Sheet title={t('terms.title')} onClose={() => setSheet(false)}>
          <div className="lt-text"><TermsText /></div>
          <Btn kind="soft" onClick={() => setSheet(false)}>{t('agree.done_reading')}</Btn>
        </Sheet>
      )}
    </OpenPage>
  );
}
