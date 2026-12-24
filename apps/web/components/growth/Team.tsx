'use client';

import { useMemo, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useLoad } from '@/lib/useLoad';
import { HoldDialog } from '@/components/premium/HoldButton';
import { useBridgeNav } from '@/lib/bridge-nav';
import { BarHead } from '@/components/ui/Head';
import { Btn, Field, List, Page, Person, Pill, Round, Row, Sec, Seg, Sheet, Small } from '@/components/ui/Ui';
import { AlertsBody } from './Alerts';

interface TeamData {
  members: { userId: string; name: string | null; email: string | null; phone: string | null; role: string; staffId: string | null; staffName: string | null }[];
  invites: { id: string; name: string | null; role: string; createdAt: string; expiresAt: string }[];
  staff: { id: string; name: string; userId: string | null }[];
}

/** Team (owner / manager): who is on it, invite with a WhatsApp link, remove someone. A laptop shows alerts beside it. */
export function TeamView({ myRole }: { myRole: string }) {
  const { t } = useI18n();
  const { back, phone } = useBridgeNav();
  const [inviting, setInviting] = useState(false);
  const { data, reload } = useLoad<TeamData>('/team');
  const [staffId, setStaffId] = useState<string>('');
  const [role, setRole] = useState<'staff' | 'manager'>('staff');
  const [made, setMade] = useState<{ link: string; whatsapp: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [removing, setRemoving] = useState<{ id: string; name: string } | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const remove = async () => {
    if (!removing) return;
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      await api(`/team/members/${removing.id}`, { method: 'DELETE' });
      setRemoving(null);
      reload();
    } catch (e) {
      setRemoveError((e as ApiError).message);
    } finally {
      setRemoveBusy(false);
    }
  };
  const free = useMemo(() => (data?.staff ?? []).filter((s) => !s.userId), [data]);

  const invite = async () => {
    setBusy(true);
    setError(null);
    try {
      setMade(await api('/team/invites', { body: { role, staffId: staffId || null } }));
      reload();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  const start = (id: string) => { setMade(null); setCopied(false); setError(null); setStaffId(id); setRole('staff'); setInviting(true); };
  const names = (data?.members ?? []).map((m) => (
    <Row key={m.userId} lead={<Person name={m.name ?? m.email} size={44} />} t={m.name ?? m.email ?? m.phone} sub={[t(`team.role.${m.role}`), m.staffName !== m.name && m.staffName].filter(Boolean).join(', ')} go={false}
      end={m.role !== 'owner' && (myRole === 'owner' || m.role === 'staff') && <button type="button" className="u-link tap" onClick={() => setRemoving({ id: m.userId, name: m.name ?? m.email ?? '' })}>{t('team.remove')}</button>} />
  ));
  const invited = new Set((data?.invites ?? []).map((i) => i.name));
  const people = (
    <>
      {!data && <div className="u-sk" style={{ height: 180 }} aria-busy="true" />}
      {data && (
        <List data-testid="team-list">
          {names}
          {data.invites.map((i) => <Row key={i.id} lead={<Person name={i.name} size={44} />} t={i.name ?? t('team.someone')} sub={`${t(`team.role.${i.role}`)}, ${t('team.not_joined')}`} end={<button type="button" className="u-link tap" onClick={async () => { await api(`/team/invites/${i.id}`, { method: 'DELETE' }).catch((e) => setError((e as ApiError).message)); void reload(); }}>{t('team.cancel_invite')}</button>} />)}
          {free.filter((s) => !invited.has(s.name)).map((s) => <Row key={s.id} lead={<Person name={s.name} size={44} />} t={s.name} sub={t('team.not_invited')} end={<Pill onClick={() => start(s.id)} aria-label={t('team.invite_name', { name: s.name })}>{t('team.invite')}</Pill>} />)}
        </List>
      )}
      {error && !inviting && <p className="u-err">{error}</p>}
      <Sec title={t('team.can')}><List>{(['staff', 'manager'] as const).map((r) => <Row key={r} t={t(`team.role.${r}`)} sub={t(`team.role.${r}.desc`)} />)}</List></Sec>
    </>
  );
  return (
    <Page data-testid="team-view">
      {removing && <HoldDialog title={t('team.remove')} body={t('team.remove_confirm', { name: removing.name })} action={t('team.hold_remove')} busy={removeBusy} error={removeError} onConfirm={remove} onClose={() => { setRemoving(null); setRemoveError(null); }} />}
      {phone ? (
        <>
          <BarHead root title={t('nav.team')} onBack={back} end={<Round n="plus" label={t('team.invite_someone')} onClick={() => start(free[0]?.id ?? '')} data-testid="team-new" />} />
          {people}
        </>
      ) : (
        <>
          <BarHead root title={t('nav.team_alerts')} onBack={back} />
          <div className="u-cols half">
            <Sec title={t('nav.team')} className="tm-col" end={<button type="button" className="u-link" onClick={() => start(free[0]?.id ?? '')} data-testid="team-new">{t('team.invite_someone')}</button>}><div className="u-col">{people}</div></Sec>
            <Sec title={t('nav.alerts')}><AlertsBody /></Sec>
          </div>
        </>
      )}
      {inviting && (
        <Sheet title={t('team.invite_someone')} onClose={() => setInviting(false)} testId="team-sheet">
          {!made ? (
            <div className="u-stack">
              <Field label={t('team.who')}>
                <select className="u-input" value={staffId} onChange={(e) => setStaffId(e.target.value)} data-testid="team-staff">
                  {free.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  <option value="">{t('team.someone_else')}</option>
                </select>
              </Field>
              {myRole === 'owner' && <Seg label={t('team.role')} items={(['staff', 'manager'] as const).map((r) => ({ k: r, label: t(`team.role.${r}`) }))} value={role} onChange={setRole} />}
              <Small>{t(`team.role.${role}.desc`)}</Small>
              {error && <p className="u-err">{error}</p>}
              <Btn disabled={busy} onClick={invite} data-testid="team-invite">{busy ? t('common.wait') : t('team.make_link')}</Btn>
            </div>
          ) : (
            <div className="u-stack" data-testid="team-link">
              <Small>{t('team.link_ready')}</Small>
              <input className="u-input" readOnly value={made.link} aria-label={t('team.link')} onFocus={(e) => e.target.select()} />
              <Btn href={made.whatsapp}>{t('team.send_whatsapp')}</Btn>
              <Btn kind="soft" onClick={() => navigator.clipboard?.writeText(made.link).then(() => setCopied(true))}>{copied ? t('team.copied') : t('team.copy')}</Btn>
            </div>
          )}
        </Sheet>
      )}
    </Page>
  );
}
