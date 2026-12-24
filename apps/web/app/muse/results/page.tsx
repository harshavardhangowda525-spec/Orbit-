'use client';

import { useState } from 'react';
import { formatDate } from '@orbit/shared';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useMuse, type MusePost } from '@/components/muse/data';
import { MusePage, Thumb, Wait } from '@/components/muse/parts';
import { Btn, Card, Glass, List, Row, Sec, Small, Two, Val } from '@/components/ui/Ui';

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
    <MusePage title={t('muse.results')} back="/muse" narrow testid="muse-results">
      {!data ? <Wait error={error} retry={reload} /> : (
        <>
          <Glass className="mu-big"><span>{t('muse.b.from', { month: month! })}</span><b>{data.bookings}</b>{data.bookings ? <p>{t('muse.b.worth_short', { amount: money(data.worth, data.currency) })}</p> : <p className="none">{t('muse.b.zero')}</p>}</Glass>
          <Sec title={t('muse.b.best')}>
            {data.posts.length ? (
              <List>{data.posts.map((p) => <Row key={p.id} href={`/muse/post/${p.id}`} go={false} lead={<Thumb fileId={p.photo?.fileId} alt="" />} t={ts(p.title)} sub={under(p)} end={<Val mut={!p.bookings}>{t('muse.b.booked', { count: p.bookings })}</Val>} />)}</List>
            ) : <Card><p>{t('muse.b.none')}</p></Card>}
          </Sec>
          {data.suggest && (
            <Card>
              <p style={{ marginBottom: 12 }}>{t('muse.b.suggest', { service: data.suggest.service })}</p>
              <Two>
                <Btn small kind={data.suggest.on ? 'soft' : 'main'} aria-pressed={data.suggest.on} onClick={() => answer(true)}>{t(data.suggest.on ? 'muse.b.yes_done' : 'muse.b.yes')}</Btn>
                <Btn small kind="soft" onClick={() => answer(false)}>{t('muse.b.no')}</Btn>
              </Two>
            </Card>
          )}
          {problem && <p className="u-err" role="alert">{problem}</p>}
          <Sec title={t('muse.b.bio')}>
            <Card>
              <p>{t('muse.b.bio_sub')}</p>
              <p className="mu-link">{data.bioLink}</p>
              <Btn small kind="soft" onClick={() => navigator.clipboard.writeText(data.bioLink).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => undefined)}>{copied ? t('common.copied') : t('common.copy')}</Btn>
            </Card>
          </Sec>
          <Small>{t('muse.b.how')}</Small>
        </>
      )}
    </MusePage>
  );
}
