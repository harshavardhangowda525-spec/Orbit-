'use client';

import '@/components/growth/growth.css';
import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { api, apiUrl, ApiError, session } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { SpaceBackdrop } from '@/components/SpaceBackdrop';

/** Opening a team invite: who invited you and where; sign in, then you're on the team. */
export default function JoinTeam() {
  const { token } = useParams<{ token: string }>();
  const { t } = useI18n();
  const router = useRouter();
  const { me, loading, refresh, chooseBusiness } = useSession();
  const [inv, setInv] = useState<{ business: string; role: string; name: string | null; inviter: string | null; valid: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    // Back from signing in: the remembered way here is used up.
    try { sessionStorage.removeItem('orbit.next'); } catch { /* private mode */ }
    fetch(`${apiUrl()}/join/${encodeURIComponent(token)}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d?.error?.message ?? t('chat.error'));
        setInv(d);
      })
      .catch((e) => setError(e.message));
  }, [token, t]);
  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ businessId: string }>(`/join/${encodeURIComponent(token)}`, { method: 'POST', business: false });
      await refresh();
      session.setBusinessId(r.businessId);
      chooseBusiness(r.businessId);
      router.replace('/bridge');
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="page center space-theme" data-testid="join-page">
      <SpaceBackdrop />
      <section className="stack" style={{ maxWidth: 420, width: '100%', textAlign: 'center', alignItems: 'center' }}>
        {inv && (
          <>
            <span className="agent-dot lg a-nudge" aria-hidden>{inv.business[0]?.toUpperCase()}</span>
            <h1 style={{ margin: 0 }}>{t('join.title', { business: inv.business })}</h1>
            <p className="muted" style={{ margin: 0 }}>{inv.inviter ? t('join.by', { name: inv.inviter, role: `@team.role.${inv.role}` }) : t(`team.role.${inv.role}.desc`)}</p>
            {!inv.valid ? (
              <p className="error">{t('join.expired')}</p>
            ) : loading ? null : me ? (
              <button className="btn primary g-big block" disabled={busy} onClick={join} data-testid="join-accept">{t('join.accept')}</button>
            ) : (
              <a className="btn primary g-big block" href={`/login?next=${encodeURIComponent(`/join/${token}`)}`} data-testid="join-signin">{t('join.signin')}</a>
            )}
          </>
        )}
        {error && <p className="error">{error}</p>}
      </section>
    </main>
  );
}
