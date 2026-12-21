'use client';

import './bridge.css';
import './bridge-glow.css';
import './liquid-panes.css';
import '@/components/experience/experience.css';
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { flushSync } from 'react-dom';
import { inkOn } from '@orbit/shared';
import { api, ApiError, session } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useLive, ownerLiveQuery } from '@/lib/live';
import { useCountUp, useCycle, useIntroOnce, usePageVisible } from '@/lib/motion';
import { AppNav, MeButton, PHONE_TABS, type TabKey } from '@/components/AppNav';
import { ProHero, WinsToday, MilestoneRings } from '@/components/experience/ProToday';
import { CommandBar, closeAsk, openAsk, prefillCommand, toggleAsk, useAskOpen, type OrbitScreen } from '@/components/CommandBar';
import { AGENT_COLOR, HeroOrbit, LiquidStats, LiquidTicker, PageHead, TodayHead, UpNext } from '@/components/bridge/Liquid';
import { AvatarFan, Odometer } from '@/components/motion/Kit';
import { InboxView } from '@/components/InboxView';
import { UndoBar } from '@/components/trust/UndoBar';
import { WhySheetHost } from '@/components/trust/WhySheet';
import { KhataMini } from '@/components/khata/KhataMini';
import { MoneyView } from '@/components/MoneyView';
import { PlanView } from '@/components/PlanCrew';
import { AGENT_INITIAL, StatTiles } from '@/components/bridge/Hero';
import { NeedsYou } from '@/components/bridge/NeedsYou';
import { CrewFeed, Earnings } from '@/components/bridge/Feed';
import { CrewView, PeopleView, PowersView, DetailsView, ComingView } from '@/components/Views';
import { SpaceBackdrop } from '@/components/SpaceBackdrop';
import { MaintenanceBanner } from '@/components/MaintenanceBanner';
import { PlanBadge } from '@/components/experience/PlanBadge';
import { DowngradeSummary, UpgradeCelebration, WhatsNewCard } from '@/components/experience/UpgradeFlow';
import { BusinessReportModal, MilestoneModal, MorningStoryCard, MorningStoryModal, SuccessManagerCard, WinsCard } from '@/components/experience/DailyDelight';

import { VIEWS, type BridgeData, type View } from '@/lib/bridge-types';
import { AlertsPrompt, AlertsView } from '@/components/growth/Alerts';
import { TeamView } from '@/components/growth/Team';
import { MyDay } from '@/components/growth/MyDay';
import { GrowView } from '@/components/growth/Grow';
import { BRIDGE_TOUR, GUIDES, LearnView, Tour, WelcomeOverlay, useGuides, type TourStep } from '@/components/growth/Welcome';
import { THEME_PREVIEW, useSky } from '@/lib/sky';

/** The Bridge, optionally opened on one view (the Inbox route opens it on Inbox). */
export function BridgeScreen({ view }: { view?: View }) {
  const sky = useSky();
  return (
    <Suspense fallback={<main className={`br space-theme ${sky}`}><SpaceBackdrop variant="app" /><Skeleton /></main>}>
      <BridgeForRole view={view} />
    </Suspense>
  );
}

/** Team members (staff) get "My day"; owners and managers get The Bridge. */
function BridgeForRole({ view }: { view?: View }) {
  const { business } = useSession();
  return business?.role === 'staff' ? <StaffBridge /> : <Bridge initialView={view} />;
}

function StaffBridge() {
  const { t } = useI18n();
  const { me, loading, business, signOut } = useSession();
  const router = useRouter();
  const sky = useSky();
  useEffect(() => {
    if (!loading && !me) router.replace('/login');
  }, [loading, me, router]);
  return (
    <main className={`br space-theme staff-home ${sky}`} data-testid="staff-home" style={{ maxWidth: 560, margin: '0 auto' }}>
      <SpaceBackdrop variant="app" />
      <header className="row between" style={{ padding: '4px 0 8px' }}>
        <span className="small muted">{business?.name}</span>
        <button className="link-btn small" onClick={signOut}>{t('bridge.sign_out')}</button>
      </header>
      <MyDay />
    </main>
  );
}

function Bridge({ initialView }: { initialView?: View }) {
  const { t, ts, lang } = useI18n();
  const { me, loading, business } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const [data, setData] = useState<BridgeData | null>(null);
  // Shown inside the admin console's device preview: the console has its own Exit, so no banner.
  const [framed, setFramed] = useState(false);
  useEffect(() => setFramed(window.top !== window.self), []);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>(initialView ?? ((VIEWS as readonly string[]).includes(params.get('view') ?? '') ? (params.get('view') as View) : 'today'));
  const [agent, setAgent] = useState<string | null>(params.get('agent'));
  const visible = usePageVisible();
  const phone = usePhone();
  const asking = useAskOpen();
  const intro = useIntroOnce('orbit.bridge.intro', !!data);
  // Links within the app (e.g. "Change this rule" from a Why? sheet) change the URL without remounting.
  useEffect(() => {
    const v = params.get('view');
    if (v && (VIEWS as readonly string[]).includes(v)) setView(v as View);
    if (params.get('agent')) setAgent(params.get('agent'));
    if (params.get('ask')) openAsk();
  }, [params]);
  const refetch = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const load = useCallback(async () => {
    try {
      setData(await api<BridgeData>('/bridge'));
      setError(null);
    } catch (e) {
      setError((e as ApiError).code === 'offline' ? t('bridge.offline') : t('bridge.error'));
    }
  }, [t]);

  useEffect(() => {
    if (loading) return;
    if (!me) return router.replace('/login');
    if (!business && !me.impersonation) return router.replace('/onboarding');
    if (business?.status === 'onboarding') return router.replace('/onboarding');
    load();
  }, [loading, me, business, router, load]);

  // Live updates: any event refreshes The Bridge (debounced); a slow poll covers missed sockets.
  const liveQuery = useMemo(() => (me && (business || me.impersonation) ? ownerLiveQuery() : null), [me, business]);
  useLive(liveQuery, () => {
    clearTimeout(refetch.current);
    refetch.current = setTimeout(load, 250);
  });
  useEffect(() => {
    if (!visible) return;
    const id = setInterval(load, 60_000);
    return () => clearInterval(id);
  }, [visible, load]);

  const selectView = useCallback((v: View) => {
    setView(v);
    window.history.replaceState(null, '', v === 'today' ? '/bridge' : v === 'inbox' ? '/inbox' : `/bridge?view=${v}`);
  }, []);

  // Orbit (Command Bar) opening a screen in front of the owner.
  const openScreen = useCallback((screen: OrbitScreen, id?: string) => {
    if (screen === 'conversation' && id) router.push(`/inbox/${id}`);
    else if ((VIEWS as readonly string[]).includes(screen)) selectView(screen as View);
  }, [router, selectView]);

  const openEntity = (it: { entityType: string | null; entityId: string | null }) => {
    if (it.entityType === 'conversation' && it.entityId) router.push(`/inbox/${it.entityId}`);
    else if (it.entityType === 'booking') selectView('details');
    else if (it.entityType === 'lead' || it.entityType === 'customer') selectView('people');
    else if (it.entityType === 'task') selectView('crew');
    else if (it.entityType === 'power') selectView('powers');
    else if (it.entityType === 'invoice') selectView('money');
  };

  const [storyOpen, setStoryOpen] = useState(false);
  // Welcome video, guided tour and guides (owners and managers, never while viewing as admin).
  const guides = useGuides(!!data && !me?.impersonation);
  const [welcome, setWelcome] = useState<'auto' | 'replay' | null>(null);
  const [tour, setTour] = useState<{ steps: TourStep[]; guide?: string; finish?: boolean } | null>(null);
  const welcomeShown = useRef(false);
  useEffect(() => {
    const st = guides.data?.state;
    if (st && !st.welcomeDismissed && !st.tourDone && !welcomeShown.current) {
      welcomeShown.current = true;
      setWelcome('auto');
    }
  }, [guides.data]);
  const startTour = () => {
    setWelcome(null);
    guides.mark({ welcomeDismissed: true });
    selectView('today');
    setTimeout(() => setTour({ steps: BRIDGE_TOUR.map((s) => ({ selector: s.selector, title: t(`tour.${s.key}.title`), body: t(`tour.${s.key}.body`) })), finish: true }), 450);
  };
  const startGuide = (key: string) => {
    const g = GUIDES.find((x) => x.key === key);
    if (!g) return;
    selectView(g.view);
    setTimeout(() => setTour({ steps: [{ selector: g.selector, title: t(`learn.g.${key}`), body: t(`learn.g.${key}.tip`) }], guide: key }), 500);
  };
  const [reportOpen, setReportOpen] = useState(false);
  const [morningGreet, setMorningGreet] = useState(false);
  const exp = data?.experience;
  const whiteLabel = !!exp?.plan.whiteLabel;
  // A theme tapped in Appearance shows at once (see previewTheme), while it saves.
  const [themePreview, setThemePreview] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => flushSync(() => setThemePreview((e as CustomEvent<string | null>).detail));
    window.addEventListener(THEME_PREVIEW, on);
    return () => window.removeEventListener(THEME_PREVIEW, on);
  }, []);
  const effectiveTheme = themePreview ?? exp?.appearance.effectiveTheme;
  const sky = useSky(effectiveTheme);
  const brandColor = exp?.appearance.effectiveBrandColor ?? null;

  // Business+: animated morning greeting on first open each local day.
  useEffect(() => {
    if (!data || !exp?.plan.experience.perks.includes('morningGreeting')) return;
    const key = `orbit.greet.${data.business.id}.${data.now.slice(0, 10)}`;
    if (typeof window !== 'undefined' && !localStorage.getItem(key)) {
      localStorage.setItem(key, '1');
      setMorningGreet(true);
      const id = setTimeout(() => setMorningGreet(false), 1800);
      return () => clearTimeout(id);
    }
  }, [data, exp]);

  const names = Object.fromEntries((data?.crew ?? []).map((c) => [c.agent, c.name]));
  const tz = data?.business.timezone;
  const loc = lang === 'en' ? 'en-IN' : `${lang}-IN`;
  const dayName = data ? new Intl.DateTimeFormat(loc, { weekday: 'long', timeZone: tz }).format(new Date(data.now)) : '';
  const dateLine = data ? `${new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'short', timeZone: tz }).format(new Date(data.now)).replace(',', '')} · ${data.business.name}` : '';
  const greetingKey = data ? `greet.${data.dayPart}` : 'greet.morning';
  const owner = data?.owner.firstName ?? null;

  // ---- The four tabs side by side: swipe the page (or slide the tab bar) and the pages move with the finger. ----
  const tabIndex = (PHONE_TABS as readonly string[]).indexOf(view);
  const [pos, setPos] = useState<number | null>(null); // live position while dragging (0..3)
  const [settling, setSettling] = useState(false);
  const scrollAt = useRef(0);
  const g = useRef<{ x0: number; y0: number; w: number; x: number; t: number; v: number; axis: 'x' | 'y' | null; start: number } | null>(null);
  const beginLive = () => { scrollAt.current = window.scrollY; };
  const onBarLive = (p: number | null) => {
    if (p != null && pos == null) beginLive();
    if (p == null) settle();
    setPos(p);
  };
  const settle = () => {
    setSettling(true);
    setTimeout(() => setSettling(false), 620);
  };
  useLayoutEffect(() => {
    // A new tab starts at its top.
    if (tabIndex >= 0 && phone) window.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);
  const onPaneDown = (e: React.PointerEvent) => {
    if (!phone || tabIndex < 0 || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as HTMLElement).closest('input, textarea, select, .lq-conv, .lq-tiles, .decision, .dock, .more-sheet, [data-noswipe]')) return;
    g.current = { x0: e.clientX, y0: e.clientY, w: window.innerWidth, x: e.clientX, t: performance.now(), v: 0, axis: null, start: tabIndex };
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const s = g.current;
      if (!s) return;
      const now = performance.now();
      s.v = (e.clientX - s.x) / Math.max(1, now - s.t);
      s.x = e.clientX;
      s.t = now;
      const dx = e.clientX - s.x0, dy = e.clientY - s.y0;
      if (!s.axis) {
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
        s.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
        if (s.axis === 'x') beginLive();
      }
      if (s.axis !== 'x') return;
      if (e.cancelable) e.preventDefault();
      let p = s.start - dx / s.w;
      if (p < 0) p /= 3;
      if (p > 3) p = 3 + (p - 3) / 3;
      setPos(p);
    };
    const up = () => {
      const s = g.current;
      g.current = null;
      if (!s || s.axis !== 'x') return;
      setPos((p) => {
        if (p == null) return null;
        let to = Math.round(p);
        if (s.v < -0.3) to = s.start + 1;
        else if (s.v > 0.3) to = s.start - 1;
        to = Math.max(0, Math.min(3, to));
        if (to !== s.start) selectView(PHONE_TABS[to]);
        return null;
      });
      settle();
    };
    window.addEventListener('pointermove', move, { capture: true, passive: false });
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }, [selectView]);
  const live = pos != null;
  const p = live ? pos! : Math.max(0, tabIndex);
  const near = Math.round(Math.max(0, Math.min(3, p)));

  const mainStyle = brandColor
    ? ({ ['--brand-accent' as any]: brandColor, ['--brand-ink' as any]: inkOn(brandColor) } as React.CSSProperties)
    : undefined;
  const showUpgradeCelebration = !!exp?.planChange && !exp.planChange.seenAt && exp.planChange.direction === 'up';
  const showMilestone = !showUpgradeCelebration && !!exp?.milestones.unseen;

  const paneFor = (k: TabKey) => {
    if (!data) return <Skeleton />;
    if (k === 'today')
      return (
        <Today
          data={data}
          intro={intro || morningGreet}
          running={visible}
          names={names}
          dayName={dayName}
          dateLine={dateLine}
          greeting={t(greetingKey, { name: '' }).replace(/[,\s]+$/, '')}
          owner={owner}
          reload={load}
          openEntity={openEntity}
          onAgent={(a) => { setAgent(a); selectView('crew'); }}
          onOpen={(href) => router.push(href)}
          openScreen={openScreen}
          onSelectView={selectView}
          onOpenStory={() => setStoryOpen(true)}
          onOpenReport={() => setReportOpen(true)}
          phone={phone}
        />
      );
    if (k === 'inbox') return <><PageHead title={t('nav.inbox')} owner={owner} /><InboxView /></>;
    if (k === 'money') return <><PageHead title={t('nav.money')} owner={owner} /><MoneyView /></>;
    return (
      <CrewView data={data} selected={agent} onSelect={setAgent} highlight={params.get('highlight') ?? (params.get('section') === 'safety' ? 'safety' : null)} onUpgrade={() => selectView('plan')} owner={owner} />
    );
  };

  return (
    <main
      className={`br has-nav space-theme ${sky} ${view === 'today' && data ? 'fit' : ''} ${intro ? 'intro' : ''} ${morningGreet ? 'morning-greet' : ''} ${visible ? '' : 'paused'} ${asking ? 'asking' : ''}`}
      data-theme={effectiveTheme ?? 'liquid'}
      data-plan={exp?.plan.code ?? 'free'}
      data-brand={brandColor ? 'true' : undefined}
      data-whitelabel={whiteLabel ? 'true' : 'false'}
      style={mainStyle}
      onPointerDown={onPaneDown}
    >
      <SpaceBackdrop variant="app" />
      <AppNav
        active={view}
        onSelect={(v) => selectView(v as View)}
        business={data?.business.name ?? business?.name ?? ''}
        badges={{ inbox: data?.pulse.numbers.peopleWaiting ?? 0, chat: data?.pulse.numbers.needYou ?? 0 }}
        whiteLabel={whiteLabel}
        live={live ? pos : null}
        onLive={onBarLive}
        onAsk={toggleAsk}
        asking={asking}
      />
      <MaintenanceBanner />
      {me?.impersonation && !framed && (
        <p className="note small row between">
          <span>{t('bridge.impersonating')}</span>
          <button className="link-btn" onClick={() => {
            const admin = sessionStorage.getItem('orbit.admin.token');
            session.setToken(admin || null);
            session.setBusinessId(null);
            // Inside the console's device preview, leave the whole preview, not just this frame.
            const framed = window.top && window.top !== window;
            (framed ? window.top! : window).location.href = admin ? (framed ? '/admin?tab=preview' : '/admin') : '/login';
          }}>{t('bridge.stop_viewing')}</button>
        </p>
      )}
      {params.get('result') && view === 'powers' && <p className="note small">{t(`powers.result.${params.get('result')}`, { power: params.get('power') ? `@power.${params.get('power')}` : '' })}</p>}

      {error && !data && (
        <div className="card stack" role="alert">
          <p>{error}</p>
          <button className="btn primary" onClick={load}>{t('common.retry')}</button>
        </div>
      )}
      {!data && !error && <Skeleton />}

      {data && tabIndex >= 0 && (phone ? (
        <div className="pager">
          <div
            className="pager-track"
            style={{ transform: `translateX(${-p * 25}%)`, transition: live ? 'none' : 'transform .62s cubic-bezier(.2,1.18,.32,1)' }}
          >
            {PHONE_TABS.map((k, i) => {
              const cur = i === tabIndex;
              const show = cur || ((live || settling) && Math.abs(i - p) < 1.6);
              return (
                <section
                  key={k}
                  className={`pane ${near === i ? 'on' : ''} ${cur ? 'cur' : ''}`}
                  aria-label={t(`nav.${k}`)}
                  aria-hidden={!cur}
                  inert={!cur ? true : undefined}
                  style={!cur && (live || settling) ? { transform: `translateY(${scrollAt.current}px)` } : undefined}
                >
                  {show && paneFor(k)}
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="pane-desktop on">{paneFor(PHONE_TABS[tabIndex])}</div>
      ))}
      {/* These load business data, so they wait until The Bridge (and the chosen business) is ready. */}
      {data && tabIndex < 0 && <SubHead title={t(`nav.${view}`)} owner={owner} onBack={() => selectView('today')} />}
      {data && view === 'people' && <PeopleView />}
      {data && view === 'plan' && <PlanView />}
      {data && view === 'team' && <TeamView myRole={business?.role ?? 'owner'} />}
      {data && view === 'grow' && <GrowView onOpenDetails={() => selectView('details')} />}
      {data && view === 'alerts' && <AlertsView />}
      {data && view === 'learn' && <LearnView state={guides.data?.state ?? null} onVideo={() => setWelcome('replay')} onTour={startTour} onGuide={startGuide} whiteLabel={whiteLabel} />}
      {data && view === 'powers' && <PowersView onUpgrade={() => selectView('plan')} />}
      {data && view === 'details' && <DetailsView experience={exp} onReload={load} onUpgrade={() => selectView('plan')} />}
      {(view === 'tomorrow' || view === 'rewind') && <ComingView view={view} />}
      {/* Ask Orbit: docked at the bottom on a laptop; on a phone it opens above the dock from the mic. */}
      {data && <CommandBar suggestions={data.suggestions} onDone={load} onOpen={openScreen} running={visible} whiteLabel={whiteLabel} />}
      {asking && phone && <div className="ask-scrim" onClick={closeAsk} aria-hidden />}
      {data && <UndoBar held={data.held ?? []} onChanged={load} onEditAgain={(text) => prefillCommand(text)} />}
      <WhySheetHost />
      {showUpgradeCelebration && exp?.planChange && (
        <UpgradeCelebration planChange={exp.planChange} experience={exp} ownerName={data?.owner.firstName ?? null} onDone={load} />
      )}
      {showMilestone && exp?.milestones.unseen && (
        <MilestoneModal milestone={exp.milestones.unseen} businessName={data?.business.name ?? ''} whiteLabel={whiteLabel} onDone={load} />
      )}
      {storyOpen && exp?.morningStory && data && (
        <MorningStoryModal story={exp.morningStory} timezone={data.business.timezone} onClose={() => setStoryOpen(false)} />
      )}
      {reportOpen && <BusinessReportModal onClose={() => setReportOpen(false)} />}
      {welcome && !showUpgradeCelebration && data && (
        <WelcomeOverlay
          name={data.owner.firstName}
          video={guides.data?.video ?? null}
          onTour={startTour}
          onClose={() => { setWelcome(null); guides.mark({ welcomeDismissed: true }); }}
          onVideoSeen={() => guides.mark({ videoSeen: true })}
          whiteLabel={whiteLabel}
        />
      )}
      {tour && (
        <Tour
          steps={tour.steps}
          finish={tour.finish ? { title: t('tour.done.title', { name: data?.owner.firstName ?? '' }), body: t('tour.done.body'), cta: t('tour.done.cta') } : undefined}
          onDone={(completed) => {
            if (tour.guide) guides.mark({ guide: tour.guide });
            else guides.mark({ tourDone: true, welcomeDismissed: true });
            void completed;
            setTour(null);
          }}
        />
      )}
          </main>
  );
}

/** Phone or laptop layout (the laptop keeps its sidebar and three columns). */
function usePhone() {
  const [phone, setPhone] = useState(true);
  useEffect(() => {
    const m = window.matchMedia('(max-width: 1023px)');
    const f = () => setPhone(m.matches);
    f();
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return phone;
}

/** Screens reached from the "me" sheet: a back button, the title and the avatar. */
function SubHead({ title, owner, onBack }: { title: string; owner: string | null; onBack: () => void }) {
  const { t } = useI18n();
  return (
    <header className="lq-subhead">
      <button type="button" className="lq-back" onClick={onBack} aria-label={t('view.today')}>
        <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden><path d="M8 2 2 8l6 6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      <span className="lq-subhead-title">{title}</span>
      <MeButton name={owner} size={36} />
    </header>
  );
}

function Today({ data, intro, running, names, dayName, dateLine, greeting, owner, reload, openEntity, onAgent, onOpen, openScreen, onSelectView, onOpenStory, onOpenReport, phone }: {
  data: BridgeData; intro: boolean; running: boolean; names: Record<string, string>; dayName: string; dateLine: string; greeting: string; owner: string | null; reload: () => void;
  openEntity: (it: { entityType: string | null; entityId: string | null }) => void; onAgent: (a: string) => void; onOpen: (href: string) => void;
  openScreen: (screen: OrbitScreen, id?: string) => void;
  onSelectView: (v: View) => void;
  onOpenStory: () => void;
  onOpenReport: () => void;
  phone: boolean;
}) {
  const { t, ts } = useI18n();
  const n = data.pulse.numbers;
  const exp = data.experience;
  const perks = exp?.plan.experience.perks ?? [];
  const tickerItems = data.isNew ? [] : data.ticker;
  const ti = useCycle(tickerItems.length, 2600, running);
  const tick = tickerItems[ti];
  const share = async () => {
    const url = `${window.location.origin}/${data.business.slug}`;
    try {
      if (navigator.share) await navigator.share({ title: data.business.name, url });
      else await navigator.clipboard.writeText(url);
    } catch {}
  };
  const briefing = data.dayPart !== 'afternoon' && data.briefing.length > 0 && (
    <section className="lq-group rv" data-testid="briefing">
      <h2>{data.mode === 'morning' ? t('brief.title_morning') : t('brief.title_evening')}</h2>
      <ul className="lq-list lq-brief">{data.briefing.map((s, i) => <li key={i}>{ts(s)}</li>)}</ul>
    </section>
  );
  const handleWhatsNew = (action: 'details' | 'crew' | 'story' | 'report' | 'wins') => {
    if (action === 'details') onSelectView('details');
    else if (action === 'crew') onSelectView('crew');
    else if (action === 'story') onOpenStory();
    else if (action === 'report') onOpenReport();
  };
  return (
    <>
      {exp?.proToday && phone ? (
        <ProHero data={exp.proToday} greeting={owner ? `${greeting}, ${owner}` : greeting} owner={owner} planLabel={exp.plan.whiteLabel ? exp.plan.name : exp.plan.experience.label} />
      ) : (
        <TodayHead dateLine={dateLine} greeting={greeting} owner={owner} badge={<PlanBadge experience={exp?.plan.experience} whiteLabel={!!exp?.plan.whiteLabel} />} />
      )}
      <div className="br-grid pivot">
        {/* Desktop: one row of the day's key numbers across the top. */}
        <div className="kpi-strip br-desktop-only rise" style={{ ['--d' as any]: '0.04s' }} data-testid="kpi-strip">
          <StatTiles className="kpi-tiles" money={n.moneyToday} bookings={n.bookingsToday} needYou={data.needsYou.length} currency={data.business.currency} animate={intro} />
          <KpiExtra earned={data.earnings.total} minutes={data.earnings.minutesSaved} score={data.pulse.score} currency={data.business.currency} byAgent={data.earnings.byAgent} animate={intro} />
        </div>
        <div className="br-col hero-col">
          <AlertsPrompt onOpen={() => onSelectView('alerts')} />
          {exp?.appearance.activeFestival && (
            <div className="festival-pill" data-testid="festival-banner">
              ✨ {t('exp.festival.banner', { festival: t(`exp.festival.${exp.appearance.activeFestival}`) })}
            </div>
          )}
          <HeroOrbit
            crew={data.crew}
            score={data.pulse.score}
            sentence={ts(data.pulse.sentence)}
            onAgent={onAgent}
            animate={intro}
            avatarStyle={exp?.appearance.effectiveAvatar ?? 'initials'}
            trails={perks.includes('heroTrails')}
            branches={perks.includes('constellation') ? (exp?.locations ?? []) : []}
            ticker={
              tick ? (
                <LiquidTicker item={tick} text={ts(tick.sentence)} />
              ) : (
                <div className="lq-ticker"><span className="lq-grow">{t('hero.ready')}</span><button className="lq-btn small" onClick={share}>{t('hero.share')}</button></div>
              )
            }
          />
          {phone && <LiquidStats money={n.moneyToday} bookings={n.bookingsToday} needYou={data.needsYou.length} currency={data.business.currency} animate={intro} />}
        </div>
        <div className="br-col mid-col">
          {exp?.proToday && !phone && (
            <ProHero data={exp.proToday} greeting={owner ? `${greeting}, ${owner}` : greeting} owner={owner} planLabel={exp.plan.whiteLabel ? exp.plan.name : exp.plan.experience.label} compact />
          )}
          {exp?.planChange && !exp.planChange.seenAt && exp.planChange.direction === 'down' && (
            <DowngradeSummary planChange={exp.planChange} onDone={reload} onViewPlans={() => onSelectView('plan')} />
          )}
          {exp?.planChange && exp.planChange.direction === 'up' && exp.planChange.seenAt && (
            <WhatsNewCard planChange={exp.planChange} onAction={handleWhatsNew} onReload={reload} />
          )}
          {data.crew.filter((c) => c.enabled).length > 1 && (
            <section className="lq-group" data-testid="crew-fan">
              <div className="lq-group-head"><h2>{t('motion.crew_on_shift', { n: data.crew.filter((c) => c.enabled).length })}</h2></div>
              <AvatarFan
                label={t('motion.show_crew')}
                people={data.crew.filter((c) => c.enabled).map((c) => ({ key: c.agent, name: c.name, initial: AGENT_INITIAL[c.agent] ?? c.name.charAt(0), color: AGENT_COLOR[c.agent] ?? '#0B0B0F', onClick: () => onAgent(c.agent) }))}
              />
            </section>
          )}
          <NeedsYou cards={data.needsYou} onDecided={reload} onOpen={onOpen} dayName={dayName} variant="list" />
          <UpNext items={data.upNext ?? []} timezone={data.business.timezone} onOpen={() => onSelectView('details')} />
          {!phone && data.earnings.total === 0 && (data.feed?.length ?? 0) < 6 && (
            <section className="lq-group" data-testid="get-going">
              <div className="lq-group-head"><h2>{t('getgoing.title')}</h2></div>
              <div className="lq-list gg-list">
                <button type="button" className="gg-row" onClick={share}><span className="gg-n">1</span><span className="lq-grow"><b>{t('getgoing.share')}</b><span className="lq-muted">{t('getgoing.share_sub')}</span></span></button>
                <button type="button" className="gg-row" onClick={() => onSelectView('powers')}><span className="gg-n">2</span><span className="lq-grow"><b>{t('getgoing.whatsapp')}</b><span className="lq-muted">{t('getgoing.whatsapp_sub')}</span></span></button>
                <button type="button" className="gg-row" onClick={() => onSelectView('team')}><span className="gg-n">3</span><span className="lq-grow"><b>{t('getgoing.team')}</b><span className="lq-muted">{t('getgoing.team_sub')}</span></span></button>
              </div>
            </section>
          )}
          {exp?.morningStory && <MorningStoryCard onOpen={onOpenStory} />}
          {briefing}
          {exp?.proToday ? (
            <>
              <WinsToday data={exp.proToday} timezone={data.business.timezone} />
              <MilestoneRings progress={exp.milestones.progress ?? []} currency={data.business.currency} />
            </>
          ) : exp?.wins && <WinsCard wins={exp.wins} animate={intro} />}
          {exp?.plan.experience.perks.includes('magazineReport') && (
            <section className="card exp-card" data-testid="business-report-card">
              <div className="row between">
                <div>
                  <b>{t('exp.report.cta')}</b>
                  <div className="small muted">{t('exp.report.sub')}</div>
                </div>
                <button type="button" className="btn small" onClick={onOpenReport} data-testid="open-business-report">
                  {t('exp.report.open')}
                </button>
              </div>
            </section>
          )}
          {exp?.successManager && <SuccessManagerCard manager={exp.successManager} />}
          <div className="mid-earn" style={{ flexDirection: 'column' }}>
            <KhataMini refresh={data} onOpen={() => openScreen('money')} />
            <Earnings total={data.earnings.total} minutes={data.earnings.minutesSaved} rows={data.earnings.byAgent} currency={data.business.currency} animate={intro} />
          </div>
        </div>
        <div className="br-col feed-col">
          <CrewFeed groups={data.feed} names={names} animate={intro} onOpen={openEntity} />
        </div>
      </div>
    </>
  );
}

/** The rest of the desktop key-numbers row: Orbit's earnings this month, hours saved, and the Pulse. */
function KpiExtra({ earned, minutes, score, currency, byAgent, animate }: { earned: number; minutes: number; score: number; currency: string; byAgent: { name: string; value: number }[]; animate: boolean }) {
  const { t, money } = useI18n();
  const hours = Math.round((minutes / 60) * 10) / 10;
  const top = byAgent.slice(0, 3).map((r) => `${r.name} ${money(r.value, currency)}`).join(' · ');
  return (
    <>
      <div className="tile kpi-earn" title={top} data-testid="kpi-earned">
        <b><Odometer value={earned} from0={animate} format={(v) => money(Math.round(v), currency)} /></b>
        <span>{t('kpi.earned_month')}</span>
      </div>
      <div className="tile kpi-hours">
        <b>{t('kpi.hours', { count: hours })}</b>
        <span>{t('kpi.hours_saved')}</span>
      </div>
      <div className="tile kpi-pulse">
        <b>{score}<small>/100</small></b>
        <span>{t('kpi.pulse')}</span>
      </div>
    </>
  );
}

/** Soft skeleton shapes in the same layout — no spinners. */
function Skeleton() {
  return (
    <div className="br-grid" aria-busy="true" aria-label="Loading">
      <div className="br-col"><div className="sk" style={{ height: 470, borderRadius: 28 }} /><div className="sk" style={{ height: 70 }} /></div>
      <div className="br-col"><div className="sk" style={{ height: 240 }} /><div className="sk" style={{ height: 200 }} /></div>
      <div className="br-col">{[0, 1, 2, 3].map((i) => <div key={i} className="sk" style={{ height: 64, borderRadius: 18 }} />)}</div>
    </div>
  );
}
