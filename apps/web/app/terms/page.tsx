'use client';

import '../agree/agree.css';
import { TERMS_DATE, TERMS_VERSION } from '@orbit/shared';
import { useI18n } from '@/lib/i18n';
import { Card, List, Row } from '@/components/ui/Ui';
import { OpenPage, OpenTop, Title } from '@/components/ui/Open';
import { TermsText } from '@/components/legal/TermsText';

/** Public Terms of Service page (linked from sign-up, the consent screen and the footer). */
export default function Terms() {
  const { t } = useI18n();
  return (
    <OpenPage wide>
      <OpenTop back="/" />
      <Title sub={t('agree.version_note', { version: TERMS_VERSION, date: TERMS_DATE })}>{t('terms.title')}</Title>
      <Card><div className="lt-text"><TermsText /></div></Card>
      <List><Row t="Privacy and sub-processors" href="/privacy" /></List>
    </OpenPage>
  );
}
