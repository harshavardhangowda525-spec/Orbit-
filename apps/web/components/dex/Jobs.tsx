'use client';

import { useState } from 'react';
import { DEX_FREE_JOBS } from '@orbit/shared';
import { apiDownload } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { Btn, Card, Chip, List, Meter, Row, Sec, Sheet, type IconName } from '@/components/ui/Ui';
import { useDexTime, useDo, type DexJob, type DexRepeat, type DexView } from './data';
import { RoseTile, Switch, WhenSheet } from './parts';

const OVER = ['done', 'stopped', 'failed', 'cancelled'];
const icon = (s: string): IconName => (/bill|sheet|invoice|list/i.test(s) ? 'doc' : /download|save|statement/i.test(s) ? 'down' : /send|mail|message/i.test(s) ? 'people' : 'pc');

/** Weekly jobs, finished jobs, and how much of the month is used. */
export function DexJobs({ data, reload }: { data: DexView; reload: () => Promise<void> }) {
  const { t, ts, money } = useI18n();
  const { business } = useSession();
  const { weekday, clock, day, date } = useDexTime(data.timezone);
  const { run, busy, problem, setProblem } = useDo(reload);
  const [edit, setEdit] = useState<DexRepeat | null>(null);
  const [open, setOpen] = useState<DexJob | null>(null);
  const [ending, setEnding] = useState(false);
  const a = data.access;
  const owner = business?.role === 'owner';
  const over = data.jobs.filter((j) => OVER.includes(j.status));
  const tone = (j: DexJob) => (j.status === 'done' ? 'ok' : j.status === 'failed' ? 'attn' : '');
  const said = open && [...data.messages].reverse().find((m) => m.jobId === open.id && !m.mine);
  return (
    <>
      {problem && !edit && !ending && <p className="u-err" role="alert">{problem.message}</p>}
      {data.repeats.length > 0 && (
        <Sec title={t('dex.j.weekly')}>
          <List>
            {data.repeats.map((r) => (
              <div key={r.id} className="u-row sub" style={{ position: 'relative' }} data-testid="dex-repeat">
                <RoseTile n={icon(r.title)} />
                <span className="u-row-in">
                  <button type="button" className="u-row-tx" style={{ border: 0, padding: 0, background: 'none', font: 'inherit', color: 'inherit', textAlign: 'left', cursor: 'pointer', minHeight: 44 }} onClick={() => { setProblem(null); setEdit(r); }}>
                    <span className="u-row-t">{r.title}</span><span className="u-row-s">{t('dex.j.at', { day: weekday(r.dow), time: clock(r.time) })}</span>
                  </button>
                  <Switch on={r.enabled} label={r.title} disabled={busy} onChange={(enabled) => run(`/dex/repeats/${r.id}`, { method: 'PATCH', body: { enabled } })} />
                </span>
              </div>
            ))}
          </List>
        </Sec>
      )}
      <Sec title={t('dex.j.done')}>
        {over.length ? (
          <List>{over.map((j) => <Row key={j.id} clip t={j.title} sub={[day(j.at), j.result?.headline].filter(Boolean).join(', ')} end={<Chip tone={tone(j)}>{t(`dex.j.st.${j.status}`)}</Chip>} onClick={() => setOpen(j)} data-testid="dex-job" />)}</List>
        ) : <Card><p>{t('dex.j.none')}</p></Card>}
      </Sec>
      <Sec title={t('dex.j.month')}>
        <Card data-testid="dex-month">
          <div className="dx-month">{a.paid ? <>{t('dex.j.jobs')}<span>{t('dex.j.of', { used: a.used, cap: a.cap })}</span></> : <>{t('dex.j.free')}<span>{t('dex.j.of', { used: DEX_FREE_JOBS - a.freeLeft, cap: DEX_FREE_JOBS })}</span></>}</div>
          <span className="u-meter dx-meter" aria-hidden><i style={{ width: `${Math.min(100, a.paid ? (a.used / a.cap) * 100 : ((DEX_FREE_JOBS - a.freeLeft) / DEX_FREE_JOBS) * 100)}%` }} /></span>
          {a.paid && a.until && <p style={{ marginTop: 10, color: 'var(--u-mut)' }}>{t(a.ending ? 'dex.j.ends' : 'dex.j.renews', { date: date(a.until) })}</p>}
        </Card>
        {!a.paid && <List><Row t={t('dex.j.add')} sub={t('dex.j.add_sub', { price: money(a.price), count: a.cap })} href="/dex/plan" data-testid="dex-add" /></List>}
        {a.paid && !a.ending && owner && <List><Row plain bad go={false} t={t('dex.j.cancel')} onClick={() => { setProblem(null); setEnding(true); }} data-testid="dex-cancel" /></List>}
      </Sec>
      {edit && <WhenSheet start={edit} timezone={data.timezone} busy={busy} error={problem?.message} onClose={() => setEdit(null)}
        save={async (v) => { if (await run(`/dex/repeats/${edit.id}`, { method: 'PATCH', body: v })) setEdit(null); }}
        remove={async () => { if (await run(`/dex/repeats/${edit.id}`, { method: 'DELETE' })) setEdit(null); }} />}
      {open && (
        <Sheet title={open.title} onClose={() => setOpen(null)} testId="dex-job-sheet">
          <div className="u-quote">{open.ask}</div>
          {said && <p style={{ margin: 0 }}>{said.body.text ?? ts(said.body as any)}</p>}
          {!!open.result?.facts?.length && <Card><dl className="dx-facts" style={{ margin: 0 }}>{open.result.facts.map((f, i) => <div key={i}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl></Card>}
          {open.file && <Btn kind="soft" onClick={() => void apiDownload(`/dex/jobs/${open.id}/file`, open.file!, true)}>{t('dex.c.open_file')}</Btn>}
          <Btn disabled={busy || !!data.live} onClick={async () => { if (await run('/dex/messages', { body: { text: open.ask } })) window.location.assign('/dex'); else setOpen(null); }}>{t('dex.j.again')}</Btn>
        </Sheet>
      )}
      {ending && (
        <Sheet title={t('dex.j.cancel')} onClose={() => setEnding(false)}>
          <p style={{ margin: 0 }}>{t('dex.j.cancel_sub', { date: a.until ? date(a.until) : '' })}</p>
          {problem && <p className="u-err" role="alert">{problem.message}</p>}
          <Btn onClick={() => setEnding(false)}>{t('dex.j.keep')}</Btn>
          <Btn kind="bad" disabled={busy} onClick={async () => { if (await run('/dex/plan/cancel')) setEnding(false); }} data-testid="dex-cancel-yes">{t('dex.j.cancel')}</Btn>
        </Sheet>
      )}
    </>
  );
}
