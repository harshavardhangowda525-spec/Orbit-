'use client';

import { useDex } from '@/components/dex/data';
import { DexLaptopView } from '@/components/dex/Laptop';
import { DexPage, Wait } from '@/components/dex/parts';
import { Btn, Card } from '@/components/ui/Ui';
import { useI18n } from '@/lib/i18n';

export default function DexLaptopPage() {
  const { t } = useI18n();
  const { data, error, reload } = useDex();
  return (
    <DexPage title={t('dex.l.title')} testid="dex-laptop">
      {!data ? <Wait error={error} retry={reload} /> : data.laptop ? <DexLaptopView data={data} reload={reload} /> : <Card><Btn href="/dex/pair">{t('dex.r.title')}</Btn></Card>}
    </DexPage>
  );
}
