'use client';

import '@/components/dex/dex.css';
import { useEffect, useState } from 'react';
import { OpenPage, OpenTop, Title } from '@/components/ui/Open';
import { Btn, Card } from '@/components/ui/Ui';
import { useI18n } from '@/lib/i18n';

/** The installers are built from this repository and kept with its releases. */
const FILES = 'https://github.com/harshavardhangowda525-spec/Orbit-/releases/latest/download';
const APP = `${FILES}/Orbit-for-laptop-Windows.exe`;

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
  const phone = on === 'phone';
  // A Mac version comes later.
  const ready = OUT && on === 'windows';
  return (
    <OpenPage testId="laptop-app" busy={!on} foot={ready && <Btn here ic="down" href={APP} data-testid="get-windows">{t('dex.d.win')}</Btn>}>
      <OpenTop brand />
      <Title sub={phone ? t('dex.d.phone_sub') : t('dex.d.sub')}>{phone ? t('dex.d.phone') : t('dex.d.title')}</Title>
      {!phone && on && !ready && <Card><b>{t('dex.d.soon')}</b><p style={{ marginTop: 4 }}>{t('dex.d.soon_sub')}</p></Card>}
      {ready && (
        <Card>
          <ol className="dx-nums">
            <li><i aria-hidden>1</i><div><b>{t('dex.d.n1')}</b>{t('dex.d.n1_win')}</div></li>
            <li><i aria-hidden>2</i><div><b>{t('dex.d.n2')}</b>{t('dex.d.n2_sub')}</div></li>
          </ol>
        </Card>
      )}
    </OpenPage>
  );
}
