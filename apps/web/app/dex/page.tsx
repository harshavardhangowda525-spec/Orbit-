'use client';

import { AppPage } from '@/components/ui/AppPage';
import { BarHead } from '@/components/ui/Head';
import { Card, Page, Round } from '@/components/ui/Ui';
import { DexChat } from '@/components/dex/Chat';
import { DexJobs } from '@/components/dex/Jobs';
import { DexPlan } from '@/components/dex/Plan';
import { useDex } from '@/components/dex/data';
import { DexPage, Wait } from '@/components/dex/parts';
import { useI18n } from '@/lib/i18n';
import { usePhone } from '@/lib/use-phone';

/** Dex: what it costs until a laptop is connected, then the conversation. */
export default function DexHome() {
  const { t } = useI18n();
  const phone = usePhone();
  const { data, error, reload } = useDex();
  if (!data) return <DexPage title="Dex" back="home" testid="dex-loading"><Wait error={error} retry={reload} /></DexPage>;
  if (!data.laptop) return <DexPlan data={data} reload={reload} back="home" />;
  if (!data.laptop.mine) {
    return (
      <DexPage title="Dex" back="home" testid="dex-other" end={<Round n="pc" label={t('dex.l.title')} href="/dex/laptop" />}>
        <Card><h2 style={{ fontSize: 18, lineHeight: '24px' }}>{t('dex.c.other')}</h2><p style={{ marginTop: 4 }}>{t('dex.c.other_sub', { name: data.laptop.name })}</p></Card>
      </DexPage>
    );
  }
  const chat = <DexChat data={data} reload={reload} />;
  return (
    <AppPage active="dex" noDock noAsk testId="dex-page">
      {phone ? chat : <Page><BarHead root title="Dex" /><div className="u-panes"><div className="u-col"><DexJobs data={data} reload={reload} /></div>{chat}</div></Page>}
    </AppPage>
  );
}
