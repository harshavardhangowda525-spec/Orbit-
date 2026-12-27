'use client';

import { useDex } from '@/components/dex/data';
import { DexJobs } from '@/components/dex/Jobs';
import { DexPage, Wait } from '@/components/dex/parts';
import { Round } from '@/components/ui/Ui';
import { useI18n } from '@/lib/i18n';

export default function DexJobsPage() {
  const { t } = useI18n();
  const { data, error, reload } = useDex();
  return <DexPage title={t('dex.j.title')} testid="dex-jobs" end={<Round n="plus" label={t('dex.j.new')} href="/dex" />}>{data ? <DexJobs data={data} reload={reload} /> : <Wait error={error} retry={reload} />}</DexPage>;
}
