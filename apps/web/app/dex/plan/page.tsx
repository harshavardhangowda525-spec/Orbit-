'use client';

import { useDex } from '@/components/dex/data';
import { DexPage, Wait } from '@/components/dex/parts';
import { DexPlan } from '@/components/dex/Plan';
import { useI18n } from '@/lib/i18n';

export default function DexPlanPage() {
  const { t } = useI18n();
  const { data, error, reload } = useDex();
  return data ? <DexPlan data={data} reload={reload} back={data.laptop ? '/dex/jobs' : '/dex'} /> : <DexPage title={t('dex.p.title')} testid="dex-plan"><Wait error={error} retry={reload} /></DexPage>;
}
