'use client';

import './account.css';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { HoldDialog } from '@/components/premium/HoldButton';
import { SupportContact } from '@/components/legal/SupportContact';
import { api, apiDownload, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { homeFor, useSession } from '@/lib/session';

interface Preview { deletes: { id: string; name: string | null; paid: boolean; team: number }[]; leaves: { id: string; name: string | null }[] }

/** The person's own account: who is signed in, a copy of their data, the legal pages, and deleting everything. */
export default function Account() {
  const { t } = useI18n();
  const { me, loading, signOut } = useSession();
  const router = useRouter();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<'export' | 'open' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !me) router.replace('/login');
  }, [loading, me, router]);
  if (loading || !me) return <main className="acct" aria-busy="true" />;

  const run = async (what: 'export' | 'open' | 'delete', fn: () => Promise<unknown>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('chat.error'));
    }
    setBusy(null);
  };
  const paid = preview?.deletes.some((b) => b.paid);
  const team = preview?.deletes.reduce((n, b) => n + b.team, 0) ?? 0;
  return (
    <main className="acct" data-testid="account">
      <header>
        <button type="button" className="acct-back" onClick={() => router.push(homeFor(me))} aria-label={t('common.back')}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m14.5 5-7 7 7 7" /></svg>
        </button>
        <h1>{t('account.title')}</h1>
      </header>

      <section className="acct-me">
        <span className="acct-av" aria-hidden>{((me.user.name || me.user.email || '•').trim()[0] ?? '•').toUpperCase()}</span>
        <span><b>{me.user.name || t('account.no_name')}</b><small>{me.user.email ?? me.user.phone}</small></span>
      </section>

      {!me.impersonation && (
        <section className="acct-list">
          <button type="button" disabled={!!busy} onClick={() => run('export', () => apiDownload('/account/export', 'orbit-my-data.json'))} data-testid="account-export">
            <span><b>{t('account.export')}</b><small>{t('account.export_sub')}</small></span><i>{busy === 'export' ? t('common.wait') : '↓'}</i>
          </button>
          <Link href="/terms"><span><b>{t('terms.title')}</b></span><i>›</i></Link>
          <Link href="/privacy"><span><b>{t('account.privacy')}</b></span><i>›</i></Link>
          <button type="button" onClick={signOut}><span><b>{t('bridge.sign_out')}</b></span></button>
        </section>
      )}
      <SupportContact className="acct-note" />
      {error && !preview && <p className="acct-error" role="alert">{error}</p>}

      {!me.impersonation && (
        <section className="acct-list">
          <button type="button" className="danger" disabled={!!busy} onClick={() => run('open', async () => setPreview(await api<Preview>('/account/delete-preview', { business: false })))} data-testid="account-delete">
            <span><b>{t('account.delete')}</b><small>{t('account.delete_sub')}</small></span>
          </button>
        </section>
      )}

      {preview && (
        <HoldDialog title={t('account.delete_title')} body={t('account.delete_body')} action={t('account.hold_delete')} busy={busy === 'delete'} error={error}
          onClose={() => { setPreview(null); setError(null); }}
          onConfirm={() => run('delete', async () => {
            await api('/account/delete', { body: { confirm: true }, business: false });
            signOut();
          })}>
          <ul>
            {preview.deletes.map((b) => <li key={b.id}>{t('account.goes', { name: b.name || t('account.unnamed') })}</li>)}
            {preview.leaves.map((b) => <li key={b.id}>{t('account.leaves', { name: b.name || t('account.unnamed') })}</li>)}
            {paid && <li>{t('account.plan_stops')}</li>}
            {team > 0 && <li>{t('account.team_loses', { count: team })}</li>}
          </ul>
        </HoldDialog>
      )}
    </main>
  );
}
