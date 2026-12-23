'use client';

import Link from 'next/link';
import { useState } from 'react';
import { formatDate } from '@orbit/shared';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useMuse, type MusePost } from '@/components/muse/data';
import { MusePage, Note, Thumb, Wait } from '@/components/muse/parts';

interface Results {
  month: string; timezone: string; bookings: number; worth: number; currency: string; bioLink: string;
  suggest: { serviceId: string; service: string; on: boolean } | null;
  posts: (MusePost & { bookings: number; views: number | null; saves: number | null })[];
}

/** What the posts brought in: real bookings made from the link in them. */
export default function MuseResults() {
  const { t, ts, lang, money } = useI18n();
  const { me } = useSession();
  const { data, error, reload } = useMuse<Results>(me ? '/muse/results' : null);
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const answer = async (yes: boolean) => {
    setProblem(null);
    await api('/muse/suggestion', { body: { serviceId: data!.suggest!.serviceId, yes } }).catch((e) => setProblem((e as ApiError).message));
    await reload();
  };
  const under = (p: Results['posts'][number]) => {
    const date = formatDate(lang, p.postedAt!, data!.timezone);
    return p.views ? t('muse.b.views', { date, count: p.views.toLocaleString('en-IN') }) : p.saves ? t('muse.b.saves', { date, count: p.saves }) : date;
  };
  const month = data && new Intl.DateTimeFormat(`${lang}-IN`, { month: 'long', timeZone: 'UTC' }).format(new Date(`${data.month}-15T00:00:00Z`));
  return (
    <MusePage title={t('muse.b.title')} sub={month ? t('muse.b.sub', { month }) : undefined} back="/muse" wide testid="muse-results">
      {!data ? <Wait error={error} retry={reload} /> : (
        <>
          <div className="mu-big"><b>{t('muse.b.big', { count: data.bookings })}</b><p>{data.bookings ? t('muse.b.worth', { amount: money(data.worth, data.currency) }) : t('muse.b.zero')}</p></div>
          <h2 style={{ marginBottom: 4 }}>{t('muse.b.worked')}</h2>
          <div className="mu-card mu-worked">
            {!data.posts.length && <p className="mu-quiet">{t('muse.b.none')}</p>}
            {data.posts.map((p) => (
              <Link key={p.id} href={`/muse/post/${p.id}`}><Thumb fileId={p.photo?.fileId} alt="" /><span><b>{ts(p.title)}</b><small>{under(p)}</small></span><span><b>{p.bookings}</b><small>{t('muse.b.bookings', { count: p.bookings })}</small></span></Link>
            ))}
          </div>
          {data.suggest && (
            <Note big>
              {t('muse.b.suggest', { service: data.suggest.service })}
              <div className="mu-yesno">
                <button type="button" className={`mu-pill ${data.suggest.on ? 'green' : 'blue'}`} aria-pressed={data.suggest.on} onClick={() => answer(true)}>{t(data.suggest.on ? 'muse.b.yes_done' : 'muse.b.yes')}</button>
                <button type="button" className="mu-pill" onClick={() => answer(false)}>{t('muse.b.no')}</button>
              </div>
            </Note>
          )}
          {problem && <p className="mu-err" role="alert">{problem}</p>}
          <div className="mu-grow" />
          <Note>
            <b>{t('muse.b.bio')}</b><small>{t('muse.b.bio_sub')}</small>
            <p className="mu-link">{data.bioLink}</p>
            <div className="mu-yesno"><button type="button" className="mu-pill" onClick={() => navigator.clipboard.writeText(data.bioLink).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => undefined)}>{copied ? t('common.copied') : t('common.copy')}</button></div>
          </Note>
        </>
      )}
    </MusePage>
  );
}
