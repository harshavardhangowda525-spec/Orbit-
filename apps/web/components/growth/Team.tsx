'use client';

import { AnimatePresence, Collapse } from '@/components/motion/Kit';
import { useEffect, useMemo, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useLoad } from '@/lib/useLoad';
import { HoldDialog } from '@/components/premium/HoldButton';
import './growth.css';

interface TeamData {
  members: { userId: string; name: string | null; email: string | null; phone: string | null; role: string; staffId: string | null; staffName: string | null }[];
  invites: { id: string; name: string | null; role: string; createdAt: string; expiresAt: string }[];
  staff: { id: string; name: string; userId: string | null }[];
}

/** Team (owner / manager): invite each person with a WhatsApp link, see who has joined, remove someone. */
export function TeamView({ myRole }: { myRole: string }) {
  const { t } = useI18n();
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
  useEffect(() => {
    if (!staffId && free[0]) setStaffId(free[0].id);
  }, [free, staffId]);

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

  return (
    <section className="stack" data-testid="team-view">
      {removing && <HoldDialog title={t('team.remove')} body={t('team.remove_confirm', { name: removing.name })} action={t('team.hold_remove')} busy={removeBusy} error={removeError} onConfirm={remove} onClose={() => { setRemoving(null); setRemoveError(null); }} />}
      <div className="card stack g-rise">
        <div>
          <h2 style={{ margin: 0 }}>{t('team.title')}</h2>
          <p className="small muted" style={{ margin: '4px 0 0' }}>{t('team.sub')}</p>
        </div>
        {!made ? (
          <div className="stack" style={{ gap: 10 }}>
            <label className="stack" style={{ gap: 6 }}>
              <span className="small" style={{ fontWeight: 700 }}>{t('team.who')}</span>
              <select className="input" value={staffId} onChange={(e) => setStaffId(e.target.value)} data-testid="team-staff">
                {free.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                <option value="">{t('team.someone_else')}</option>
              </select>
            </label>
            {myRole === 'owner' && (
              <div className="g-seg row" role="group" aria-label={t('team.role')} style={{ gap: 6 }}>
                {(['staff', 'manager'] as const).map((r) => (
                  <button key={r} type="button" className="chip" aria-pressed={role === r} onClick={() => setRole(r)}>{t(`team.role.${r}`)}</button>
                ))}
              </div>
            )}
            <p className="small muted" style={{ margin: 0 }}>{t(`team.role.${role}.desc`)}</p>
            <button className="btn primary g-big" disabled={busy} onClick={invite} data-testid="team-invite">{t('team.make_link')}</button>
          </div>
        ) : (
          <div className="stack g-rise" style={{ gap: 10 }} data-testid="team-link">
            <p style={{ margin: 0 }}>{t('team.link_ready')}</p>
            <a className="btn g-wa g-big" href={made.whatsapp} target="_blank" rel="noopener">{t('team.send_whatsapp')}</a>
            <div className="row" style={{ gap: 8 }}>
              <input className="input" readOnly value={made.link} aria-label={t('team.link')} onFocus={(e) => e.target.select()} />
              <button className="btn small" onClick={() => navigator.clipboard?.writeText(made.link).then(() => setCopied(true))}>{copied ? t('team.copied') : t('team.copy')}</button>
            </div>
            <button className="link-btn small" onClick={() => { setMade(null); setCopied(false); }}>{t('team.another')}</button>
          </div>
        )}
        {error && <p className="error small">{error}</p>}
      </div>

      <div className="card stack g-rise" style={{ animationDelay: '.08s' }}>
        <b>{t('team.members')}</b>
        <AnimatePresence initial={false}>
        {data?.members.map((m) => (
          <Collapse key={m.userId} className="list-item" style={{ gap: 12 }}>
            <span className="agent-dot a-nudge" aria-hidden>{(m.name ?? m.email ?? '?')[0]?.toUpperCase()}</span>
            <div className="grow" style={{ minWidth: 0 }}>
              <b>{m.name ?? m.email ?? m.phone}</b>
              <div className="small muted">{t(`team.role.${m.role}`)}{m.staffName ? ` · ${m.staffName}` : ''}</div>
            </div>
            {m.role !== 'owner' && (myRole === 'owner' || m.role === 'staff') && (
              <button className="link-btn small" onClick={() => setRemoving({ id: m.userId, name: m.name ?? m.email ?? '' })}>{t('team.remove')}</button>
            )}
          </Collapse>
        ))}
        </AnimatePresence>
        {!!data?.invites.length && (
          <>
            <b className="small" style={{ marginTop: 6 }}>{t('team.waiting')}</b>
            <AnimatePresence initial={false}>
            {data.invites.map((i) => (
              <Collapse key={i.id} className="list-item" style={{ gap: 12 }}>
                <span className="agent-dot" aria-hidden>…</span>
                <div className="grow"><b>{i.name ?? t('team.someone')}</b><div className="small muted">{t(`team.role.${i.role}`)} · {t('team.not_joined')}</div></div>
                <button className="link-btn small" onClick={async () => { await api(`/team/invites/${i.id}`, { method: 'DELETE' }); reload(); }}>{t('team.cancel_invite')}</button>
              </Collapse>
            ))}
            </AnimatePresence>
          </>
        )}
      </div>
    </section>
  );
}
