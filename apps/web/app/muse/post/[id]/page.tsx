'use client';

import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, apiBlobUrl, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useMuse, usePlaces, useWhen, type Account, type MusePost } from '@/components/muse/data';
import { MusePage, Note, PlaceIcon, Wait } from '@/components/muse/parts';

/** One decided post: stop it, share it by hand, try again, or see it where it went out. */
export default function PostDetail() {
  const { id } = useParams<{ id: string }>();
  const { t, ts } = useI18n();
  const { me } = useSession();
  const router = useRouter();
  const { data, error, reload } = useMuse<{ post: MusePost; accounts: Account[]; timezone: string }>(me ? `/muse/posts/${id}` : null);
  const when = useWhen(data?.timezone);
  const places = usePlaces();
  const [file, setFile] = useState<{ url: string; file: File } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const p = data?.post;
  useEffect(() => { if (p?.status === 'draft') router.replace('/muse/review'); }, [p?.status, router]);
  // Ready before the tap: phones only open the share sheet straight from a tap.
  const pictureId = p?.pictureId;
  useEffect(() => {
    if (!pictureId) return;
    let url = '';
    let gone = false;
    apiBlobUrl(`/files/${pictureId}`).then(async (u) => {
      url = u;
      const b = await (await fetch(u)).blob();
      if (gone) URL.revokeObjectURL(u);
      else setFile({ url: u, file: new File([b], 'post.jpg', { type: 'image/jpeg' }) });
    }).catch(() => undefined);
    return () => { gone = true; if (url) URL.revokeObjectURL(url); };
  }, [pictureId]);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await fn();
      await reload();
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : t('chat.error'));
    }
    setBusy(false);
  };
  const post = (what: string) => run(() => api(`/muse/posts/${id}/${what}`, { method: 'POST' }));
  const copy = async () => {
    await navigator.clipboard.writeText(p!.shareText ?? p!.caption).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const share = async () => {
    const with_ = { files: [file!.file], text: p!.shareText ?? p!.caption };
    try {
      await navigator.share(with_);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setProblem(t('chat.error'));
    }
  };
  const canShare = !!file && typeof navigator !== 'undefined' && !!navigator.canShare?.({ files: [file.file] });
  const byHand = p && (['share', 'held', 'failed'].includes(p.status) || (p.status === 'approved' && !p.targets.length));
  const connected = data?.accounts.some((a) => a.connected);
  const bad = p?.places.filter((x) => ['failed', 'unsure'].includes(x.state)) ?? [];
  const say = !p ? null
    : p.status === 'approved' ? t('muse.d.when', { when: when(p.at) })
    : p.status === 'skipped' || p.status === 'expired' ? t('muse.d.stopped')
    : p.status === 'share' ? t(p.hold === 'permission' ? 'muse.d.permission' : 'muse.d.share_note')
    : p.status === 'held' ? t(p.hold === 'late' ? 'muse.d.held_late' : p.hold === 'off' ? 'muse.off' : 'muse.d.held_facts')
    : null;
  return (
    <MusePage title={p ? ts(p.title) : ' '} sub={p ? (p.status === 'posted' && p.postedAt ? t('muse.posted_at', { time: when(p.postedAt) }) : t(`muse.st.${p.status === 'skipped' || p.status === 'expired' ? 'held' : p.status}`)) : undefined} back="/muse" testid="muse-post">
      {!p || p.status === 'draft' ? <Wait error={error} retry={reload} /> : (
        <>
          <article className="mu-show" style={{ marginTop: 22 }}>
            {file ? <img className="mu-pic" src={file.url} alt={p.headline.replace(/\n/g, ' ')} /> : <div className="mu-pic" />}
            <div className="mu-body">
              <div className="mu-where">{p.targets.map((x) => <PlaceIcon key={x} place={x} />)}<span>{places(p.targets)}</span><span>{when(p.at)}</span></div>
              <p>{p.caption}</p>
            </div>
          </article>
          {(say || bad.length > 0) && <Note>{say}{bad.length > 0 && p.hold !== 'permission' && bad.map((x) => <div key={x.place}>{t(x.state === 'unsure' ? 'muse.d.unsure' : 'muse.d.failed', { place: t(`muse.p.${x.place}`) })}</div>)}</Note>}
          {problem && <p className="mu-err" role="alert">{problem}</p>}
          <div className="mu-grow" />
          <div style={{ display: 'grid', gap: 10 }}>
            {p.places.filter((x) => x.url && /^https:/.test(x.url)).map((x) => <a key={x.place} className="mu-btn" href={x.url!} target="_blank" rel="noreferrer">{t('muse.d.see_on', { place: t(`muse.p.${x.place}`) })}</a>)}
            {byHand && p.pictureId && (
              <>
                {canShare && <button type="button" className="mu-btn blue" onClick={share} data-testid="post-share">{t('muse.d.share')}</button>}
                <div className="mu-two">
                  <button type="button" className="mu-btn" onClick={copy}>{copied ? t('common.copied') : t('muse.d.copy')}</button>
                  {file && <a className="mu-btn" href={file.url} download="post.jpg">{t('muse.d.save_picture')}</a>}
                </div>
                <button type="button" className="mu-btn" disabled={busy} onClick={() => post('shared')} data-testid="post-shared">{t('muse.d.shared')}</button>
              </>
            )}
            {connected && p.hold !== 'off' && (['share', 'held', 'failed'].includes(p.status) || (p.status === 'posted' && bad.length > 0)) && <button type="button" className="mu-btn" disabled={busy} onClick={() => post('retry')} data-testid="post-retry">{t('muse.d.retry')}</button>}
            {['approved', 'share', 'held', 'failed'].includes(p.status) && <button type="button" className="mu-text" disabled={busy} onClick={() => post('skip')} data-testid="post-stop">{t('muse.d.stop')}</button>}
          </div>
        </>
      )}
    </MusePage>
  );
}
