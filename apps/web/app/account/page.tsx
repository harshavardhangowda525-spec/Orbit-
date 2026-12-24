'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { HoldDialog } from '@/components/premium/HoldButton';
import { SupportContact } from '@/components/legal/SupportContact';
import { api, apiDownload, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { homeFor, useSession } from '@/lib/session';
import { useLoad } from '@/lib/useLoad';
import { usePhone } from '@/lib/use-phone';
import { LookBody } from '@/components/experience/AppearancePanel';
import { GUIDES } from '@/components/growth/Welcome';
import { AppPage } from '@/components/ui/AppPage';
import { BarHead } from '@/components/ui/Head';
import { List, Page, Person, Row, Tile } from '@/components/ui/Ui';

interface Preview { deletes: { id: string; name: string | null; paid: boolean; team: number }[]; leaves: { id: string; name: string | null }[] }

/** The person's own account: who is signed in, a copy of their data, the legal pages, and deleting everything. */
export default function Account() {
  const { t } = useI18n();
  const { me, business, signOut } = useSession();
  const phone = usePhone();
  const { data: guides } = useLoad<{ state: { done: string[] } }>(!phone && business && business.role !== 'staff' ? '/guides' : null);
  const router = useRouter();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState<'export' | 'open' | 'delete' | null>(null);
  const [error, setError] = useState<string | null>(null);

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
  const runsShop = !!business && business.role !== 'staff';
  const back = () => (window.history.length > 1 ? router.back() : router.push(me ? homeFor(me) : '/login'));
  const rows = me && (
    <div className="u-col">
      <List><Row lead={<Person name={me.user.name ?? me.user.email} size={52} />} t={me.user.name || t('account.no_name')} sub={me.user.email ?? me.user.phone} /></List>
      {!me.impersonation && (
        <List>
          <Row lead={<Tile n="down" />} t={busy === 'export' ? t('common.wait') : t('account.export')} sub={t('account.export_sub')} disabled={!!busy} onClick={() => run('export', () => apiDownload('/account/export', 'orbit-my-data.json'))} data-testid="account-export" />
          <Row lead={<Tile n="doc" />} t={t('terms.title')} href="/terms" />
          <Row lead={<Tile n="lock" />} t={t('account.privacy')} href="/privacy" />
        </List>
      )}
      {!phone && runsShop && <List><Row lead={<Tile n="play" />} t={t('nav.learn')} sub={guides ? t('learn.count', { done: guides.state.done.length, total: GUIDES.length }) : undefined} href="/bridge?view=learn" /></List>}
      <SupportContact className="u-small" />
      {!me.impersonation && <List><Row lead={<Tile n="out" />} t={t('bridge.sign_out')} go={false} onClick={signOut} /></List>}
      {error && !preview && <p className="u-err" role="alert">{error}</p>}
      {!me.impersonation && <List><Row bad t={t('account.delete')} sub={t('account.delete_sub')} disabled={!!busy} onClick={() => run('open', async () => setPreview(await api<Preview>('/account/delete-preview', { business: false })))} data-testid="account-delete" /></List>}
    </div>
  );
  return (
    <AppPage active="account" anyone noDock testId="account">
      <Page className={runsShop && !phone ? '' : 'u-narrow'}>
        <BarHead root={runsShop} title={t('account.title')} onBack={back} />
        {runsShop && !phone ? <div className="u-cols half">{rows}<LookBody /></div> : rows}
      </Page>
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
    </AppPage>
  );
}
