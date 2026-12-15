'use client';

import { TERMS_SECTIONS } from '@orbit/shared';
import { useI18n } from '@/lib/i18n';

/** The full Terms (English), shared by the consent sheet and /terms. */
export function TermsText() {
  const { t } = useI18n();
  return (
    <>
      <p className="ag-draft">{t('agree.draft_note')} {t('agree.english_only')}</p>
      {TERMS_SECTIONS.map((s, i) => (
        <div key={s.id} id={`t-${s.id}`} lang="en">
          <h3>{i + 1}. {s.title}</h3>
          {s.paras.map((p, j) => <p key={j}>{p}</p>)}
        </div>
      ))}
    </>
  );
}
