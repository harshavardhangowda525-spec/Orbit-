'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { sitting, useMuse, useWhen, type MusePost, type Week } from '@/components/muse/data';
import { Face, MusePage, Thumb, Wait } from '@/components/muse/parts';

/** Muse's week: what is ready to approve, what is planned, what went out, and the quiet days. */
export default function MuseWeek() {
  const { t, ts, lang } = useI18n();
  const { me } = useSession();
  const { data, error, reload } = useMuse<Week>(me ? '/muse' : null);
  const when = useWhen(data?.timezone);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => sitting.reset(), []);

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

  const row = (p: MusePost) => {
    const time = when(p.at).replace(/^\S+\s/, '');
    return (
      <Link key={p.id} href={p.status === 'draft' ? '/muse/review' : `/muse/post/${p.id}`} className="mu-card mu-post" data-testid="week-post">
        <Thumb fileId={p.photo?.fileId} alt="" />
        <span><b>{ts(p.title)}</b><small>{p.status === 'posted' && p.postedAt ? t('muse.posted_at', { time: when(p.postedAt).replace(/^\S+\s/, '') }) : time}</small></span>
        <em className={p.status}>{t(`muse.st.${p.status}`)}</em>
      </Link>
    );
  };

  const banner = (d: Week) => {
    const full = d.limit.cap !== null && d.limit.used >= d.limit.cap;
    if (!d.onPlan) return <Banner title={t('exp.lock.muse_headline')} sub={t('muse.nothing_out')} pill={t('muse.see_plans')} href="/bridge?view=plan" />;
    if (!d.enabled) return <Banner title={t('muse.off')} sub={t('muse.off_sub')} pill={t('muse.open_crew')} href="/bridge?view=crew" />;
    if (d.ready && !full) return <Banner title={t('muse.ready', { count: d.ready })} sub={t('muse.nothing_out')} pill={t('muse.review')} href="/muse/review" />;
    if (full) return <Banner title={t('muse.limit', { count: d.limit.cap! })} sub={t('muse.limit_sub')} pill={t('muse.see_plans')} href="/bridge?view=plan" />;
    // Everything is decided: say what is coming, with nothing to press.
    const coming = d.posts.filter((p) => p.status === 'approved');
    if (coming.length) return <div className="mu-banner" data-testid="muse-banner"><span><b>{t('muse.r.planned', { count: coming.length })}</b><small>{t(coming.every((p) => !p.targets.length) ? 'muse.r.planned_share' : 'muse.r.planned_sub')}</small></span></div>;
    return (
      <button type="button" className="mu-banner tall" onClick={make} disabled={busy} data-testid="muse-make">
        <span><b>{busy ? t('muse.making') : t('muse.none')}</b><small>{note ?? t('muse.none_sub')}</small></span>
        {!busy && !note && <span className="mu-pill">{t('muse.make')}</span>}
      </button>
    );
  };

  return (
    <MusePage title={data?.name ?? 'Muse'} sub={t('muse.sub')} right={<Face size={44} name={data?.name} />} wide testid="muse-week">
      {!data ? <Wait error={error} retry={reload} /> : (
        <>
          {banner(data)}
          <h2>{t('muse.this_week')}</h2>
          <div className="mu-days">
            {data.days.map((d) => {
              const noon = new Date(`${d.date}T12:00:00Z`);
              const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(`${lang}-IN`, { timeZone: 'UTC', ...o }).format(noon);
              return (
                <div key={d.date} className={`mu-day ${d.today ? 'today' : ''}`}>
                  <div className="mu-date"><small>{f({ weekday: 'short' })}</small><b>{f({ day: 'numeric' })}</b></div>
                  {d.posts.length ? <div className="mu-stack">{d.posts.map((id) => row(data.posts.find((p) => p.id === id)!))}</div>
                    : <div className="mu-quiet">{d.closed ? (d.reason ? t('muse.closed_for', { reason: d.reason }) : t('muse.closed')) : t('muse.rest')}</div>}
                </div>
              );
            })}
          </div>
          <div className="mu-grow" />
          <div className="mu-two">
            <Link href="/muse/photos" className="mu-btn">{t('muse.add_photos')}</Link>
            <Link href="/muse/results" className="mu-btn">{t('muse.results')}</Link>
          </div>
        </>
      )}
    </MusePage>
  );
}

const Banner = ({ title, sub, pill, href }: { title: string; sub: string; pill: string; href: string }) => (
  <Link href={href} className="mu-banner" data-testid="muse-banner"><span><b>{title}</b><small>{sub}</small></span><span className="mu-pill">{pill}</span></Link>
);
