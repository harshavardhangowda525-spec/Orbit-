'use client';

import '../agree/agree.css';
import Link from 'next/link';
import { TERMS_DATE, TERMS_VERSION } from '@orbit/shared';
import { useI18n } from '@/lib/i18n';
import { TermsText } from '@/components/legal/TermsText';

/** Public Terms of Service page (linked from sign-up, the consent screen and the footer). */
export default function Terms() {
  const { t } = useI18n();
  return (
    <main className="ag ag-page">
      <div className="ag-blob a" aria-hidden />
      <div className="ag-doc">
        <Link href="/" className="ag-link">← Orbit</Link>
        <h1 className="ag-h1">{t('terms.title')}</h1>
        <p className="ag-note">{t('agree.version_note', { version: TERMS_VERSION, date: TERMS_DATE })}</p>
        <div className="ag-sheet-body">
          <TermsText />
        </div>
        <p className="ag-note"><Link href="/privacy" className="ag-link">Privacy and sub-processors →</Link></p>
      </div>
    </main>
  );
}
