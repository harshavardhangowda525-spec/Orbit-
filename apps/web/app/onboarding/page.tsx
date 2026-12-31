'use client';

import '@/components/business/business.css';
import './onboarding.css';

import { SnapPriceList } from '@/components/snap/SnapPriceList';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { BUSINESS_TYPES, type WeeklyHours } from '@orbit/shared';
import { api, ApiError, session } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { HoursList } from '@/components/business/Hours';
import { Btn, Card, Field, Find, Ic, List, Person, Round, Row, Sec, Sheet, Tile, Val } from '@/components/ui/Ui';
import { Done, OpenPage, Tick, Title } from '@/components/ui/Open';

/** Five steps. "name" is step two's second face: typing the details instead of finding them. */
type Step = 'type' | 'find' | 'name' | 'services' | 'hours' | 'team' | 'live';
const NUM: Record<Exclude<Step, 'live'>, number> = { type: 1, find: 2, name: 2, services: 3, hours: 4, team: 5 };
const BACK: Partial<Record<Step, Step>> = { find: 'type', name: 'find', services: 'name', hours: 'services', team: 'hours' };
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
  const { t, lang } = useI18n();
  const { me, loading, business, refresh, chooseBusiness } = useSession();
  const router = useRouter();
  const [step, setStep] = useState<Step | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [state, setState] = useState<any>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Each step is a step in the browser's history too, so the phone's Back button goes one step back instead of leaving.
  const at = useRef<Step | null>(null);
  useEffect(() => {
    if (!at.current && step) window.history.replaceState({ ob: step }, '');
    at.current = step;
  }, [step]);
  useEffect(() => {
    const onBack = (e: PopStateEvent) => {
      const s = e.state?.ob as Step | undefined;
      if (!s || at.current === 'live') return;
      setError(null);
      setStep(s);
    };
    window.addEventListener('popstate', onBack);
    return () => window.removeEventListener('popstate', onBack);
  }, []);

  const go = (s: Step) => {
    setError(null);
    setStep(s);
    if (s !== at.current) window.history.pushState({ ob: s }, '');
    try {
      if (['name', 'services', 'hours', 'team'].includes(s)) localStorage.setItem(SUB_KEY, s);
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
    if (!business) return setStep('type');
    load()
      .then((s) => {
        const n = s.business.onboardingStep;
        let sub: Step = 'name';
        try {
          const saved = localStorage.getItem(SUB_KEY) ?? '';
          // An earlier version called the last step "staff".
          if (['services', 'hours', 'team', 'staff'].includes(saved)) sub = saved === 'staff' ? 'team' : (saved as Step);
        } catch {}
        setStep(s.business.status !== 'onboarding' ? 'live' : n <= 3 ? 'find' : n === 4 ? sub : n === 5 ? 'team' : 'live');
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

  async function saveEssentials(final: boolean, d: Draft | null = draft) {
    if (!d) return;
    await api('/onboarding/essentials', {
      method: 'PUT',
      body: {
        name: d.name,
        phone: d.phone || null,
        address: d.address || null,
        description: d.description || null,
        hours: d.hours,
        services: d.services.filter((s) => s.name.trim()),
        staff: d.staff.filter((s) => s.name.trim()),
        final,
      },
    });
    const s = await load();
    setDraft({ ...d, services: s.services, staff: s.staff });
  }

  /** Details found on Google or behind a link: keep them, and skip the typing when there is a name. */
  async function takeFound(fields: any | null) {
    await api('/onboarding/import', { method: 'PUT', body: { fields } });
    if (!fields || !draft) {
      // "My Salon" is only a stand-in until the owner types the real name.
      if (draft && /^My /.test(draft.name) && draft.name === state?.business?.name) setDraft({ ...draft, name: '' });
      return go('name');
    }
    const d: Draft = { ...draft, name: fields.name ?? draft.name, phone: fields.phone ?? draft.phone, address: fields.address ?? draft.address, description: fields.description ?? draft.description, hours: fields.hours ?? draft.hours };
    setDraft(d);
    if (!fields.name) return go('name');
    try {
      await saveEssentials(false, d);
      go('services');
    } catch (e) {
      // Something found does not look right (a phone number, say): show it so it can be fixed.
      go('name');
      setError((e as ApiError).message);
    }
  }

  if (!step) return <OpenPage busy={!error}>{error ? <Card><div className="u-empty" role="alert">{error}</div></Card> : <><div className="u-sk" style={{ height: 44 }} /><div className="u-sk" style={{ height: 320 }} /></>}</OpenPage>;

  const back = step !== 'live' && BACK[step] ? () => go(BACK[step]!) : null;
  const err = error && <p className="u-err" role="alert">{error}</p>;
  const frame = (foot: ReactNode, body: ReactNode) => (
    <OpenPage foot={<>{err}{foot}</>}>
      <header className="ob-top">
        {back ? <Round n="back" label={t('common.back')} onClick={back} /> : null}
        <div className="ob-bar" role="progressbar" aria-label={t('ob.step_of', { n: NUM[step as 'type'], total: 5 })} aria-valuemin={1} aria-valuemax={5} aria-valuenow={NUM[step as 'type']}>
          {[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= NUM[step as 'type'] ? 'on' : ''} />)}
        </div>
        <span aria-hidden>{t('ob.n_of', { n: NUM[step as 'type'], total: 5 })}</span>
      </header>
      {body}
    </OpenPage>
  );

  if (step === 'type') {
    const chosen = picked ?? state?.business?.type ?? null;
    return frame(
      <Btn data-testid="type-continue" disabled={busy || !chosen} onClick={() => chosen && run(async () => {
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
        go('find');
      })}>{busy ? t('common.wait') : t('common.continue')}</Btn>,
      <>
        <Title sub={t('ob.type.sub')}>{t('ob.type.title')}</Title>
        <div className="op-tiles">
          {BUSINESS_TYPES.map((ty) => (
            <button key={ty} type="button" className="op-tile" aria-pressed={chosen === ty} disabled={busy} data-type={ty} onClick={() => setPicked(ty)}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={TYPE_ICON[ty] ?? TYPE_ICON.other} /></svg>
              <span>{t(`type_short.${ty}`)}</span>
            </button>
          ))}
        </div>
      </>,
    );
  }

  if (step === 'find') return <FindShop frame={frame} busy={busy} run={run} onUse={takeFound} onType={() => run(() => takeFound(null))} />;

  if (step === 'live') return state ? <LiveScreen state={state} busy={busy} err={err} relaunch={() => run(async () => { await api('/onboarding/launch', { body: {} }); await refresh(); await load(); })} /> : null;
  if (!draft) return frame(null, <div className="u-sk" style={{ height: 320 }} />);

  if (step === 'name') {
    return frame(
      <Btn type="submit" form="ob-name" disabled={busy || draft.name.trim().length < 2}>{busy ? t('common.wait') : t('common.continue')}</Btn>,
      <>
        <Title>{t('ob.name.title')}</Title>
        <form id="ob-name" className="u-stack ob-form" onSubmit={(e) => { e.preventDefault(); void run(async () => { await saveEssentials(false); go('services'); }); }}>
          <Field label={t('ob.name.label')}><input className="u-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} required minLength={2} maxLength={80} autoFocus /></Field>
          <Field label={t('ob.name.phone')}><input className="u-input" type="tel" inputMode="tel" value={draft.phone} onChange={(e) => setDraft({ ...draft, phone: e.target.value })} placeholder={t('common.optional')} /></Field>
          <Field label={t('ob.name.address')}><input className="u-input" value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} placeholder={t('common.optional')} /></Field>
        </form>
      </>,
    );
  }

  if (step === 'services') {
    return (
      <ServicesStep frame={frame} draft={draft} setDraft={setDraft} busy={busy} onNext={() => run(async () => { await saveEssentials(false); go('hours'); })}
        // The photo adds services on the server: keep what is on screen first, then show the new list.
        beforeSnap={(open) => run(async () => { await saveEssentials(false); open(); })}
        afterSnap={async () => { const s = await load(); setDraft((d) => d && { ...d, services: s.services }); }} />
    );
  }

  if (step === 'hours') {
    return frame(
      <Btn disabled={busy} onClick={() => run(async () => { await saveEssentials(false); go('team'); })}>{busy ? t('common.wait') : t('common.continue')}</Btn>,
      <>
        <Title sub={t('ob.hours.sub')}>{t('ob.hours.title')}</Title>
        <HoursList hours={draft.hours} onChange={(hours) => setDraft({ ...draft, hours })} />
      </>,
    );
  }

  return (
    <TeamStep frame={frame} draft={draft} setDraft={setDraft} busy={busy} start={state?.business?.calendarMode === 'google' ? 'google' : 'builtin'} onLive={(mode) => run(async () => {
      await saveEssentials(true);
      await api('/onboarding/calendar', { method: 'PUT', body: { mode } });
      await api('/onboarding/launch', { body: {} });
      try { localStorage.removeItem(SUB_KEY); } catch { /* private mode */ }
      await refresh();
      await load();
      go('live');
    })} />
  );
}

type Frame = (foot: ReactNode, body: ReactNode) => ReactNode;
type Run = (fn: () => Promise<void>) => Promise<void>;
interface Match { key: string; name: string | null; sub: string | null; placeId?: string; fields?: any }

/** "@mysalon", "mysalon.in", an Instagram page: read the page itself. A Maps link or a name: look on Google. */
const isPage = (q: string) => !/google\.|goo\.gl/i.test(q) && (/^@\w/.test(q) || /^https?:\/\//i.test(q) || /^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(q));

/** Step 2: find the shop on Google (or read its page), check it is the right one, and use its details. */
function FindShop({ frame, busy, run, onUse, onType }: { frame: Frame; busy: boolean; run: Run; onUse: (fields: any) => Promise<void>; onType: () => void }) {
  const { t } = useI18n();
  const [google, setGoogle] = useState<boolean | null>(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Match[] | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    api<{ available: boolean }>('/onboarding/google').then((r) => setGoogle(r.available)).catch(() => setGoogle(false));
  }, []);
  const ready = q.trim().length >= 2;
  const search = () => run(async () => {
    setNote(null);
    if (google && !isPage(q.trim())) {
      const r = await api<{ places: { placeId: string; name: string; address: string | null; rating: number | null }[] }>('/onboarding/google/search', { body: { query: q.trim() } });
      setFound(r.places.map((p) => ({ key: p.placeId, name: p.name, sub: p.address, placeId: p.placeId })));
      setPick(r.places[0]?.placeId ?? null);
      if (!r.places.length) setNote(t('ob.google.none'));
      return;
    }
    const r = await api<any>('/onboarding/import/preview', { body: { input: q.trim() } });
    const f = r.fields ?? {};
    const any = r.ok && ['name', 'phone', 'address', 'description'].some((k) => f[k]);
    setFound(any ? [{ key: 'page', name: f.name ?? null, sub: f.address ?? f.phone ?? f.website ?? null, fields: f }] : []);
    setPick(any ? 'page' : null);
    if (!any) setNote(t(r.messageKey ?? 'ob.google.none'));
  });
  const chosen = found?.find((m) => m.key === pick);
  const use = () => chosen && run(async () => {
    if (chosen.fields) return onUse(chosen.fields);
    const p = await api<any>('/onboarding/google/place', { body: { placeId: chosen.placeId } });
    await onUse({ name: p.name, phone: p.phone, address: p.address, website: p.website ?? undefined, photos: p.photos, reviewUrl: p.reviewUrl, hours: p.hours ?? undefined, googlePlaceId: p.placeId });
  });
  return frame(
    <>
      {chosen
        ? <Btn disabled={busy} onClick={use} data-testid="find-use">{busy ? t('ob.google.filling') : t('ob.find.mine')}</Btn>
        : <Btn disabled={busy || !ready || google === null} onClick={search} data-testid="find-go">{busy ? t('common.wait') : t('ob.google.find')}</Btn>}
      <Btn kind="text" disabled={busy} onClick={onType}>{t('ob.google.type_instead')}</Btn>
    </>,
    <>
      <Title sub={t(google === false ? 'ob.import.sub' : 'ob.google.sub')}>{t('ob.google.title')}</Title>
      <form onSubmit={(e) => { e.preventDefault(); if (ready && google !== null) void search(); }}>
        <Find value={q} onChange={(v) => { setQ(v); setFound(null); setPick(null); setNote(null); }} label={t(google === false ? 'ob.import.placeholder' : 'ob.google.placeholder')} />
      </form>
      {busy && !found && <div className="u-sk" style={{ height: 130 }} />}
      {!!found?.length && (
        <List data-testid="find-list">
          {found.map((m) => <Row key={m.key} lead={<Tile n="pin" />} t={m.name ?? q} sub={m.sub ?? undefined} pressed={pick === m.key} go={false} onClick={() => setPick(m.key)} end={pick === m.key ? <span className="ob-picked"><Ic n="check" size={22} w={2.4} /></span> : undefined} />)}
        </List>
      )}
      {note && <p className="u-small" role="status">{note}</p>}
    </>,
  );
}

/** Step 3: the usual services for this kind of shop, with prices to correct. */
function ServicesStep({ frame, draft, setDraft, busy, onNext, beforeSnap, afterSnap }: { frame: Frame; draft: Draft; setDraft: (d: Draft) => void; busy: boolean; onNext: () => void; beforeSnap: (open: () => void) => void; afterSnap: () => Promise<void> }) {
  const { t, money } = useI18n();
  const [edit, setEdit] = useState<number | 'new' | null>(null);
  const [snapping, setSnapping] = useState(false);
  const put = (services: Svc[]) => { setEdit(null); setDraft({ ...draft, services }); };
  return (
    <>
      {frame(
        <Btn disabled={busy || !draft.services.length} onClick={onNext}>{busy ? t('common.wait') : t('ob.google.looks_right')}</Btn>,
        <>
          <Title sub={t('ob.svc.sub')}>{t('ob.svc.title')}</Title>
          <List data-testid="ob-services">
            {draft.services.map((s, i) => <Row key={s.id ?? `new-${i}`} t={s.name} sub={t('public.minutes', { count: s.durationMin })} end={<Val>{s.price == null ? t('snap.on_request') : money(s.price)}</Val>} onClick={() => setEdit(i)} />)}
          </List>
          <Btn kind="white" ic="plus" onClick={() => setEdit('new')}>{t('ob.svc.add')}</Btn>
          <List><Row lead={<Tile n="cam" />} t={t('biz.photo')} sub={t('biz.photo_sub')} disabled={busy} onClick={() => beforeSnap(() => setSnapping(true))} data-testid="ob-snap" /></List>
        </>,
      )}
      {snapping && <Sheet title={t('biz.photo')} onClose={() => setSnapping(false)}><SnapPriceList onDone={async () => { await afterSnap(); setSnapping(false); }} onCancel={() => setSnapping(false)} /></Sheet>}
      {edit !== null && (
        <SvcSheet svc={edit === 'new' ? null : draft.services[edit]!} onClose={() => setEdit(null)}
          onSave={(s) => put(edit === 'new' ? [...draft.services, s] : draft.services.map((x, j) => (j === edit ? { ...x, ...s } : x)))}
          onRemove={edit !== 'new' && draft.services.length > 1 ? () => put(draft.services.filter((_, j) => j !== edit)) : undefined} />
      )}
    </>
  );
}

function SvcSheet({ svc, onClose, onSave, onRemove }: { svc: Svc | null; onClose: () => void; onSave: (s: Svc) => void; onRemove?: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(svc?.name ?? '');
  const [price, setPrice] = useState(svc?.price != null ? String(svc.price) : '');
  const [mins, setMins] = useState(String(svc?.durationMin ?? 30));
  return (
    <Sheet title={svc ? svc.name : t('ob.svc.add')} onClose={onClose} testId="service-form">
      <form className="u-stack" onSubmit={(e) => { e.preventDefault(); onSave({ name: name.trim(), price: price.trim() === '' ? null : Math.max(0, Number(price)), durationMin: Math.max(0, Number(mins) || 0) }); }}>
        <Field label={t('snap.name')}><input className="u-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required autoFocus={!svc} /></Field>
        <div className="u-two">
          <Field label={t('ob.svc.price')}><input className="u-input" type="number" inputMode="decimal" min={0} max={10000000} step="any" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={t('snap.on_request')} /></Field>
          <Field label={t('snap.minutes')}><input className="u-input" type="number" inputMode="numeric" min={0} max={1440} value={mins} onChange={(e) => setMins(e.target.value)} required /></Field>
        </div>
        <Btn type="submit" disabled={!name.trim()}>{t('common.save')}</Btn>
        {onRemove && <Btn kind="bad" onClick={onRemove}>{t('common.remove')}</Btn>}
      </form>
    </Sheet>
  );
}

/** Step 5: who customers can book with, and where bookings are kept. Then the shop goes live. */
function TeamStep({ frame, draft, setDraft, busy, start, onLive }: { frame: Frame; draft: Draft; setDraft: (d: Draft) => void; busy: boolean; start: 'builtin' | 'google'; onLive: (mode: 'builtin' | 'google') => void }) {
  const { t } = useI18n();
  const { me } = useSession();
  const [mode, setMode] = useState(start);
  const [edit, setEdit] = useState<number | 'new' | null>(null);
  const [name, setName] = useState('');
  const open = (i: number | 'new') => { setName(i === 'new' ? '' : draft.staff[i]!.name); setEdit(i); };
  const save = (staff: Draft['staff']) => { setEdit(null); setDraft({ ...draft, staff }); };
  return (
    <>
      {frame(
        <Btn disabled={busy} onClick={() => onLive(mode)} data-testid="go-live">{busy ? t('common.wait') : t('ob.live.go_live')}</Btn>,
        <>
          <Title>{t('ob.staff.title')}</Title>
          <div className="u-stack">
            <List>
              {draft.staff.length ? draft.staff.map((s, i) => <Row key={s.id ?? `new-${i}`} lead={<Person name={s.name} />} t={s.name} onClick={() => open(i)} />)
                : <Row lead={<Person name={me?.user.name || draft.name} />} t={t('ob.staff.just_me')} sub={t('ob.staff.sub')} />}
            </List>
            <Btn kind="white" ic="plus" onClick={() => open('new')}>{t('ob.staff.add')}</Btn>
          </div>
          <Sec title={t('ob.cal.title')}>
            <List>
              {(['builtin', 'google'] as const).map((m) => <Row key={m} t={t(`ob.cal.${m}`)} sub={t(`ob.cal.${m}_sub`)} pressed={mode === m} go={false} onClick={() => setMode(m)} data-mode={m} end={<Tick radio on={mode === m} />} />)}
            </List>
          </Sec>
        </>,
      )}
      {edit !== null && (
        <Sheet title={edit === 'new' ? t('ob.staff.add') : draft.staff[edit]!.name} onClose={() => setEdit(null)} testId="staff-form">
          <form className="u-stack" onSubmit={(e) => { e.preventDefault(); const n = name.trim(); if (n) save(edit === 'new' ? [...draft.staff, { name: n }] : draft.staff.map((x, j) => (j === edit ? { ...x, name: n } : x))); }}>
            <Field label={t('ob.staff.name')} hint={edit === 'new' && !draft.staff.length ? t('ob.staff.you_too') : undefined}><input className="u-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus required /></Field>
            <Btn type="submit" disabled={!name.trim()}>{edit === 'new' ? t('common.add') : t('common.save')}</Btn>
            {edit !== 'new' && <Btn kind="bad" onClick={() => save(draft.staff.filter((_, j) => j !== edit))}>{t('common.remove')}</Btn>}
          </form>
        </Sheet>
      )}
    </>
  );
}

/** Live: the page customers see, and the three things worth doing next. */
function LiveScreen({ state, busy, err, relaunch }: { state: any; busy: boolean; err: ReactNode; relaunch: () => void }) {
  const { t } = useI18n();
  const [sheet, setSheet] = useState<'share' | 'code' | 'site' | null>(null);
  const [copied, setCopied] = useState(false);
  if (!state.links) return <OpenPage foot={<>{err}<Btn disabled={busy} onClick={relaunch}>{t('ob.live.go_live')}</Btn></>}><div className="op-hero"><Title center>{t('ob.live.almost')}</Title></div></OpenPage>;
  const links = state.links;
  const name = state.business.name;
  const text = t('ob.live.share_text', { business: name, url: links.publicUrl });
  const copy = async (what: string) => {
    try { await navigator.clipboard.writeText(what); } catch { return; /* not allowed: the text is on screen */ }
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    const el = (tag: string, words: string, style = '') => { const e = w.document.createElement(tag); e.textContent = words; e.setAttribute('style', style); return e; };
    w.document.title = name;
    const box = w.document.createElement('div');
    box.setAttribute('style', 'text-align:center;font-family:sans-serif;padding:40px');
    const qr = w.document.createElement('div');
    qr.setAttribute('style', 'width:320px;margin:0 auto');
    qr.innerHTML = links.qrSvg;
    box.append(el('h1', name), qr, el('p', t('ob.live.qr_print'), 'font-size:20px'));
    w.document.body.append(box);
    w.print();
  };
  return (
    <OpenPage foot={<Btn href="/bridge">{t('ob.live.meet')}</Btn>}>
      <div className="op-hero"><Done /><Title center sub={t('ob.live.sub')}>{t('ob.live.title', { business: name })}</Title></div>
      <List><Row lead={<Tile n="shop" />} t={t('ob.live.link')} sub={links.publicUrl.replace(/^https?:\/\//, '')} href={links.publicUrl} data-testid="public-link" /></List>
      <Sec title={t('ob.live.next')}>
        <List>
          <Row lead={<Tile n="chat" />} t={t('ob.live.wa')} sub={t('ob.live.wa_sub')} href="/bridge?view=powers" />
          <Row lead={<Tile n="share" />} t={t('ob.live.share')} sub={t('ob.live.share_sub')} onClick={() => setSheet('share')} />
          <Row lead={<Tile n="gift" />} t={t('ob.live.qr')} sub={t('ob.live.qr_sub')} onClick={() => setSheet('code')} data-testid="live-qr" />
          <Row lead={<Tile n="globe" />} t={t('ob.live.widget')} sub={t('ob.live.widget_sub')} onClick={() => setSheet('site')} />
        </List>
      </Sec>
      {sheet === 'share' && (
        <Sheet title={t('ob.live.share')} onClose={() => setSheet(null)}>
          <p className="ob-link">{links.publicUrl}</p>
          <Btn href={`https://wa.me/?text=${encodeURIComponent(text)}`}>{t('ob.live.share_whatsapp')}</Btn>
          <Btn kind="white" onClick={() => copy(links.publicUrl)}>{copied ? t('ob.live.copied') : t('common.copy')}</Btn>
        </Sheet>
      )}
      {sheet === 'code' && (
        <Sheet title={t('ob.live.qr')} onClose={() => setSheet(null)} testId="qr-sheet">
          <div className="qr ob-qr" role="img" aria-label={t('ob.live.qr')} dangerouslySetInnerHTML={{ __html: links.qrSvg }} />
          <Btn onClick={print}>{t('ob.live.print')}</Btn>
        </Sheet>
      )}
      {sheet === 'site' && (
        <Sheet title={t('ob.live.widget')} onClose={() => setSheet(null)}>
          <p className="ob-link code">{links.widgetCode}</p>
          <Btn onClick={() => copy(links.widgetCode)}>{copied ? t('ob.live.copied') : t('common.copy')}</Btn>
        </Sheet>
      )}
    </OpenPage>
  );
}
