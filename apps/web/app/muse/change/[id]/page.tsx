'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { LANGUAGES } from '@orbit/shared';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useLoad } from '@/lib/useLoad';
import { type Account, type MusePhoto, type MusePost, type Place } from '@/components/muse/data';
import { MusePage, Thumb, Wait } from '@/components/muse/parts';
import { Btn, Field, Ic, List, Pill, Row, Sec, Small, Stack, Toggle } from '@/components/ui/Ui';
import { PostPicture } from '@/components/muse/PostPicture';

/** Another photo, other words, other places. Saved together, then back to approving. */
export default function ChangePost() {
  const { id } = useParams<{ id: string }>();
  const { t } = useI18n();
  const { me } = useSession();
  const router = useRouter();
  const { data, error, reload } = useLoad<{ post: MusePost; accounts: Account[]; language: string; timezone: string }>(me ? `/muse/posts/${id}` : null);
  const { data: lib } = useLoad<{ photos: MusePhoto[] }>(me ? '/muse/photos' : null);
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
    <MusePage title={t('muse.c.title')} back="/muse/review" narrow testid="muse-change">
      {!shown ? <Wait error={error} retry={reload} /> : (
        <>
          <Sec title={t('muse.c.photo')}>
            <div className="mu-top">
              <div className="mu-mini"><PostPicture photo={photo} headline={head} /></div>
              <div className="mu-picks">
                {photos.map((f) => (
                  <button key={f.id} type="button" aria-label={t('muse.c.pick', { label: f.label ?? t('muse.ph.photo') })} aria-pressed={photo?.id === f.id} onClick={() => setPhoto(f)} data-testid="pick-photo"><Thumb fileId={f.fileId} alt="" /></button>
                ))}
                {photos.length < 4 && <Link href="/muse/photos" aria-label={t('muse.ph.add')}><Ic n="plus" size={24} /></Link>}
              </div>
            </div>
          </Sec>
          <Stack>
            <Field label={t('muse.c.words')}><textarea className="u-input" style={{ height: 146 }} maxLength={1800} value={text} onChange={(e) => setText(e.target.value)} /></Field>
            <div className="mu-chips">
              {Object.keys(shown.words).sort((a, b) => ORDER(a) - ORDER(b)).map((k) => (
                <Pill key={k} kind={text === shown.words[k] ? 'main' : 'soft'} aria-pressed={text === shown.words[k]} onClick={() => { setTone(k); setText(shown.words[k]); }}>{nameOf(k)}</Pill>
              ))}
            </div>
            <Field label={t('muse.c.headline')}><textarea className="u-input" style={{ minHeight: 72 }} rows={2} maxLength={60} value={head} onChange={(e) => setHead(e.target.value.split('\n').slice(0, 2).join('\n'))} /></Field>
          </Stack>
          <Sec title={t('muse.c.post_on')}>
            <List>
              {data!.accounts.map((a) => a.connected ? (
                <Row key={a.place} plain t={t(`muse.p.${a.place}`)} end={<Toggle on={on.includes(a.place)} label={t(`muse.p.${a.place}`)} onChange={(yes) => setOn((v) => (yes ? [...v, a.place] : v.filter((x) => x !== a.place)))} />} />
              ) : <Row key={a.place} plain t={t(`muse.p.${a.place}`)} href="/bridge?view=powers" end={<span className="u-link">{t('muse.p.connect')}</span>} />)}
            </List>
            {!on.length && <Small>{t('muse.p.self_note')}</Small>}
          </Sec>
          {problem && <p className="u-err" role="alert">{problem}</p>}
          <div className="u-foot flow"><Btn disabled={busy || !text.trim() || !head.trim()} onClick={save} data-testid="post-save">{t('muse.c.save')}</Btn></div>
        </>
      )}
    </MusePage>
  );
}
const KEYS = ['muse', 'shorter', 'warmer'];
const ORDER = (k: string) => (KEYS.indexOf(k) + 1 || 9);
