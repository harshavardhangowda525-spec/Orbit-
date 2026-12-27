'use client';

import { useDex, useDo } from '@/components/dex/data';
import { DexPage, Screen, Steps, Wait } from '@/components/dex/parts';
import { Btn, Card, Note, Round, Small } from '@/components/ui/Ui';
import { useI18n } from '@/lib/i18n';

/** Watch Dex work, and stop or pause it. */
export default function DexWatch() {
  const { t } = useI18n();
  const { data, error, reload } = useDex();
  const { run, busy, problem } = useDo(reload);
  const j = data?.live;
  const act = (what: string) => run(`/dex/jobs/${j!.id}/act`, { body: { do: what } });
  const say = !j ? '' : j.status === 'paused' ? t('dex.w.paused') : j.status === 'signin' ? t('dex.w.signin', { what: j.pending?.title ?? '' }) : t('dex.w.asks');
  return (
    <DexPage title={t('dex.w.title')} testid="dex-watch-page" end={<span className="dx-blue"><Round n="chat" label={t('dex.w.back')} href="/dex" /></span>}
      foot={j && (
        <div className="u-stack tight">
          <Btn className="dx-stop" disabled={busy} onClick={() => act('stop')} data-testid="dex-stop">{t('dex.c.stop')}</Btn>
          {j.status === 'asking' ? <Btn href={j.pending?.kind === 'question' ? '/dex' : '/dex/check'}>{t('dex.c.check')}</Btn>
            : j.status === 'paused' ? <Btn disabled={busy} onClick={() => act('resume')} data-testid="dex-resume">{t('dex.c.carry_on')}</Btn>
            : j.status !== 'signin' && <Btn kind="soft" disabled={busy} onClick={() => act('pause')} data-testid="dex-pause">{t('dex.w.pause')}</Btn>}
        </div>
      )}>
      {!data ? <Wait error={error} retry={reload} /> : !j ? (
        <Card><p style={{ marginBottom: 14 }}>{t('dex.w.nothing')}</p><Btn href="/dex">{t('dex.w.back')}</Btn></Card>
      ) : (
        <>
          <Screen job={j} live={['queued', 'running'].includes(j.status)} />
          <div className="dx-now" aria-live="polite"><b>{j.status === 'asking' ? j.pending?.title : j.doing?.t ?? (j.steps?.length ? j.title : t('dex.c.starting'))}</b>{j.doing?.n && <Note>{j.doing.n}</Note>}</div>
          {!!j.steps?.length && <Card><Steps steps={j.steps} /></Card>}
          <Small>{say}</Small>
          {problem && <p className="u-err" role="alert">{problem.message}</p>}
        </>
      )}
    </DexPage>
  );
}
