'use client';

import '../chat.css';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useI18n } from '@/lib/i18n';
import { AGENT_COLOR } from '@/components/bridge/Liquid';
import { AnimatePresence, motion, SPRING, haptic, useToast } from '@/components/motion/Kit';

interface Member { agent: string; name: string; enabled: boolean }

/** A few names that suit each job, to tap instead of type. */
const IDEAS: Record<string, string[]> = {
  orbit: ['Sarthi', 'Mitra', 'Guru'],
  aria: ['Asha', 'Riya', 'Priya'],
  nudge: ['Neel', 'Tara', 'Kabir'],
  ledger: ['Lakshmi', 'Arjun', 'Mohan'],
  vox: ['Veena', 'Dev', 'Isha'],
  spark: ['Sana', 'Kiran', 'Meher'],
  muse: ['Kala', 'Rang', 'Noor'],
  khata: ['Ganesh', 'Ravi', 'Anu'],
};

/**
 * Name your Crew: give each Crew member a name your customers will hear. A live
 * bubble shows how they will introduce themselves. Pro and above.
 */
export default function CrewNamesPage() {
  const { t } = useI18n();
  const { me, business, loading } = useSession();
  const router = useRouter();
  const toast = useToast();
  const [crew, setCrew] = useState<Member[] | null>(null);
  const [canName, setCanName] = useState(true);
  const [names, setNames] = useState<Record<string, string>>({});
  const [focus, setFocus] = useState('aria');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && !me) router.replace('/login');
  }, [loading, me, router]);

  useEffect(() => {
    if (!business && !me?.impersonation) return;
    api<{ canName: boolean; crew: Member[] }>('/crew/settings')
      .then((s) => {
        const list = s.crew.filter((c) => c.enabled);
        setCrew(list);
        setCanName(s.canName);
        setNames(Object.fromEntries(list.map((c) => [c.agent, c.name])));
        if (!list.some((c) => c.agent === 'aria') && list[0]) setFocus(list[0].agent);
      })
      .catch(() => setCrew([]));
  }, [business, me]);

  const changed = useMemo(() => (crew ?? []).filter((c) => (names[c.agent] ?? '').trim() && names[c.agent]!.trim() !== c.name), [crew, names]);
  const previewName = (names[focus] ?? '').trim() || crew?.find((c) => c.agent === focus)?.name || '';

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      for (const c of changed) await api(`/crew/${c.agent}`, { method: 'PATCH', body: { displayName: names[c.agent]!.trim() } });
      setCrew((l) => (l ?? []).map((c) => ({ ...c, name: names[c.agent]?.trim() || c.name })));
      haptic(16);
      toast.show({ title: t('crewnames.saved'), sub: changed.map((c) => names[c.agent]!.trim()).join(' · '), color: AGENT_COLOR[focus] ?? '#0A64FF', initial: '✓' });
    } catch (e) {
      if (e instanceof ApiError && e.code === 'upgrade_needed') setCanName(false);
      setError(e instanceof ApiError ? e.message : t('crewnames.failed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="chats-page cn-page" data-testid="crew-names">
      <div className="chats-blob b1" aria-hidden />
      <div className="chats-blob b2" aria-hidden />
      <div className="cn-wrap">
        <div className="cn-bar">
          <Link href="/chat" className="chats-menu" aria-label={t('link.approve.back')}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m15 5-7 7 7 7" /></svg>
          </Link>
          <h1>{t('crewnames.title')}</h1>
        </div>
        <p className="cn-sub">{t('crewnames.sub')}</p>

        {/* How they will introduce themselves */}
        <div className="cn-preview" aria-live="polite">
          <span className="cn-av" style={{ background: AGENT_COLOR[focus] ?? '#0A64FF' }}>{previewName[0]?.toUpperCase()}</span>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div key={`${focus}:${previewName}`} className="cn-bubble" initial={{ opacity: 0, y: 8, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -6, scale: 0.98 }} transition={SPRING} data-testid="crew-preview">
              {t('crewnames.preview', { name: previewName, business: business?.name ?? '' })}
            </motion.div>
          </AnimatePresence>
        </div>

        {!canName && (
          <div className="cn-lock" data-testid="crew-lock">
            <span className="ic" aria-hidden>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
            </span>
            <span className="mid"><b>{t('crewnames.lock_title')}</b><small>{t('crewnames.lock_sub')}</small></span>
            <Link href="/bridge?view=plan" className="cn-up">{t('crewnames.see_plans')}</Link>
          </div>
        )}

        <div className="cn-list">
          {!crew && [0, 1, 2].map((i) => <div key={i} className="lq-conv-sk" style={{ borderRadius: 22, marginBottom: 10 }} />)}
          {crew?.map((c) => (
            <div key={c.agent} className={`cn-row${focus === c.agent ? ' on' : ''}`} data-agent={c.agent}>
              <label className="cn-top">
                <span className="cn-av sm" style={{ background: AGENT_COLOR[c.agent] ?? '#0A64FF' }}>{(names[c.agent] || c.name)[0]?.toUpperCase()}</span>
                <span className="cn-role">{t(`agent.${c.agent}.role`)}</span>
                <input
                  value={names[c.agent] ?? ''}
                  maxLength={40}
                  disabled={!canName}
                  onFocus={() => setFocus(c.agent)}
                  onChange={(e) => setNames((n) => ({ ...n, [c.agent]: e.target.value }))}
                  aria-label={t('crewnames.name_for', { role: t(`agent.${c.agent}.role`) })}
                />
              </label>
              {canName && (
                <div className="cn-ideas">
                  {(IDEAS[c.agent] ?? []).map((idea) => (
                    <button key={idea} type="button" className={names[c.agent] === idea ? 'on' : ''} onClick={() => { setFocus(c.agent); setNames((n) => ({ ...n, [c.agent]: idea })); haptic(4); }}>{idea}</button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {error && <p className="cn-err" role="alert">{error}</p>}
        {canName && (
          <button className="cn-save" disabled={saving || changed.length === 0} onClick={save} data-testid="crew-save">
            {saving ? t('crewnames.saving') : changed.length ? t('crewnames.save', { count: changed.length }) : t('crewnames.no_changes')}
          </button>
        )}
      </div>
    </main>
  );
}
