'use client';

import './bridge.css';
import './liquid-panes.css';
import '@/components/experience/experience.css';
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { inkOn } from '@orbit/shared';
import { api, ApiError, session } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { useLive, ownerLiveQuery } from '@/lib/live';
import { useIntroOnce, usePageVisible } from '@/lib/motion';
import { AppNav, openMoreSheet, PHONE_TABS, type TabKey } from '@/components/AppNav';
import { CommandBar, openAsk, prefillCommand, toggleAsk, useAskOpen, type OrbitScreen } from '@/components/CommandBar';
import { InboxView } from '@/components/InboxView';
import { UndoBar } from '@/components/trust/UndoBar';
import { WhySheetHost } from '@/components/trust/WhySheet';
import { MoneyPage, MoneyView } from '@/components/MoneyView';
import { PlanView } from '@/components/PlanCrew';
import { CrewMemberPage, CrewView } from '@/components/crew/Crew';
import { PowersView } from '@/components/connections/Connections';
import { SafetyPage } from '@/components/trust/SafetyPanel';
import { CustomersView } from '@/components/people/Customers';
import { BusinessView } from '@/components/business/Business';
import { SpaceBackdrop } from '@/components/SpaceBackdrop';
import { MaintenanceBanner } from '@/components/MaintenanceBanner';
import { UpgradeCelebration } from '@/components/experience/UpgradeFlow';
import { BusinessReportModal, MilestoneModal, MorningStoryModal } from '@/components/experience/DailyDelight';
import { LookView } from '@/components/experience/AppearancePanel';
import { Today } from '@/components/today/Today';
import { BarHead, TopHead } from '@/components/ui/Head';
import { Btn, Page } from '@/components/ui/Ui';
import { BridgeNav, routeUrl, type Route } from '@/lib/bridge-nav';
import { VIEWS, type BridgeData, type View } from '@/lib/bridge-types';
import { AlertsView } from '@/components/growth/Alerts';
import { TeamView } from '@/components/growth/Team';
import { MyDay } from '@/components/growth/MyDay';
import { OpenPage } from '@/components/ui/Open';
import { GrowView } from '@/components/growth/Grow';
import { BRIDGE_TOUR, GUIDES, LearnView, Tour, WelcomeOverlay, useGuides, type TourStep } from '@/components/growth/Welcome';
import { usePhone } from '@/lib/use-phone';
import { useLook, useSky } from '@/lib/sky';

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
  useEffect(() => {
    if (!loading && !me) router.replace('/login');
  }, [loading, me, router]);
  return (
    <OpenPage testId="staff-home">
      <header className="staff-top"><b>{business?.name}</b><button type="button" className="u-link tap" onClick={signOut}>{t('bridge.sign_out')}</button></header>
      <MyDay />
    </OpenPage>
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
  const path = usePathname();
  const readRoute = useCallback((): Route => {
    const v = params.get('view');
    const view = path === '/inbox' ? 'inbox' : v && (VIEWS as readonly string[]).includes(v) ? (v as View) : 'today';
    // The Excel book links each row to its bill.
    if (view === 'money' && params.get('bill')) return { view, section: 'bill', id: params.get('bill')! };
    return { view, section: params.get('section') ?? (params.get('tab') === 'invoices' ? 'invoices' : undefined), id: params.get('id') ?? undefined, agent: params.get('agent') ?? undefined };
  }, [params, path]);
  const [route, setRoute] = useState<Route>(() => (initialView ? { view: initialView } : readRoute()));
  const view = route.view;
  const visible = usePageVisible();
  const phone = usePhone();
  const asking = useAskOpen();
  const intro = useIntroOnce('orbit.bridge.intro', !!data);
  // The address is the truth: links, the phone's Back button and reloads all land on the same page.
  useEffect(() => {
    setRoute(readRoute());
    if (params.get('ask')) openAsk();
  }, [params, readRoute]);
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

  // The look button saved a new look: read the Bridge again so every saved setting matches.
  useEffect(() => {
    const again = () => load();
    window.addEventListener('orbit:look', again);
    return () => window.removeEventListener('orbit:look', again);
  }, [load]);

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

  const go = useCallback((r: Route, how: { replace?: boolean; menu?: boolean } = {}) => {
    setRoute(r);
    const tab = (PHONE_TABS as readonly string[]).includes(r.view) && !r.section && !r.id && !r.agent;
    if (tab || how.replace) window.history.replaceState(how.menu ? { orbitSub: true, orbitMenu: true } : tab ? null : window.history.state, '', routeUrl(r));
    else window.history.pushState({ orbitSub: true }, '', routeUrl(r));
    if (!tab) window.scrollTo(0, 0);
  }, []);
  const back = useCallback(() => {
    const st = window.history.state as { orbitSub?: boolean; orbitMenu?: boolean } | null;
    if (st?.orbitSub) {
      window.history.back();
      // It was opened from the Menu, so Back shows the Menu again.
      if (st.orbitMenu && window.innerWidth < 1024) setTimeout(openMoreSheet, 60);
      return;
    }
    // Opened from a link, with nothing behind it: go up one level.
    const up: Route = route.view === 'money' && ['invoice', 'new-invoice', 'gst', 'deposits'].includes(route.section ?? '') ? { view: 'money', section: 'invoices' }
      : route.section || route.id || route.agent ? { view: route.view } : { view: 'today' };
    go(up, { replace: true });
  }, [go, route]);
  const selectView = useCallback((v: View) => go({ view: v }), [go]);

  // Orbit (Ask Orbit) opening a screen in front of the owner.
  const openScreen = useCallback((screen: OrbitScreen, id?: string) => {
    if (screen === 'conversation' && id) router.push(`/inbox/${id}`);
    else if ((VIEWS as readonly string[]).includes(screen)) selectView(screen as View);
  }, [router, selectView]);

  const openEntity = (it: { entityType: string | null; entityId: string | null }) => {
    const id = it.entityId ?? undefined;
    if (it.entityType === 'conversation' && id) router.push(`/inbox/${id}`);
    else if (it.entityType === 'booking') go({ view: 'details', section: 'bookings' });
    else if (it.entityType === 'lead' || it.entityType === 'customer') go({ view: 'people', id: it.entityType === 'customer' ? id : undefined });
    else if (it.entityType === 'task') selectView('crew');
    else if (it.entityType === 'power') selectView('powers');
    else if (it.entityType === 'invoice') go({ view: 'money', section: 'invoices' });
    else selectView('today');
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
    go(g.route);
    setTimeout(() => setTour({ steps: [{ selector: g.selector, title: t(`learn.g.${key}`), body: t(`learn.g.${key}.tip`) }], guide: key }), 500);
  };
  const [reportOpen, setReportOpen] = useState(false);
  const [morningGreet, setMorningGreet] = useState(false);
  const exp = data?.experience;
  const whiteLabel = !!exp?.plan.whiteLabel;
  // A look tapped (look button or Appearance) shows at once through useLook, while it saves.
  const effectiveTheme = exp?.appearance.effectiveTheme;
  const sky = useSky(effectiveTheme);
  const look = useLook();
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

  const tz = data?.business.timezone;
  const loc = lang === 'en' ? 'en-IN' : `${lang}-IN`;
  const dayName = data ? new Intl.DateTimeFormat(loc, { weekday: 'long', timeZone: tz }).format(new Date(data.now)) : '';
  const dateLine = data ? new Intl.DateTimeFormat(loc, { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz }).format(new Date(data.now)) : '';
  const greetingKey = data ? `greet.${data.dayPart}` : 'greet.morning';
  const owner = data?.owner.firstName ?? null;

  // ---- The four tabs side by side: swipe the page (or slide the tab bar) and the pages move with the finger. ----
  const tabIndex = route.agent || route.section || route.id ? (view === 'money' && route.section === 'invoices' ? 2 : -1) : (PHONE_TABS as readonly string[]).indexOf(view);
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
    if ((e.target as HTMLElement).closest('input, textarea, select, .ib-row, .dock, .more-sheet, [data-noswipe]')) return;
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

  const title = (k: string) => t(`nav.${k}`);
  const paneFor = (k: TabKey) => {
    if (!data) return <Skeleton />;
    if (k === 'today')
      return (
        <Today data={data} intro={intro || morningGreet} running={visible} dayName={dayName} dateLine={dateLine} greeting={t(greetingKey, { name: '' }).replace(/[,\s]+$/, '')}
          openEntity={openEntity} onOpen={(href) => router.push(href)} onStory={() => setStoryOpen(true)} onReport={() => setReportOpen(true)} />
      );
    if (k === 'inbox') return <InboxView owner={owner} />;
    if (k === 'money') return <MoneyView owner={owner} />;
    return <CrewView owner={owner} />;
  };
  // Pages opened from a tab or the Menu. Each brings its own heading and Back.
  const page = () => {
    if (!data) return <Skeleton />;
    if (view === 'money') return <MoneyPage key={`${route.section}${route.id}`} />;
    if (view === 'crew') return route.section === 'safety' ? <SafetyPage highlight={params.get('highlight')} /> : <CrewMemberPage key={route.agent} agent={route.agent ?? 'aria'} highlight={params.get('highlight')} />;
    if (view === 'people') return <CustomersView />;
    if (view === 'details') return <BusinessView />;
    if (view === 'look') return <LookView />;
    if (view === 'plan') return <PlanView />;
    if (view === 'team') return <TeamView myRole={business?.role ?? 'owner'} />;
    if (view === 'grow') return <GrowView />;
    if (view === 'alerts') return <AlertsView />;
    if (view === 'learn') return <LearnView state={guides.data?.state ?? null} onVideo={() => setWelcome('replay')} onTour={startTour} onGuide={startGuide} whiteLabel={whiteLabel} />;
    if (view === 'powers') return <PowersView result={params.get('result')} resultPower={params.get('power')} />;
    return <Page><BarHead title={t(`view.${view}`)} onBack={back} root /><div className="u-card u-empty">{t(`coming.${view}`)}</div></Page>;
  };

  return (
    <BridgeNav.Provider value={{ route, go, back, phone, data, reload: load }}>
    <main
      className={`br has-nav space-theme ${sky} ${intro ? 'intro' : ''} ${morningGreet ? 'morning-greet' : ''} ${visible ? '' : 'paused'} ${asking ? 'asking' : ''}`}
      data-theme={look}
      data-plan={exp?.plan.code ?? 'free'}
      data-brand={brandColor ? 'true' : undefined}
      data-whitelabel={whiteLabel ? 'true' : 'false'}
      style={mainStyle}
      onPointerDown={onPaneDown}
    >
      <SpaceBackdrop variant="app" />
      <AppNav
        active={view}
        onSelect={(v, menu) => go({ view: v as View }, menu ? { replace: true, menu: true } : {})}
        noDock={tabIndex < 0}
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
        <p className="u-strip" style={{ margin: '0 0 12px' }}>
          <span>{t('bridge.impersonating', { business: data?.business.name ?? '' })}</span>
          <button className="u-link tap" style={{ paddingRight: 8 }} onClick={() => {
            const admin = sessionStorage.getItem('orbit.admin.token');
            session.setToken(admin || null);
            session.setBusinessId(null);
            // Inside the console's device preview, leave the whole preview, not just this frame.
            const framed = window.top && window.top !== window;
            (framed ? window.top! : window).location.href = admin ? (framed ? '/admin?tab=preview' : '/admin') : '/login';
          }}>{t('bridge.stop_viewing')}</button>
        </p>
      )}
      {error && !data && (
        <div className="u-card pad u-stack" role="alert">
          <p>{error}</p>
          <Btn onClick={load}>{t('common.retry')}</Btn>
        </div>
      )}
      {!data && !error && (tabIndex < 0 || view === 'today' ? <Skeleton /> : <Page><TopHead title={title(view)} owner={owner} /><Skeleton /></Page>)}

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
      {data && tabIndex < 0 && page()}
      {data && <CommandBar suggestions={data.suggestions} onDone={load} onOpen={openScreen} running={visible} whiteLabel={whiteLabel} />}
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
    </BridgeNav.Provider>
  );
}

/** Soft shapes in the same layout while the first load runs. */
function Skeleton() {
  return (
    <div className="u-cols" aria-busy="true" aria-label="Loading" style={{ ['--u-right' as string]: '360px' }}>
      <div className="u-col"><div className="u-sk" style={{ height: 340 }} /><div className="u-sk" style={{ height: 74 }} /><div className="u-sk" style={{ height: 220 }} /></div>
      <div className="u-col"><div className="u-sk" style={{ height: 240 }} /><div className="u-sk" style={{ height: 160 }} /></div>
    </div>
  );
}
