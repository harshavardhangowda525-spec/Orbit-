'use client';

import '@/components/growth/growth.css';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiUrl } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { SpaceBackdrop } from '@/components/SpaceBackdrop';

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
    <main className="page center space-theme" data-testid="referral-landing">
      <SpaceBackdrop />
      <section className="stack" style={{ maxWidth: 420, width: '100%', textAlign: 'center', alignItems: 'center' }}>
        <div className="g-gift-orbit" aria-hidden style={{ width: 200, height: 200 }}>
          <span className="ring" />
          <span className="g-gift"><svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="8" width="18" height="13" rx="2" /><path d="M12 8v13M3 12h18M12 8c-2-4-6-4-6-1.5S10 8 12 8zM12 8c2-4 6-4 6-1.5S14 8 12 8z" /></svg><i /></span>
        </div>
        {error && <p className="error">{error}</p>}
        {d && (
          <>
            <h1 style={{ margin: 0 }}>{t('ref.title', { business: d.business })}</h1>
            <p className="muted" style={{ margin: 0 }}>{t('ref.sub', { days: d.days })}</p>
            <Link className="btn primary g-big block" href={`/login?ref=${encodeURIComponent(code)}`} data-testid="ref-start">{t('ref.start')}</Link>
          </>
        )}
      </section>
    </main>
  );
}
