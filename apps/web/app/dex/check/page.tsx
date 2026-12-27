'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { useDex, useDo } from '@/components/dex/data';
import { DexPage, Screen, Wait } from '@/components/dex/parts';
import { Agent, Btn, Card, Ic, Sec } from '@/components/ui/Ui';
import { useI18n } from '@/lib/i18n';

/** What Dex wants to do, exactly as it stands on the laptop, before it does it. */
export default function DexCheck() {
  const { t } = useI18n();
  const router = useRouter();
  const { data, error, reload } = useDex();
  const { run, busy, problem } = useDo(reload);
  const j = data?.live;
  const p = j?.status === 'asking' ? j.pending : null;
  const send = p?.kind === 'send';
  // Answered (here or elsewhere), or a plain question: that is for the conversation.
  const gone = !!data && (!p || p.kind === 'question' || p.kind === 'signin');
  const left = useRef(false);
  useEffect(() => {
    if (!gone || left.current || problem) return;
    left.current = true;
    router.replace('/dex');
  }, [gone, router, problem]);
  const answer = async (ok: boolean) => {
    if (await run(`/dex/jobs/${j!.id}/answer`, { body: { askId: p!.id, ok } })) { left.current = true; router.replace('/dex'); }
  };
  return (
    <DexPage title={t('dex.a.title')} back="/dex/watch" testid="dex-check-page"
      foot={p && !gone && (
        <div className="dx-third">
          {send ? <Btn kind="soft" href="/dex?say=change" data-testid="dex-change">{t('dex.a.change')}</Btn> : <Btn kind="soft" disabled={busy} onClick={() => answer(false)} data-testid="dex-no">{t('dex.a.no')}</Btn>}
          <Btn disabled={busy} onClick={() => answer(true)} data-testid="dex-ok">{p.yes || t(`dex.a.${p.kind}`)}</Btn>
        </div>
      )}>
      {problem && <p className="u-err" role="alert">{problem.message}</p>}
      {!data || (gone && !problem) ? <Wait error={error} retry={reload} /> : p && !gone ? (
        <>
          <Card data-testid="dex-ask">
            <div className="dx-q"><Agent agent="dex" /><h2>{p.title}</h2></div>
            {(p.to || p.subject || p.body || p.site) && (
              <div className="dx-mail">{p.to && <div>{t('dex.a.to', { to: p.to })}</div>}{p.subject && <b>{p.subject}</b>}{p.body ?? (p.site && t('dex.a.site_note', { site: p.site }))}</div>
            )}
            {p.files?.map((f) => <div key={f} className="dx-att"><Ic n="doc" size={20} />{f}</div>)}
          </Card>
          <Sec title={t('dex.a.on_laptop')}><Screen job={j!} live /></Sec>
        </>
      ) : null}
    </DexPage>
  );
}
