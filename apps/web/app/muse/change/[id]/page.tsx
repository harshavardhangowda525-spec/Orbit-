'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LANGUAGES } from '@orbit/shared';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useLoad } from '@/lib/useLoad';
import { useWhen, type Account, type MusePhoto, type MusePost, type Place } from '@/components/muse/data';
import { MusePage, Plus, Thumb, Wait } from '@/components/muse/parts';
import { PostPicture } from '@/components/muse/PostPicture';

/** Another photo, other words, other places. Saved together, then back to approving. */
export default function ChangePost() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  const { me } = useSession();
  const router = useRouter();
  const { data, error, reload } = useLoad<{ post: MusePost; accounts: Account[]; language: string; timezone: string }>(me ? `/muse/posts/${id}` : null);
  const { data: lib } = useLoad<{ photos: MusePhoto[] }>(me ? '/muse/photos' : null);
  const when = useWhen(data?.timezone);
  const [photo, setPhoto] = useState<MusePhoto | null>(null);
  const [tone, setTone] = useState('muse');
  const [text, setText] = useState('');
  const [head, setHead] = useState('');
  const [on, setOn] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const post = data?.post;
  useEffect(() => {
    if (!post) return;
    if (post.status !== 'draft') return router.replace(`/muse/post/${post.id}`);
    setPhoto(post.photo);
    setTone(post.tone);
    setText(post.caption);
    setHead(post.headline);
    setOn(post.targets);
  }, [post, router]);

  const save = async () => {
    setBusy(true);
    setProblem(null);
    try {
      const own = tone === 'own' || text.trim() !== post!.words[tone];
      await api(`/muse/posts/${id}`, { method: 'PATCH', body: { photoId: photo?.id ?? null, headline: head.trim(), targets: on, ...(own ? { text: text.trim() } : { tone }) } });
      router.push('/muse/review');
    } catch (e) {
      setProblem((e as ApiError).message);
      setBusy(false);
    }
  };
  // The photo in the post first, then the newest.
  const photos = [...(post?.photo ? [post.photo] : []), ...(lib?.photos ?? []).filter((x) => x.id !== post?.photo?.id)];
  const nameOf = (k: string) => (k.length === 2 ? LANGUAGES.find((l) => l.code === k)?.nativeName ?? k : t(`muse.c.${k}`));
  const shown = post?.status === 'draft' ? post : null;
  return (
    <MusePage title={t('muse.c.title')} sub={shown ? when(shown.at, true) : undefined} back="/muse/review" testid="muse-change">
      {!shown ? <Wait error={error} retry={reload} /> : (
        <>
          <div className="mu-top">
            <div className="mu-mini"><PostPicture photo={photo} headline={head} /></div>
            <div className="mu-side">
              <span className="mu-label">{t('muse.c.photo')}</span>
              <div className="mu-picks">
                {photos.map((f) => (
                  <button key={f.id} type="button" aria-label={t('muse.c.pick', { label: f.label ?? t('muse.ph.photo') })} aria-pressed={photo?.id === f.id} onClick={() => setPhoto(f)} data-testid="pick-photo"><Thumb fileId={f.fileId} alt="" /></button>
                ))}
                {photos.length < 4 && <Link href="/muse/photos" aria-label={t('muse.ph.add')}><Plus /></Link>}
              </div>
            </div>
          </div>
          <label htmlFor="cap" className="mu-label" style={{ marginTop: 22 }}>{t('muse.c.words')}</label>
          <textarea id="cap" style={{ height: 138 }} maxLength={1800} value={text} onChange={(e) => setText(e.target.value)} />
          <div className="mu-chips">
            {Object.keys(shown.words).sort((a, b) => ORDER(a) - ORDER(b)).map((k) => (
              <button key={k} type="button" aria-pressed={text === shown.words[k]} onClick={() => { setTone(k); setText(shown.words[k]); }}>{nameOf(k)}</button>
            ))}
          </div>
          <label htmlFor="head" className="mu-label" style={{ marginTop: 20 }}>{t('muse.c.headline')}</label>
          <textarea id="head" rows={2} maxLength={60} value={head} onChange={(e) => setHead(e.target.value.split('\n').slice(0, 2).join('\n'))} />
          <span className="mu-label" style={{ marginTop: 20 }}>{t('muse.c.post_on')}</span>
          <div className="mu-card mu-list">
            {data!.accounts.map((a) => a.connected ? (
              <button key={a.place} type="button" role="switch" aria-checked={on.includes(a.place)} onClick={() => setOn((v) => (v.includes(a.place) ? v.filter((x) => x !== a.place) : [...v, a.place]))}><span>{t(`muse.p.${a.place}`)}</span><span className="mu-switch" aria-hidden /></button>
            ) : (
              <Link key={a.place} href="/bridge?view=powers"><span>{t(`muse.p.${a.place}`)}</span><em>{t('muse.p.connect')}</em></Link>
            ))}
          </div>
          {!on.length && <p className="mu-small">{t('muse.p.self_note')}</p>}
          {problem && <p className="mu-err" role="alert">{problem}</p>}
          <div className="mu-grow" />
          <div className="mu-act one"><button type="button" className="mu-btn blue" disabled={busy || !text.trim() || !head.trim()} onClick={save} data-testid="post-save">{t('muse.c.save')}</button></div>
        </>
      )}
    </MusePage>
  );
}
const KEYS = ['muse', 'shorter', 'warmer'];
const ORDER = (k: string) => (KEYS.indexOf(k) + 1 || 9);
