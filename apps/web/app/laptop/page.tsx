'use client';

import '@/components/dex/dex.css';
import { useEffect, useState } from 'react';
import { OpenPage, OpenTop, Title } from '@/components/ui/Open';
import { Btn, Card } from '@/components/ui/Ui';
import { useI18n } from '@/lib/i18n';

/** The installers are built from this repository and kept with its releases. */
const FILES = 'https://github.com/harshavardhangowda525-spec/Orbit-/releases/latest/download';
const APP = { windows: `${FILES}/Orbit-for-laptop-Windows.exe`, mac: `${FILES}/Orbit-for-laptop-Mac.dmg` };

/** Turned on (NEXT_PUBLIC_LAPTOP_APP=1) once the installers are published; until then nobody is sent to a dead link. */
const OUT = process.env.NEXT_PUBLIC_LAPTOP_APP === '1';

/** Opened on the laptop itself: the app that lets Dex work there. */
export default function LaptopApp() {
  const { t } = useI18n();
  const [on, setOn] = useState<'windows' | 'mac' | 'phone' | null>(null);
  useEffect(() => {
    const ua = navigator.userAgent;
    setOn(/Android|iPhone|iPad|Mobile/i.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1) ? 'phone' : /Mac/i.test(ua) ? 'mac' : 'windows');
  }, []);
  const get = (os: 'windows' | 'mac', main: boolean) => <Btn key={os} here kind={main ? 'main' : 'text'} ic={main ? 'down' : undefined} href={APP[os]} data-testid={`get-${os}`}>{t(os === 'mac' ? 'dex.d.mac' : 'dex.d.win')}</Btn>;
  const phone = on === 'phone';
  return (
    <OpenPage testId="laptop-app" busy={!on} foot={OUT && on && !phone && <>{get(on, true)}{get(on === 'mac' ? 'windows' : 'mac', false)}</>}>
      <OpenTop brand />
      <Title sub={phone ? t('dex.d.phone_sub') : t('dex.d.sub')}>{phone ? t('dex.d.phone') : t('dex.d.title')}</Title>
      {!phone && on && !OUT && <Card><b>{t('dex.d.soon')}</b><p style={{ marginTop: 4 }}>{t('dex.d.soon_sub')}</p></Card>}
      {OUT && !phone && on && (
        <Card>
          <ol className="dx-nums">
            <li><i aria-hidden>1</i><div><b>{t('dex.d.n1')}</b>{t(on === 'mac' ? 'dex.d.n1_mac' : 'dex.d.n1_win')}</div></li>
            <li><i aria-hidden>2</i><div><b>{t('dex.d.n2')}</b>{t('dex.d.n2_sub')}</div></li>
          </ol>
        </Card>
      )}
    </OpenPage>
  );
}
