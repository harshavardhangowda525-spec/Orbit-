'use client';

import '@/components/growth/growth.css';
import './onboarding.css';

import { SnapPriceList } from '@/components/snap/SnapPriceList';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BUSINESS_TYPES, WEEKDAYS, type WeeklyHours, type Weekday } from '@orbit/shared';
import { api, ApiError, session } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { Checklist } from '@/components/LiveLinks';
import Link from 'next/link';
import { SpaceBackdrop } from '@/components/SpaceBackdrop';
import { useSky } from '@/lib/sky';

type Step = 'type' | 'import' | 'name' | 'services' | 'hours' | 'staff' | 'calendar' | 'live';
const STEPS: Step[] = ['type', 'import', 'name', 'services', 'hours', 'staff', 'calendar', 'live'];
const SUB_KEY = 'orbit.ob.sub';

/** Line icons for the business-type tiles (24px, 1.8 stroke). */
const TYPE_ICON: Record<string, string> = {
  clinic: 'M12 5v14M5 12h14',
  dental_clinic: 'M7 4C5 4 4 6 4 8c0 3 2 5 2.5 8S7.5 20 8.5 20s1.5-3 3.5-3 2.5 3 3.5 3 1.5-1 2-4 2.5-5 2.5-8c0-2-1-4-3-4s-3 1-5 1-3-1-5-1z',
  salon: 'M8.5 6.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M8.5 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M8 8l12 9M8 16l12-9',
  spa: 'M12 20c-5 0-8-4-8-8 4 0 8 3 8 8Zm0 0c5 0 8-4 8-8-4 0-8 3-8 8Zm0 0c-3-4-2-9 0-12 2 3 3 8 0 12',
  gym: 'M3 9v6M6.5 6.5v11M17.5 6.5v11M21 9v6M6.5 12h11',
  yoga_studio: 'M13.5 4.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0M5 10h14M12 10v4l-4 6M12 14l4 6',
  coaching_centre: 'M3 5h18v11H3zM8 20l4-4 4 4',
  tuition: 'M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z',
  restaurant: 'M7 3v7a2 2 0 0 0 4 0V3M9 12v9M17 21V3c-2 0-3 3-3 7h3',
  retail: 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2',
  repair: 'M14.5 4.5a4 4 0 0 0 5 5L11 18a2.1 2.1 0 0 1-3-3Z',
  real_estate: 'M3 11l9-7 9 7M5 10v10h14V10M10 20v-5h4v5',
  other: 'M6 12h.01M12 12h.01M18 12h.01',
};
const CHECK = <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden><path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;

interface Svc { id?: string; name: string; durationMin: number; price: number | null }
interface Draft {
  name: string;
  phone: string;
  address: string;
  description: string;
  hours: WeeklyHours;
  services: Svc[];
  staff: { id?: string; name: string }[];
}

export default function Onboarding() {
  const sky = useSky();
  const { t, lang } = useI18n();
  const { me, loading, business, refresh, chooseBusiness } = useSession();
  const router = useRouter();
  const [step, setStep] = useState<Step | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [state, setState] = useState<any>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [types, setTypes] = useState<{ type: string; icon: string }[]>([]);

  const go = (s: Step) => {
    setError(null);
    setStep(s);
    try {
      if (['name', 'services', 'hours', 'staff'].includes(s)) localStorage.setItem(SUB_KEY, s);
    } catch {}
    window.scrollTo(0, 0);
  };

  const load = useCallback(async () => {
    const s = await api('/onboarding/state');
    setState(s);
    const imported = s.profile?.import_source ?? {};
    setDraft((d) => ({
      name: d?.name ?? (s.business.onboardingStep <= 4 && imported.name && s.business.name.startsWith('My ') ? imported.name : s.business.name),
      phone: d?.phone ?? (s.profile?.phone ?? imported.phone ?? ''),
      address: d?.address ?? (s.profile?.address ?? imported.address ?? ''),
      description: d?.description ?? (s.profile?.description ?? imported.description ?? ''),
      hours: d?.hours ?? s.profile?.hours,
      services: s.services,
      staff: s.staff,
    }));
    return s;
  }, []);

  // Resume where the owner left off.
  useEffect(() => {
    if (loading) return;
    if (!me) return router.replace('/login');
    api('/onboarding/types').then(setTypes).catch(() => undefined);
    if (!business) return setStep('type');
    load()
      .then((s) => {
        const n = s.business.onboardingStep;
        let sub: Step = 'name';
        try {
          sub = (localStorage.getItem(SUB_KEY) as Step) || 'name';
        } catch {}
        setStep(s.business.status !== 'onboarding' ? 'live' : n <= 3 ? 'import' : n === 4 ? sub : n === 5 ? 'calendar' : 'live');
      })
      .catch((e) => setError((e as ApiError).message));
  }, [loading, me, business, load, router]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  async function saveEssentials(final: boolean) {
    if (!draft) return;
    await api('/onboarding/essentials', {
      method: 'PUT',
      body: {
        name: draft.name,
        phone: draft.phone || null,
        address: draft.address || null,
        description: draft.description || null,
        hours: draft.hours,
        services: draft.services.filter((s) => s.name.trim()),
        staff: draft.staff.filter((s) => s.name.trim()),
        final,
      },
    });
    const s = await load();
    setDraft((d) => d && { ...d, services: s.services, staff: s.staff });
  }

  const idx = step ? STEPS.indexOf(step) : 0;
  const back = idx > 0 && step !== 'live' ? () => go(STEPS[idx - 1]) : null;

  if (!step) {
    return (
      <main className={`page center space-theme ${sky}`}>
        <SpaceBackdrop variant="app" />
        <p className="muted">{error ?? t('common.loading')}</p>
      </main>
    );
  }

  return (
    <main className={`page ob space-theme ${sky}`}>
      <i className="ob-blob a" aria-hidden /><i className="ob-blob b" aria-hidden />
      {step !== 'live' && (
        <div className="ob-head">
          {back ? (
            <button className="ob-round" aria-label={t('common.back')} onClick={back}>
              <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden><path d="M8 2 2 8l6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          ) : (
            <span className="ob-round ghost" aria-hidden />
          )}
          <div className="ob-prog">
            <div className="ob-step">{t('ob.step_of', { n: Math.min(idx + 1, STEPS.length), total: STEPS.length })}</div>
            <div className="ob-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(((idx + 1) / STEPS.length) * 100)}>
              <div style={{ width: `${((idx + 1) / STEPS.length) * 100}%` }} />
            </div>
          </div>
        </div>
      )}

      {step === 'type' && (() => {
        const chosen = picked ?? state?.business?.type ?? null;
        const list = types.length ? types.map((x) => x.type) : [...BUSINESS_TYPES];
        return (
          <section className="ob-step-in">
            <h1 className="ob-h1">{t('ob.type.title')}</h1>
            <p className="ob-sub">{t('ob.type.sub')}</p>
            <div className="ob-types">
              {list.map((ty, i) => (
                <button key={ty} className="ob-tile" aria-pressed={chosen === ty} disabled={busy} data-type={ty} style={{ animationDelay: `${(0.03 * i).toFixed(2)}s` }} onClick={() => setPicked(ty)} aria-label={t(`type.${ty}`)}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={TYPE_ICON[ty] ?? TYPE_ICON.other} /></svg>
                  <span aria-hidden>{t(`type_short.${ty}`)}</span>
                  {chosen === ty && <i className="ob-tick" aria-hidden>{CHECK}</i>}
                </button>
              ))}
            </div>
            <div className="ob-foot">
              <button
                className="ob-btn" data-testid="type-continue" disabled={busy || !chosen}
                onClick={() =>
                  chosen && run(async () => {
                    if (!business) {
                      let referralCode: string | undefined;
                      try { referralCode = localStorage.getItem('orbit.ref') ?? undefined; } catch { /* private mode */ }
                      const r = await api<{ businessId: string }>('/onboarding/business', { body: { type: chosen, language: lang, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...(referralCode ? { referralCode } : {}) }, business: false });
                      try { localStorage.removeItem('orbit.ref'); } catch { /* private mode */ }
                      session.setBusinessId(r.businessId);
                      chooseBusiness(r.businessId);
                      await refresh();
                    } else if (state?.business?.type !== chosen) {
                      await api('/onboarding/type', { method: 'PUT', body: { type: chosen } });
                      setDraft(null);
                    }
                    await load();
                    go('import');
                  })
                }
              >
                {chosen ? t('ob.type.continue_as', { type: t(`type_short.${chosen}`).toLowerCase() }) : t('ob.type.pick')}
              </button>
            </div>
          </section>
        );
      })()}

      {step === 'import' && <ImportStep busy={busy} run={run} onDone={async (fields) => {
        await api('/onboarding/import', { method: 'PUT', body: { fields } });
        if (fields) {
          setDraft((d) => d && {
            ...d,
            name: fields.name ?? d.name,
            phone: fields.phone ?? d.phone,
            address: fields.address ?? d.address,
            description: fields.description ?? d.description,
            hours: fields.hours ?? d.hours,
          });
        }
        go('name');
      }} />}

      {step === 'name' && draft && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); run(async () => { await saveEssentials(false); go('services'); }); }}>
          <h1>{t('ob.name.title')}</h1>
          <div className="field">
            <label htmlFor="bname">{t('ob.name.label')}</label>
            <input id="bname" className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required minLength={2} maxLength={80} autoFocus />
          </div>
          <div className="field">
            <label htmlFor="bphone">{t('ob.name.phone')}</label>
            <input id="bphone" className="input" type="tel" inputMode="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} placeholder={t('common.optional')} />
          </div>
          <div className="field">
            <label htmlFor="baddr">{t('ob.name.address')}</label>
            <input id="baddr" className="input" value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} placeholder={t('common.optional')} />
          </div>
          <button className="btn primary big block" disabled={busy || draft.name.trim().length < 2}>{t('common.continue')}</button>
        </form>
      )}

      {step === 'services' && draft && (
        <ServicesStep
          draft={draft} setDraft={setDraft} busy={busy}
          onNext={() => run(async () => { await saveEssentials(false); go('hours'); })}
          // Snap adds services on the server: keep what is on screen first, then show the new list.
          beforeSnap={() => saveEssentials(false)}
          afterSnap={async () => { const s = await load(); setDraft((d) => d && { ...d, services: s.services }); }}
        />
      )}

      {step === 'hours' && draft && (
        <HoursStep hours={draft.hours} setHours={(h) => setDraft({ ...draft, hours: h })} busy={busy} onNext={() => run(async () => { await saveEssentials(false); go('staff'); })} />
      )}

      {step === 'staff' && draft && (
        <StaffStep draft={draft} setDraft={setDraft} busy={busy} onNext={() => run(async () => { await saveEssentials(true); go('calendar'); })} />
      )}

      {step === 'calendar' && (
        <section className="stack">
          <h1>{t('ob.cal.title')}</h1>
          <p className="muted">{t('ob.cal.sub')}</p>
          {(['google', 'builtin'] as const).map((mode) => (
            <button key={mode} className={`btn big block ${mode === 'builtin' ? 'primary' : 'ghost'}`} disabled={busy} data-mode={mode}
              onClick={() => run(async () => {
                await api('/onboarding/calendar', { method: 'PUT', body: { mode } });
                await api('/onboarding/launch', { body: {} });
                try { localStorage.removeItem(SUB_KEY); } catch {}
                await refresh();
                await load();
                go('live');
              })}>
              {mode === 'google' ? `📅 ${t('ob.cal.google')}` : `🗓️ ${t('ob.cal.builtin')}`}
            </button>
          ))}
          {state?.business?.calendarMode === 'google' && <p className="note small">{t('ob.cal.google_note')}</p>}
        </section>
      )}

      {step === 'live' && state && (
        <LiveScreen state={state} busy={busy} relaunch={() => run(async () => { await api('/onboarding/launch', { body: {} }); await refresh(); await load(); })} />
      )}

      {error && <p className="error" role="alert" style={{ marginTop: 16 }}>{error}</p>}
    </main>
  );
}

function ImportStep({ busy, run, onDone }: { busy: boolean; run: (fn: () => Promise<void>) => void; onDone: (fields: any) => Promise<void> }) {
  const [google, setGoogle] = useState<boolean | null>(null);
  useEffect(() => {
    api<{ available: boolean }>('/onboarding/google').then((r) => setGoogle(r.available)).catch(() => setGoogle(false));
  }, []);
  if (google === null) return null;
  return google ? <GoogleImport busy={busy} run={run} onDone={onDone} /> : <LinkImport busy={busy} run={run} onDone={onDone} />;
}

/** Set up from Google Maps: find the business, watch the details fill in, "Looks right". */
function GoogleImport({ busy, run, onDone }: { busy: boolean; run: (fn: () => Promise<void>) => void; onDone: (fields: any) => Promise<void> }) {
  const { t } = useI18n();
  const [input, setInput] = useState('');
  const [places, setPlaces] = useState<{ placeId: string; name: string; address: string | null; rating: number | null; reviews: number | null; category: string | null }[] | null>(null);
  const [place, setPlace] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);
  const find = () => run(async () => {
    setError(null);
    try {
      const r = await api<{ places: any[] }>('/onboarding/google/search', { body: { query: input } });
      setPlaces(r.places);
      if (r.places.length === 1) await pick(r.places[0].placeId);
    } catch (e) {
      setError((e as ApiError).message);
    }
  });
  const pick = async (placeId: string) => {
    setPlace(await api('/onboarding/google/place', { body: { placeId } }));
  };
  if (place) {
    const rows = [
      { k: 'address', show: !!place.address, text: place.address },
      { k: 'phone', show: !!place.phone, text: place.phone },
      { k: 'hours', show: !!place.hours, text: t('ob.google.hours_found') },
      { k: 'photos', show: place.photos.length > 0, text: t('ob.import.photos', { count: place.photos.length }) },
      { k: 'review', show: true, text: t('ob.google.review_link') },
    ].filter((r) => r.show);
    return (
      <section className="stack" data-testid="google-found">
        <div className="card row g-pop-in" style={{ gap: 14, animation: 'g-pop .5s var(--ease)' }}>
          {place.photos[0] ? <img src={place.photos[0]} alt="" style={{ width: 64, height: 64, borderRadius: 18, objectFit: 'cover' }} /> : <span className="agent-dot lg a-orbit" aria-hidden>{place.name[0]}</span>}
          <div className="grow"><b style={{ fontSize: 20 }}>{place.name}</b><div className="small muted">{place.city ?? place.address}</div>{place.rating && <div className="small" style={{ color: '#FFC857', fontWeight: 800 }}>★ {place.rating} · {t('ob.google.reviews', { count: place.reviews ?? 0 })}</div>}</div>
        </div>
        <b className="small">{t('ob.google.filling')}</b>
        {rows.map((r, i) => (
          <div key={r.k} className="g-step" style={{ opacity: 0, animation: `g-rise .5s var(--ease) ${0.25 + i * 0.35}s forwards` }}>
            <span className="dot on" style={{ animationDelay: `${0.5 + i * 0.35}s` }} aria-hidden>✓</span>
            <span className="small" style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.text}</span>
          </div>
        ))}
        <button className="btn primary big block" style={{ animation: 'g-glow 2s ease-in-out infinite 2s' }} disabled={busy} data-testid="google-use"
          onClick={() => run(() => onDone({ name: place.name, phone: place.phone, address: place.address, website: place.website ?? undefined, photos: place.photos, reviewUrl: place.reviewUrl, hours: place.hours ?? undefined, googlePlaceId: place.placeId }))}>
          {t('ob.google.looks_right')}
        </button>
        <button className="btn ghost block" disabled={busy} onClick={() => { setPlace(null); }}>{t('ob.google.not_mine')}</button>
      </section>
    );
  }
  return (
    <section className="stack" data-testid="google-import">
      <div className="g-bell" style={{ alignSelf: 'center', width: 120, height: 120 }} aria-hidden>
        <span className="wave" style={{ borderColor: 'rgba(94,224,181,.6)' }} /><span className="wave" style={{ borderColor: 'rgba(94,224,181,.6)' }} />
        <svg width="72" height="72" viewBox="0 0 24 24" style={{ filter: 'drop-shadow(0 12px 24px rgba(94,224,181,.5))', animation: 'g-float 3s ease-in-out infinite' }}><path d="M12 22s7-6.1 7-12a7 7 0 1 0-14 0c0 5.9 7 12 7 12z" fill="#5EE0B5" /><circle cx="12" cy="10" r="3" fill="#10332A" /></svg>
      </div>
      <h1 style={{ textAlign: 'center' }}>{t('ob.google.title')}</h1>
      <p className="muted" style={{ textAlign: 'center', marginTop: -6 }}>{t('ob.google.sub')}</p>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); find(); }}>
        <input className="input" aria-label={t('ob.google.title')} value={input} onChange={(e) => setInput(e.target.value)} placeholder={t('ob.google.placeholder')} data-testid="google-query" />
        <button className="btn primary big block" disabled={busy || input.trim().length < 2}>{busy ? t('common.wait') : t('ob.google.find')}</button>
      </form>
      {error && <p className="error small">{error}</p>}
      {places && places.length === 0 && <p className="muted small">{t('ob.google.none')}</p>}
      {places && places.length > 1 && places.map((p) => (
        <button key={p.placeId} className="card row" style={{ gap: 12, textAlign: 'left', cursor: 'pointer', border: 0, font: 'inherit', color: 'inherit' }} onClick={() => run(() => pick(p.placeId))}>
          <span className="agent-dot a-aria" aria-hidden>{p.name[0]}</span>
          <div className="grow"><b>{p.name}</b><div className="small muted">{[p.category, p.address].filter(Boolean).join(' · ')}</div></div>
          {p.rating && <span className="small" style={{ color: '#FFC857', fontWeight: 800 }}>★ {p.rating}</span>}
        </button>
      ))}
      <button className="btn ghost big block" disabled={busy} onClick={() => run(() => onDone(null))}>{t('ob.google.type_instead')}</button>
    </section>
  );
}

function LinkImport({ busy, run, onDone }: { busy: boolean; run: (fn: () => Promise<void>) => void; onDone: (fields: any) => Promise<void> }) {
  const { t } = useI18n();
  const [input, setInput] = useState('');
  const [result, setResult] = useState<any>(null);
  const [finding, setFinding] = useState(false);
  const keys = ['name', 'phone', 'address', 'description', ...(['instagram', 'website'].filter((k) => result?.fields?.[k]))];
  const find = () => run(async () => {
    setFinding(true);
    try { setResult(await api('/onboarding/import/preview', { body: { input } })); } finally { setFinding(false); }
  });
  const found = !!result?.ok && keys.some((k) => result.fields[k]);
  return (
    <section className="ob-step-in">
      <h1 className="ob-h1">{t('ob.import.title')}</h1>
      <p className="ob-sub">{t('ob.import.sub')}</p>
      <form className="ob-find" onSubmit={(e) => { e.preventDefault(); if (input.trim().length >= 2) find(); }}>
        <input aria-label={t('ob.import.title')} value={input} onChange={(e) => { setInput(e.target.value); setResult(null); }} placeholder={t('ob.import.placeholder')} />
        <button disabled={busy || input.trim().length < 2}>{t('ob.import.find')}</button>
      </form>
      <div className="ob-fields" data-testid="import-fields">
        {keys.map((k, i) => {
          const v = result?.fields?.[k];
          return (
            <div key={k} className="ob-frow">
              <span className="ob-fl">{t(`ob.import.field.${k}`)}</span>
              {finding ? <span className="ob-sh" /> : v ? (
                <>
                  <span className="ob-fv" style={{ animationDelay: `${(0.18 * i).toFixed(2)}s` }}>{String(v)}</span>
                  <span className="ob-ok" style={{ animationDelay: `${(0.18 * i).toFixed(2)}s` }}>{CHECK}</span>
                </>
              ) : <span className="ob-fv none">—</span>}
            </div>
          );
        })}
      </div>
      {result && !found && <p className="ob-note">{t(result.messageKey)}</p>}
      {result?.fields?.photos?.length > 0 && <p className="ob-note">{t('ob.import.photos', { count: result.fields.photos.length })}</p>}
      <div className="ob-foot">
        {found && <button className="ob-btn ob-pop" disabled={busy} onClick={() => run(() => onDone(result.fields))}>{t('ob.import.use')}</button>}
        <button className="ob-link" disabled={busy} onClick={() => run(() => onDone(null))}>{t('ob.import.skip')}</button>
      </div>
    </section>
  );
}

function ServicesStep({ draft, setDraft, busy, onNext, beforeSnap, afterSnap }: { draft: Draft; setDraft: (d: Draft) => void; busy: boolean; onNext: () => void; beforeSnap: () => Promise<void>; afterSnap: () => Promise<void> }) {
  const { t } = useI18n();
  const [snapping, setSnapping] = useState(false);
  const set = (i: number, patch: Partial<Svc>) => setDraft({ ...draft, services: draft.services.map((s, j) => (j === i ? { ...s, ...patch } : s)) });
  return (
    <section className="stack">
      <h1>{t('ob.svc.title')}</h1>
      <p className="muted">{t('ob.svc.sub')}</p>
      {snapping ? (
        <SnapPriceList onDone={async () => { await afterSnap(); setSnapping(false); }} onCancel={() => setSnapping(false)} />
      ) : (
        <button className="btn snap-cta block" disabled={busy} onClick={async () => { await beforeSnap(); setSnapping(true); }} data-testid="ob-snap">
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.6" /></svg>
          <span><b>{t('snap.snap')}</b><small>{t('snap.cta_sub')}</small></span>
        </button>
      )}
      <div className="svc svc-head"><span>{t('ob.svc.name')}</span><span>{t('ob.svc.minutes')}</span><span>{t('ob.svc.price')}</span><span /></div>
      {draft.services.map((s, i) => (
        <div className="svc" key={s.id ?? `new-${i}`}>
          <input className="input" aria-label={t('ob.svc.name')} value={s.name} onChange={(e) => set(i, { name: e.target.value })} />
          <input className="input" aria-label={t('ob.svc.minutes')} type="number" inputMode="numeric" min={0} max={1440} value={s.durationMin} onChange={(e) => set(i, { durationMin: Math.max(0, Number(e.target.value) || 0) })} />
          <input className="input" aria-label={t('ob.svc.price')} type="number" inputMode="decimal" min={0} placeholder={t('ob.svc.ask')} value={s.price ?? ''} onChange={(e) => set(i, { price: e.target.value === '' ? null : Math.max(0, Number(e.target.value)) })} />
          <button className="icon-btn" aria-label={t('common.remove')} disabled={draft.services.length <= 1} onClick={() => setDraft({ ...draft, services: draft.services.filter((_, j) => j !== i) })}>×</button>
        </div>
      ))}
      <button className="btn ghost block" onClick={() => setDraft({ ...draft, services: [...draft.services, { name: '', durationMin: 30, price: null }] })}>+ {t('ob.svc.add')}</button>
      <button className="btn primary big block" disabled={busy || !draft.services.some((s) => s.name.trim())} onClick={onNext}>{t('common.continue')}</button>
    </section>
  );
}

function HoursStep({ hours, setHours, busy, onNext }: { hours: WeeklyHours; setHours: (h: WeeklyHours) => void; busy: boolean; onNext: () => void }) {
  const { t } = useI18n();
  const setDay = (d: Weekday, patch: Partial<WeeklyHours[Weekday]>) => setHours({ ...hours, [d]: { ...hours[d], ...patch } });
  const valid = useMemo(() => WEEKDAYS.every((d) => !hours[d].open || (hours[d].ranges.length > 0 && hours[d].ranges.every((r) => r.from < r.to))), [hours]);
  return (
    <section className="stack">
      <h1>{t('ob.hours.title')}</h1>
      <p className="muted">{t('ob.hours.sub')}</p>
      <div className="ob-hours">
        {WEEKDAYS.map((d) => (
          <div className={`ob-day${hours[d].open ? '' : ' off'}`} key={d}>
            <b className="ob-day-name">{t(`weekday.short.${d}`)}</b>
            <div className="ob-day-times">
              {hours[d].open ? (
                <>
                  {hours[d].ranges.map((r, i) => (
                    <span key={i} className="ob-range">
                      <input type="time" aria-label={t('ob.hours.from')} value={r.from} onChange={(e) => setDay(d, { ranges: hours[d].ranges.map((x, j) => (j === i ? { ...x, from: e.target.value } : x)) })} />
                      <span aria-hidden>–</span>
                      <input type="time" aria-label={t('ob.hours.to')} value={r.to} onChange={(e) => setDay(d, { ranges: hours[d].ranges.map((x, j) => (j === i ? { ...x, to: e.target.value } : x)) })} />
                      {hours[d].ranges.length > 1 && <button className="ob-range-x" aria-label={t('common.remove')} onClick={() => setDay(d, { ranges: hours[d].ranges.filter((_, j) => j !== i) })}>×</button>}
                    </span>
                  ))}
                  {hours[d].ranges.length < 2 && (
                    <button className="ob-break" onClick={() => setDay(d, { ranges: [...hours[d].ranges, { from: '17:00', to: '21:00' }] })}>+ {t('ob.hours.add_break')}</button>
                  )}
                </>
              ) : (
                <span className="ob-closed">{t('common.closed')}</span>
              )}
            </div>
            <button className="switch" role="switch" aria-checked={hours[d].open} aria-label={t('ob.hours.open_on', { day: t(`weekday.${d}`) })}
              onClick={() => setDay(d, { open: !hours[d].open, ranges: hours[d].ranges.length ? hours[d].ranges : [{ from: '10:00', to: '19:00' }] })} />
          </div>
        ))}
      </div>
      <button className="btn ghost block" onClick={() => setHours(Object.fromEntries(WEEKDAYS.map((d) => [d, d === 'sun' ? hours.sun : { ...hours.mon }])) as WeeklyHours)}>
        {t('ob.hours.copy_monday')}
      </button>
      {!valid && <p className="error">{t('ob.hours.invalid')}</p>}
      <button className="btn primary big block" disabled={busy || !valid} onClick={onNext}>{t('common.continue')}</button>
    </section>
  );
}

function StaffStep({ draft, setDraft, busy, onNext }: { draft: Draft; setDraft: (d: Draft) => void; busy: boolean; onNext: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const add = () => {
    if (!name.trim()) return;
    setDraft({ ...draft, staff: [...draft.staff, { name: name.trim() }] });
    setName('');
  };
  return (
    <section className="stack">
      <h1>{t('ob.staff.title')}</h1>
      <p className="muted">{t('ob.staff.sub')}</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input className="input grow" aria-label={t('ob.staff.name')} placeholder={t('ob.staff.name')} value={name} onChange={(e) => setName(e.target.value)} />
        <button className="btn" disabled={!name.trim()}>{t('common.add')}</button>
      </form>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {draft.staff.map((s, i) => (
          <button key={s.id ?? i} className="chip" aria-label={`${t('common.remove')} ${s.name}`} onClick={() => setDraft({ ...draft, staff: draft.staff.filter((_, j) => j !== i) })}>
            {s.name} ×
          </button>
        ))}
      </div>
      <button className="btn primary big block" disabled={busy} onClick={onNext}>
        {draft.staff.length || name.trim() ? t('common.continue') : t('ob.staff.just_me')}
      </button>
    </section>
  );
}

const CONFETTI = Array.from({ length: 16 }, (_, i) => {
  const a = (i / 16) * Math.PI * 2;
  const d = 110 + (i % 3) * 40;
  return { x: Math.round(Math.cos(a) * d), y: Math.round(Math.sin(a) * d * 0.8 - 10), r: (i * 67) % 360, c: ['#0A64FF', '#F26B1D', '#1E9E5A', '#6B3FD9', '#E0A100', '#FF5A8A'][i % 6], d: (0.3 + (i % 4) * 0.04).toFixed(2) };
});

function LiveScreen({ state, busy, relaunch }: { state: any; busy: boolean; relaunch: () => void }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  if (!state.links) {
    return (
      <section className="ob-step-in">
        <h1 className="ob-h1">{t('ob.live.almost')}</h1>
        <div className="ob-foot"><button className="ob-btn" disabled={busy} onClick={relaunch}>{t('ob.live.go_live')}</button></div>
      </section>
    );
  }
  const links = state.links;
  const name = state.business.name;
  const share = `https://wa.me/?text=${encodeURIComponent(t('ob.live.share_text', { business: name, url: links.publicUrl }))}`;
  const copy = async () => {
    try { await navigator.clipboard.writeText(links.publicUrl); } catch { /* not allowed */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<title>${name}</title><div style="text-align:center;font-family:sans-serif;padding:40px"><h1>${name}</h1><div style="width:320px;margin:0 auto">${links.qrSvg}</div><p style="font-size:20px">${t('ob.live.qr_print')}</p></div>`);
    w.document.close();
    w.print();
  };
  return (
    <section className="ob-live">
      <div className="ob-burst" aria-hidden>
        <span className="ob-ring" />
        <svg width="80" height="80" viewBox="0 0 64 64"><circle cx="32" cy="32" r="30" fill="#1E9E5A" /><path className="ob-chk" d="M20 33l8 8 16-17" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        {CONFETTI.map((b, i) => <span key={i} className="ob-cf" style={{ ['--x' as any]: `${b.x}px`, ['--y' as any]: `${b.y}px`, ['--r' as any]: `${b.r}deg`, background: b.c, animationDelay: `${b.d}s` }} />)}
      </div>
      <div className="ob-in" style={{ animationDelay: '.2s' }}>
        <h1 className="ob-live-h">{t('ob.live.title')}</h1>
        <p className="ob-live-p">{t('ob.live.sub', { business: name })}</p>
      </div>
      <div className="ob-live-card ob-in" style={{ animationDelay: '.35s' }}>
        <div className="ob-cap">{t('ob.live.link')}</div>
        <div className="ob-url">
          <a href={links.publicUrl} target="_blank" rel="noreferrer" data-testid="public-link">{links.publicUrl.replace(/^https?:\/\//, '')}</a>
          <button className={copied ? 'done' : ''} onClick={copy}>{copied ? t('ob.live.copied') : t('common.copy')}</button>
        </div>
        <div className="ob-qr-row">
          <div className="qr ob-qr" role="img" aria-label={t('ob.live.qr')} dangerouslySetInnerHTML={{ __html: links.qrSvg }} />
          <div>
            <b>{t('ob.live.qr')}</b>
            <p>{t('ob.live.qr_sub')}</p>
            <button className="ob-dark" onClick={print}>{t('ob.live.print')}</button>
          </div>
        </div>
        <a className="ob-wa" href={share} target="_blank" rel="noreferrer">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M4 20l1.3-3.9A8 8 0 1 1 8 18.8Z" /></svg>
          {t('ob.live.share_whatsapp')}
        </a>
      </div>
      <div className="ob-live-foot ob-in" style={{ animationDelay: '.5s' }}>
        <Link className="ob-btn" href="/bridge">{t('ob.live.meet')}</Link>
        <a className="ob-link" href={links.testChatUrl} target="_blank" rel="noreferrer">{t('ob.live.test')}</a>
      </div>
      <details className="ob-more card">
        <summary><b>{t('ob.live.widget')}</b></summary>
        <p className="small muted" style={{ marginTop: 8 }}>{t('ob.live.widget_sub')}</p>
        <div className="code-box">{links.widgetCode}</div>
      </details>
      {state.checklist && <div className="ob-more"><Checklist items={state.checklist} /></div>}
    </section>
  );
}
