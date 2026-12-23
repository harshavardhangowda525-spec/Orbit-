'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { api, apiUpload, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { sitting, useMuse, usePlaces, useWhen, type Week } from '@/components/muse/data';
import { Face, MusePage, Note, PlaceIcon, Thumb, Tick, Wait } from '@/components/muse/parts';
import { PostPicture, type PictureHandle } from '@/components/muse/PostPicture';

const FLY = 320;

/** One post at a time: Skip, Change or Approve. Approving saves the exact picture on screen. */
export default function Review() {
  const { t, ts } = useI18n();
  const { me } = useSession();
  const { data, error, reload } = useMuse<Week>(me ? '/muse' : null);
  const when = useWhen(data?.timezone);
  const places = usePlaces();
  const pic = useRef<PictureHandle>(null);
  const busy = useRef(false);
  const [fly, setFly] = useState<'' | 'yes' | 'no'>('');
  const [toast, setToast] = useState('');
  const [problem, setProblem] = useState<{ text: string; limit?: boolean } | null>(null);
  const [, again] = useState(0);

  useEffect(() => {
    if (!toast) return;
    const x = setTimeout(() => setToast(''), 7000);
    return () => clearTimeout(x);
  }, [toast]);

  // A pile left half done long ago is not "this week" any more.
  if (Date.now() - sitting.at > 30 * 60_000) sitting.reset();
  sitting.at = Date.now();

  const decided = new Set(sitting.done.map((d) => d.post.id));
  const waiting = (data?.posts ?? []).filter((p) => p.status === 'draft' && !decided.has(p.id) && new Date(p.at).getTime() > Date.now());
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
    again((n) => n + 1);
  };

  const n = sitting.done.length;
  return (
    <MusePage title={p || !data ? t('muse.r.title') : t('muse.r.done')} sub={p ? t('muse.r.count', { n: n + 1, total: n + waiting.length }) : data ? t('muse.r.done_sub') : undefined} back="/muse" right={<Face name={data?.name} />} testid="muse-review">
      {!data && <Wait error={error} retry={reload} />}
      {p && (
        <>
          <div className="mu-pile">
            <i aria-hidden style={{ opacity: waiting.length > 2 ? 1 : 0 }} /><i aria-hidden style={{ opacity: waiting.length > 1 ? 1 : 0 }} />
            <article key={p.id} className={`mu-show ${fly}`} data-testid="review-card">
              <PostPicture ref={pic} photo={p.photo} headline={p.headline} />
              <div className="mu-body">
                <div className="mu-where">{p.targets.map((x) => <PlaceIcon key={x} place={x} />)}<span>{places(p.targets)}</span><span>{when(p.at)}</span></div>
                <p>{p.caption}</p>
              </div>
            </article>
          </div>
          <Note name={data?.name}><b>{t('muse.r.why')}</b> {ts(p.why)}{p.photo && p.photo.face !== false && <small>{t('muse.r.face')}</small>}</Note>
          {problem && <p className="mu-err" role="alert">{problem.text} {problem.limit && <Link href="/bridge?view=plan">{t('muse.see_plans')}</Link>}</p>}
          <div className="mu-grow" />
          <div className="mu-act">
            <button type="button" className="mu-btn" onClick={() => act(false)} data-testid="post-skip">{t('muse.r.skip')}</button>
            <Link href={`/muse/change/${p.id}`} className="mu-btn" data-testid="post-change">{t('muse.r.change')}</Link>
            <button type="button" className="mu-btn blue" onClick={() => act(true)} data-testid="post-approve">{t('muse.r.approve')}</button>
          </div>
        </>
      )}
      {data && !p && (
        <>
          <div className="mu-done" data-testid="review-done">
            <span><Tick size={28} /></span>
            <h2>{kept.length ? t('muse.r.planned', { count: kept.length }) : n ? t('muse.r.zero') : t('muse.none')}</h2>
            <p>{kept.length ? t(kept.every((k) => !k.targets.length) ? 'muse.r.planned_share' : 'muse.r.planned_sub') : t('muse.none_sub')}</p>
            {kept.length > 0 && <ul>{kept.map((k) => <li key={k.id}><Thumb fileId={k.photo?.fileId} alt="" /><b>{ts(k.title)}</b><span>{when(k.at)}</span></li>)}</ul>}
          </div>
          {problem && <p className="mu-err" role="alert">{problem.text}</p>}
          <div className="mu-grow" />
          <Link href="/muse" className="mu-btn blue">{t('muse.r.see_week')}</Link>
        </>
      )}
      {toast && <div className="mu-toast" role="status"><span>{toast}</span><button type="button" onClick={undo}>{t('muse.r.undo')}</button></div>}
    </MusePage>
  );
}
