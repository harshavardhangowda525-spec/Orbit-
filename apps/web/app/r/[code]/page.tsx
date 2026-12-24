'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { apiUrl } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Btn, Ic } from '@/components/ui/Ui';
import { OpenPage, OpenTop, Title } from '@/components/ui/Open';

/** A friend's invite link: who invited you, the month of Plus, and Start free (the code is remembered for sign-up). */
export default function ReferralLanding() {
  const { code } = useParams<{ code: string }>();
  const { t } = useI18n();
  const [d, setD] = useState<{ business: string; days: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch(`${apiUrl()}/public/referrals/${encodeURIComponent(code)}`)
      .then(async (r) => {
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error?.message ?? t('chat.error'));
        try { localStorage.setItem('orbit.ref', code.toUpperCase()); } catch { /* private mode */ }
        setD(j);
      })
      .catch((e) => setError(e.message));
  }, [code, t]);
  return (
    <OpenPage testId="referral-landing" busy={!d && !error} foot={d ? <Btn href={`/login?ref=${encodeURIComponent(code)}&mode=signup`} data-testid="ref-start">{t('ref.start')}</Btn> : undefined}>
      <OpenTop brand />
      {error && <p className="u-err" role="alert">{error}</p>}
      {d && <div className="op-hero"><span className="op-done blue" aria-hidden><Ic n="gift" size={38} /></span><Title center sub={t('ref.sub', { days: d.days })}>{t('ref.title', { business: d.business })}</Title></div>}
    </OpenPage>
  );
}
