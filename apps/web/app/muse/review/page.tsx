'use client';

import { useState } from 'react';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useMuse, type Week } from '@/components/muse/data';
import { MusePage, Wait } from '@/components/muse/parts';
import { ReviewPile, usePile } from '@/components/muse/ReviewPile';

/** Check this week's posts, one at a time. */
export default function Review() {
  const { t } = useI18n();
  const { me } = useSession();
  const { data, error, reload } = useMuse<Week>(me ? '/muse' : null);
  const [, step] = useState(0);
  const { waiting, n, total } = usePile(data);
  return (
    <MusePage title={!data ? t('muse.r.title') : waiting.length ? t('muse.r.of', { n, total }) : t('muse.r.done')} back="/muse" narrow testid="muse-review">
      {data ? <ReviewPile data={data} reload={reload} onStep={() => step((x) => x + 1)} /> : <Wait error={error} retry={reload} />}
    </MusePage>
  );
}
