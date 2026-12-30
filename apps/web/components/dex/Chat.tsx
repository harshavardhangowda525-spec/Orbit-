'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiDownload } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { Bubble, ThreadHead } from '@/components/ui/Head';
import { Composer, Convo } from '@/components/ui/Convo';
import { Agent, Btn, Card, List, Row, Round, Two } from '@/components/ui/Ui';
import { useDexTime, useDo, type DexJob, type DexView } from './data';
import { RoseTile, Steps, Switch, WhenSheet } from './parts';

const STATUS: Partial<Record<DexJob['status'], string>> = { asking: 'dex.s.asking', signin: 'dex.s.asking', paused: 'dex.s.paused' };
/** Just sent, and nothing touched yet: it may only need words back, so no job is shown. A slow start does show, so it can be stopped. */
const isNew = (j: DexJob) => ['queued', 'running'].includes(j.status) && !j.actions && !j.steps?.length && Date.now() - Date.parse(j.at) < 15_000;
/** One line about Dex: what it is doing, or how the laptop is. */
export function useStatus(d: DexView) {
  const { t } = useI18n();
  const l = d.laptop!;
  return t(!l.on ? 'dex.s.asleep' : !l.accepted ? 'dex.s.yes' : d.live ? (isNew(d.live) ? 'dex.s.typing' : STATUS[d.live.status] ?? 'dex.s.working') : 'dex.s.on');
}

/** Talk to Dex: give it work, answer it, and see what it did. */
export function DexChat({ data, reload }: { data: DexView; reload: () => Promise<void> }) {
  const { t, ts, lang } = useI18n();
  const { me } = useSession();
  const router = useRouter();
  const status = useStatus(data);
  const { weekday, dow } = useDexTime(data.timezone);
  const { run, busy, problem, setProblem } = useDo(reload);
  const [text, setText] = useState('');
  const [changing, setChanging] = useState(false);
  const [when, setWhen] = useState<DexJob | null>(null);
  const { live, laptop } = data;
  const l = laptop!;

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('say') !== 'change') return;
    window.history.replaceState(window.history.state, '', '/dex');
    setChanging(true);
    document.querySelector<HTMLInputElement>('[data-testid="dex-input"]')?.focus();
  }, []);
  useEffect(() => { if (problem?.code === 'dex_plan') router.push('/dex/plan'); }, [problem, router]);

  const send = async (v: string) => {
    const words = v.trim();
    if (!words || busy) return;
    if (await run('/dex/messages', { body: { text: words } })) {
      setText('');
      setChanging(false);
    }
  };
  const act = (j: DexJob, what: string) => run(`/dex/jobs/${j.id}/act`, { body: { do: what } });
  const fill = (words: string) => {
    setText(words);
    const box = document.querySelector<HTMLInputElement>('[data-testid="dex-input"]');
    box?.focus();
  };

  const last = data.jobs[0];
  // A job's result sits under the last thing Dex said about it.
  const ends = useMemo(() => {
    const m = new Map<string, string>();
    for (const x of data.messages) if (x.jobId && !x.mine) m.set(x.jobId, x.id);
    return new Map([...m].map(([job, id]) => [id, data.jobs.find((j) => j.id === job && j.status === 'done' && (j.result || j.steps?.length))]));
  }, [data]);

  const result = (j: DexJob) => {
    const r = j.result ?? {};
    const newest = j.id === last?.id;
    const sheet = j.file && /\.(xlsx?|csv|ods|numbers)$/i.test(j.file);
    const buttons = [
      j.file && <Btn key="o" small kind="soft" disabled={busy} onClick={() => void apiDownload(`/dex/jobs/${j.id}/file`, j.file!, true)} data-testid="dex-open">{t(sheet ? 'dex.c.open_sheet' : 'dex.c.open_file')}</Btn>,
      newest && r.undo && !j.undone && <Btn key="u" small kind="soft" disabled={busy} onClick={() => run(`/dex/jobs/${j.id}/undo`)} data-testid="dex-undo">{t('dex.c.undo')}</Btn>,
    ].filter(Boolean);
    return (
      <Card key={`r${j.id}`} className="dx-card" data-testid="dex-result">
        {(r.headline || r.total) && <div className="dx-res"><span>{r.headline}</span><span>{r.total}</span></div>}
        {!!j.steps?.length && <Steps steps={j.steps} />}
        {!!r.facts?.length && <dl className="dx-facts">{r.facts.map((f, i) => <div key={i}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>}
        {buttons.length > 0 && <Two>{buttons}</Two>}
      </Card>
    );
  };

  const now = (j: DexJob) => {
    const words = <h2>{j.doing?.t ?? (j.steps?.length ? j.title : t('dex.c.starting'))}</h2>;
    const stop = <Btn small kind="soft" disabled={busy} onClick={() => act(j, 'stop')} data-testid="dex-stop">{t('dex.c.stop')}</Btn>;
    if (j.status === 'asking' && j.pending) {
      return (
        <Card className="dx-card ring" data-testid="dex-asks">
          <h2>{j.pending.title}</h2>
          {j.pending.kind === 'question' ? <p>{j.pending.body}</p> : <>{!!j.steps?.length && <Steps steps={j.steps} />}<Two><Btn small href="/dex/check" data-testid="dex-check">{t('dex.c.check')}</Btn>{stop}</Two></>}
        </Card>
      );
    }
    if (j.status === 'signin') return <Card className="dx-card ring" data-testid="dex-signin"><h2>{t('dex.m.sign_in', { what: j.pending?.title ?? '' })}</h2><Two><Btn small href="/dex/watch">{t('dex.c.watch')}</Btn>{stop}</Two></Card>;
    return (
      <Card className="dx-card" data-testid="dex-now">
        {words}
        {j.doing?.n && <p>{j.doing.n}</p>}
        {!!j.steps?.length && <Steps steps={j.steps} />}
        <Two>{j.status === 'paused' ? <Btn small disabled={busy} onClick={() => act(j, 'resume')}>{t('dex.c.carry_on')}</Btn> : <Btn small href="/dex/watch" data-testid="dex-watch">{t('dex.c.watch')}</Btn>}{stop}</Two>
      </Card>
    );
  };

  const first = (me?.user.name ?? '').trim().split(/\s+/)[0] ?? '';
  const tasks = [['doc', 't1'], ['people', 't2'], ['down', 't3']] as const;
  const asleep = last && last.status === 'offline';
  const waiting = last && last.status === 'waiting';
  const awake = !l.settings.awake && (
    <List><Row lead={<RoseTile n="bolt" />} t={t('dex.l.awake')} sub={t('dex.l.awake_sub')} end={<Switch on={false} label={t('dex.l.awake')} disabled={busy} onChange={() => run('/dex/laptop', { method: 'PATCH', body: { awake: true } })} data-testid="dex-awake" />} /></List>
  );
  const again = !live && last?.status === 'done' && last.actions > 0 && !last.repeatId && data.messages[data.messages.length - 1]?.jobId === last.id;
  return (
    <Convo at={`${data.messages.length}${live?.status}${live?.pending?.id}${last?.status}`} data-testid="dex-chat"
      head={<ThreadHead onBack={() => (window.history.length > 1 ? router.back() : router.push('/bridge'))} lead={<Agent agent="dex" />} title="Dex" sub={<span data-testid="dex-status">{status}</span>} end={<span className="dx-blue"><Round n="pc" label={t('dex.l.title')} href="/dex/laptop" data-testid="dex-laptop-open" /></span>} />}
      foot={(l.accepted || !l.on) && (
        <Composer value={text} onChange={(v) => { setText(v); if (problem) setProblem(null); }} onSend={send} busy={busy} lang={lang} testId="dex" label={t('dex.c.message')}
          placeholder={changing ? t('dex.c.change_ph') : live?.pending?.kind === 'question' ? t('dex.c.answer_ph') : undefined} />
      )}>
      {!data.messages.length && l.accepted && (
        <>
          <Bubble>{first ? t('dex.c.hello', { name: first }) : t('dex.c.hello0')}</Bubble>
          <List>{tasks.map(([ic, k]) => <Row key={k} lead={<RoseTile n={ic} />} t={t(`dex.c.${k}`)} sub={t(`dex.c.${k}_sub`)} onClick={() => fill(t(`dex.c.${k}_say`))} data-testid="dex-idea" />)}</List>
        </>
      )}
      {data.messages.map((m) => {
        // What Dex is asking right now is on its card below, with the buttons.
        if (!m.mine && m.jobId === live?.id && (m.body.ask ? m.body.ask === live?.pending?.id : live?.status === 'signin' && m.body.key === 'dex.m.sign_in')) return null;
        const j = ends.get(m.id);
        return [<Bubble key={m.id} mine={m.mine} data-testid={m.mine ? 'dex-me' : 'dex-says'}>{m.body.text ?? ts(m.body as any)}</Bubble>, j && result(j)];
      })}
      {live && (isNew(live) ? <div className="dx-typing" role="status" aria-label={t('dex.s.typing')} data-testid="dex-typing"><i /><i /><i /></div> : now(live))}
      {!l.accepted && l.on && <Card className="dx-card ring" data-testid="dex-yes"><h2>{t('dex.s.yes')}</h2><p>{t('dex.s.yes_sub')}</p></Card>}
      {asleep && (
        <Card className="dx-card" data-testid="dex-asleep">
          <h2>{t('dex.z.title')}</h2><p>{t('dex.z.sub')}</p>
          <Two><Btn small disabled={busy} onClick={() => act(last, 'wait')} data-testid="dex-wait">{t('dex.z.yes')}</Btn><Btn small kind="soft" disabled={busy} onClick={() => act(last, 'cancel')}>{t('dex.z.no')}</Btn></Two>
        </Card>
      )}
      {waiting && <Card className="dx-card" data-testid="dex-waiting"><h2>{last.title}</h2><p>{t('dex.c.waiting')}</p><div style={{ marginTop: 14 }}><Btn small kind="soft" disabled={busy} onClick={() => act(last, 'cancel')}>{t('dex.z.no')}</Btn></div></Card>}
      {(asleep || waiting) && awake}
      {again && <List><Row lead={<RoseTile n="cal" />} t={t('dex.c.every', { day: weekday(dow()) })} sub={t('dex.c.every_sub')} onClick={() => { setProblem(null); setWhen(last); }} data-testid="dex-every" /></List>}
      {!data.ready && <p className="u-err" role="status">{t('dex.c.not_ready')}</p>}
      {problem && !when && problem.code !== 'dex_plan' && <p className="u-err" role="alert">{problem.message}</p>}
      {when && <WhenSheet start={{ dow: dow(), time: '18:00' }} timezone={data.timezone} busy={busy} error={problem?.message} onClose={() => setWhen(null)}
        save={async (v) => { if (await run('/dex/repeats', { body: { jobId: when.id, ...v } })) { setWhen(null); router.push('/dex/jobs'); } }} />}
    </Convo>
  );
}
