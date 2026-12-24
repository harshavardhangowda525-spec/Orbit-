'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { api, apiUrl, ApiError, session } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { Btn, Person } from '@/components/ui/Ui';
import { OpenPage, OpenTop, Title } from '@/components/ui/Open';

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
    <OpenPage testId="join-page" busy={!inv && !error} foot={!inv?.valid || loading ? undefined : me
      ? <Btn disabled={busy} onClick={join} data-testid="join-accept">{busy ? t('common.wait') : t('join.accept')}</Btn>
      : <Btn href={`/login?next=${encodeURIComponent(`/join/${token}`)}`} data-testid="join-signin">{t('join.signin')}</Btn>}>
      <OpenTop />
      {inv && (
        <div className="op-hero">
          <Person name={inv.business} size={76} />
          <Title center sub={inv.inviter ? t('join.by', { name: inv.inviter, role: `@team.role.${inv.role}` }) : t(`team.role.${inv.role}.desc`)}>{t('join.title', { business: inv.business })}</Title>
        </div>
      )}
      {inv && !inv.valid && <p className="u-err" role="alert">{t('join.expired')}</p>}
      {error && <p className="u-err" role="alert">{error}</p>}
    </OpenPage>
  );
}
