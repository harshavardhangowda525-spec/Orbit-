'use client';

import Link from 'next/link';
import { createPortal } from 'react-dom';
import { useEffect, useRef, useState } from 'react';
import { api, apiUpload, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Agent, Btn, Card, Ic, List, Row, Tile } from '@/components/ui/Ui';
import { sitting, usePlaces, useWhen, type Week } from './data';
import { Thumb } from './parts';
import { PostPicture, type PictureHandle } from './PostPicture';

const FLY = 320;

/** The posts still to decide, in order, and where the owner is in this sitting. */
export function usePile(data: Week | null) {
  // A pile left half done long ago is not "this week" any more.
  if (Date.now() - sitting.at > 30 * 60_000) sitting.reset();
  sitting.at = Date.now();
  const decided = new Set(sitting.done.map((d) => d.post.id));
  const waiting = (data?.posts ?? []).filter((p) => p.status === 'draft' && !decided.has(p.id) && new Date(p.at).getTime() > Date.now());
  return { waiting, n: sitting.done.length + 1, total: sitting.done.length + waiting.length };
}

/** One post at a time: Skip, Change or Approve. Approving saves the exact picture on screen. `beside`: on a laptop it sits next to the week, so its buttons are under the card. */
export function ReviewPile({ data, reload, onStep, beside }: { data: Week; reload: () => Promise<unknown>; onStep: () => void; beside?: boolean }) {
  const { t, ts } = useI18n();
  const when = useWhen(data.timezone);
  const places = usePlaces();
  const pic = useRef<PictureHandle>(null);
  const busy = useRef(false);
  const [fly, setFly] = useState<'' | 'yes' | 'no'>('');
  const [toast, setToast] = useState('');
  const [problem, setProblem] = useState<{ text: string; limit?: boolean } | null>(null);
  useEffect(() => {
    if (!toast) return;
    const x = setTimeout(() => setToast(''), 7000);
    return () => clearTimeout(x);
  }, [toast]);
  const { waiting } = usePile(data);
  const p = waiting[0];
  const kept = sitting.done.filter((d) => d.yes).map((d) => d.post);

  const act = async (yes: boolean) => {
    if (!p || busy.current) return;
    busy.current = true;
    setProblem(null);
    setToast('');
    setFly(yes ? 'yes' : 'no');
    try {
      const send = yes
        ? pic.current!.file().then((f) => apiUpload<{ ok: boolean; late?: boolean }>(`/muse/posts/${p.id}/approve`, [f], ['post.jpg']))
        : api<{ ok: boolean; late?: boolean }>(`/muse/posts/${p.id}/skip`, { method: 'POST' });
      const [r] = await Promise.all([send, new Promise((z) => setTimeout(z, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : FLY))]);
      if (r.late) await reload();
      else {
        sitting.done.push({ post: p, yes });
        setToast(yes ? t('muse.r.approved', { when: when(p.at) }) : t('muse.r.skipped'));
      }
    } catch (e) {
      const x = e as ApiError;
      setProblem({ text: x instanceof ApiError ? x.message : t('chat.error'), limit: x.code === 'post_limit' });
      if (x.code === 'already_decided') await reload();
    }
    setFly('');
    busy.current = false;
    onStep();
  };
  const undo = async () => {
    const last = sitting.done[sitting.done.length - 1];
    if (!last || busy.current) return;
    busy.current = true;
    setToast('');
    try {
      await api(`/muse/posts/${last.post.id}/undo`, { method: 'POST' });
      sitting.done.pop();
      await reload();
    } catch (e) {
      setProblem({ text: (e as ApiError).message });
    }
    busy.current = false;
    onStep();
  };
  const err = problem && <p className="u-err" role="alert">{problem.text} {problem.limit && <Link href="/bridge?view=plan">{t('muse.see_plans')}</Link>}</p>;
  const host = toast ? document.querySelector('.space-theme') : null;
  const said = host && createPortal(<div className="mu-toast" role="status"><span>{toast}</span><button type="button" onClick={undo}>{t('muse.r.undo')}</button></div>, host);

  if (!p) {
    const n = sitting.done.length;
    return (
      <>
        <Card className="mu-done" data-testid="review-done">
          <span className="mu-tick"><Ic n="check" size={28} w={2.6} /></span>
          <h2>{kept.length ? t('muse.r.planned', { count: kept.length }) : n ? t('muse.r.zero') : t('muse.none')}</h2>
          <p>{kept.length ? t(kept.every((k) => !k.targets.length) ? 'muse.r.planned_share' : 'muse.r.planned_sub') : t('muse.none_sub')}</p>
        </Card>
        {kept.length > 0 && <List>{kept.map((k) => <Row key={k.id} lead={<Thumb fileId={k.photo?.fileId} alt="" />} t={ts(k.title)} sub={when(k.at)} />)}</List>}
        {err}
        {!beside && <Btn href="/muse">{t('muse.r.see_week')}</Btn>}
        {said}
      </>
    );
  }
  const buttons = (
    <div className="mu-three">
      <Btn kind="soft" small={beside} onClick={() => act(false)} data-testid="post-skip">{t('muse.r.skip')}</Btn>
      <Btn kind="soft" small={beside} href={`/muse/change/${p.id}`} data-testid="post-change">{t('muse.r.change')}</Btn>
      <Btn small={beside} onClick={() => act(true)} data-testid="post-approve">{t('muse.r.approve')}</Btn>
    </div>
  );
  return (
    <>
      <div className="mu-clip">
        <Card key={p.id} pad={false} className={`mu-show ${fly}`} data-testid="review-card">
          <PostPicture ref={pic} photo={p.photo} headline={p.headline} />
          <p>{p.caption}</p>
          {beside && <div style={{ padding: '0 16px 16px' }}>{buttons}</div>}
        </Card>
      </div>
      <List>
        <Row lead={<Tile n="clock" />} t={when(p.at, true)} sub={places(p.targets)} />
        <Row lead={<Agent agent="muse" size={36} />} t={t('muse.r.why')} sub={ts(p.why)}>{p.photo && p.photo.face !== false && <span className="u-row-s">{t('muse.r.face')}</span>}</Row>
      </List>
      {err}
      {!beside && <div className="u-foot">{buttons}</div>}
      {said}
    </>
  );
}
