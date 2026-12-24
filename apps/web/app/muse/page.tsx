'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useLoad } from '@/lib/useLoad';
import { usePhone } from '@/lib/use-phone';
import { sitting, useMuse, useWhen, type MusePost, type Week } from '@/components/muse/data';
import { MusePage, TealTile, Thumb, Wait } from '@/components/muse/parts';
import { ReviewPile, usePile } from '@/components/muse/ReviewPile';
import { Btn, Card, Chip, List, Row, Sec } from '@/components/ui/Ui';

/** Posts: what is waiting for a yes, what goes out this week, the photos, and what the posts brought in. */
export default function MuseWeek() {
  const { t, ts, lang } = useI18n();
  const { me } = useSession();
  const phone = usePhone();
  const { data, error, reload } = useMuse<Week>(me ? '/muse' : null);
  const { data: lib } = useLoad<{ photos: unknown[] }>(me ? '/muse/photos' : null);
  const { data: res } = useLoad<{ bookings: number }>(me ? '/muse/results' : null);
  const when = useWhen(data?.timezone);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [, step] = useState(0);
  useEffect(() => sitting.reset(), []);
  const { waiting } = usePile(data);

  const make = async () => {
    setBusy(true);
    setNote(null);
    try {
      const r = await api<{ made: number }>('/muse/plan', { method: 'POST' });
      if (!r.made) setNote(t('muse.none_sub'));
      await reload();
    } catch (e) {
      setNote((e as ApiError).message);
    }
    setBusy(false);
  };
  const timeOf = (iso: string) => when(iso).replace(/^\S+\s/, '');
  const row = (p: MusePost) => {
    const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(`${lang}-IN`, { timeZone: data!.timezone, ...o }).format(new Date(p.at));
    const tone = p.status === 'draft' || p.status === 'held' || p.status === 'failed' ? 'attn' : p.status === 'share' ? 'blue' : 'ok';
    return (
      <Row key={p.id} go={false} href={p.status === 'draft' ? '/muse/review' : `/muse/post/${p.id}`} data-testid="week-post"
        lead={<><span className="mu-date"><small>{f({ weekday: 'short' })}</small><b>{f({ day: 'numeric' })}</b></span><Thumb fileId={p.photo?.fileId} alt="" /></>}
        t={ts(p.title)} sub={p.status === 'posted' && p.postedAt ? t('muse.posted_at', { time: timeOf(p.postedAt) }) : timeOf(p.at)} end={<Chip tone={tone}>{t(`muse.st.${p.status}`)}</Chip>} />
    );
  };
  const hero = (title: string, sub: string, act?: ReactNode) => (
    <div className="mu-hero" data-testid="muse-banner">
      <div className="mu-hero-top"><span className="u-av" style={{ width: 40, height: 40, background: '#fff', color: '#0b7a75' }} aria-hidden>{data!.name[0]?.toUpperCase()}</span><div><b>{title}</b><small>{sub}</small></div></div>
      {act}
    </div>
  );
  const banner = (d: Week) => {
    const full = d.limit.cap !== null && d.limit.used >= d.limit.cap;
    const plans = <Btn href="/bridge?view=plan">{t('muse.see_plans')}</Btn>;
    if (!d.onPlan) return hero(t('exp.lock.muse_headline'), t('muse.nothing_out'), plans);
    if (!d.enabled) return hero(t('muse.off'), t('muse.off_sub'), <Btn href="/bridge?view=crew&agent=muse">{t('muse.open_crew')}</Btn>);
    if (d.ready && !full) return hero(t('muse.check', { count: d.ready }), t('muse.nothing_out'), phone && <Btn href="/muse/review" data-testid="muse-check">{t('muse.check_them')}</Btn>);
    if (full) return hero(t('muse.limit', { count: d.limit.cap! }), t('muse.limit_sub'), plans);
    // Everything is decided: say what is coming, with nothing to press.
    const coming = d.posts.filter((p) => p.status === 'approved');
    if (coming.length) return hero(t('muse.r.planned', { count: coming.length }), t(coming.every((p) => !p.targets.length) ? 'muse.r.planned_share' : 'muse.r.planned_sub'));
    return hero(busy ? t('muse.making') : t('muse.none'), note ?? t('muse.none_sub'), !note && <Btn onClick={make} disabled={busy} data-testid="muse-make">{t('muse.make')}</Btn>);
  };
  if (!data) return <MusePage title={t('nav.posts')} testid="muse-week"><Wait error={error} retry={reload} /></MusePage>;
  const main = (
    <>
      {banner(data)}
      <Sec title={t('muse.this_week')}>{data.posts.length ? <List>{data.posts.map(row)}</List> : <Card><p>{t('muse.empty_week')}</p></Card>}</Sec>
      <List>
        <Row lead={<TealTile n="photo" />} t={t('muse.ph.title')} sub={lib ? (lib.photos.length ? t('muse.ph.ready_n', { count: lib.photos.length }) : t('muse.ph.none')) : ' '} href="/muse/photos" data-testid="open-photos" />
        <Row lead={<TealTile n="gift" />} t={t('muse.b.title')} sub={res ? t('muse.b.month', { count: res.bookings }) : ' '} href="/muse/results" data-testid="open-results" />
      </List>
    </>
  );
  const up = !phone && data.onPlan && data.enabled && (waiting.length > 0 || sitting.done.length > 0);
  return (
    <MusePage title={t('nav.posts')} testid="muse-week" narrow={!phone && !up}>
      {up ? (
        <div className="u-cols" style={{ ['--u-right' as string]: '400px' }}>
          <div className="u-col">{main}</div>
          <Sec title={t('muse.up_first')}><div className="u-stack"><ReviewPile data={data} reload={reload} onStep={() => { step((x) => x + 1); void reload(); }} beside /></div></Sec>
        </div>
      ) : main}
    </MusePage>
  );
}
