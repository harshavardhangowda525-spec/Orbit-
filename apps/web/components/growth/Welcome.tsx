'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useBridgeNav, type Route } from '@/lib/bridge-nav';
import { BarHead } from '@/components/ui/Head';
import { Agent, Card, List, Meter, Page, Row, Sec, Tile, type IconName } from '@/components/ui/Ui';
import './growth.css';

export interface GuidesState { videoSeen: boolean; tourDone: boolean; welcomeDismissed: boolean; done: string[] }
interface GuidesData { state: GuidesState; video: { url: string; poster: string | null; byLanguage?: Record<string, string> } | null }

/** What each person has seen (welcome video, tour, guides). */
export function useGuides(enabled: boolean) {
  const [data, setData] = useState<GuidesData | null>(null);
  const load = useCallback(() => {
    if (enabled) api<GuidesData>('/guides').then(setData).catch(() => undefined);
  }, [enabled]);
  useEffect(load, [load]);
  const mark = useCallback(async (patch: Partial<Omit<GuidesState, 'done'>> & { guide?: string }) => {
    const r = await api<{ state: GuidesState }>('/guides', { method: 'PATCH', body: patch }).catch(() => null);
    if (r) setData((d) => (d ? { ...d, state: r.state } : d));
  }, []);
  return { data, mark, reload: load };
}

export interface TourStep { selector: string; title: string; body: string }

/** The first-run tour: these places on The Bridge, in order. */
export const BRIDGE_TOUR = [
  { selector: '[data-testid="pulse-score"]', key: 'pulse' },
  { selector: '[data-testid="orbit-system"]', key: 'crew' },
  { selector: '[data-testid="needs-you"]', key: 'needs' },
  { selector: '[data-testid="command-bar"]', key: 'ask' },
  { selector: '[data-nav="money"]', key: 'money' },
];

/** One-minute guides: each opens the right screen and points at the thing to use. */
export const GUIDES: { key: string; route: Route; selector: string; icon: IconName; secs: number }[] = [
  { key: 'reply', route: { view: 'crew', agent: 'aria' }, selector: '[data-testid="message-agent"], [data-testid="crew-settings-aria"]', icon: 'chat', secs: 40 },
  { key: 'book', route: { view: 'details' }, selector: '[data-testid="open-page"]', icon: 'cal', secs: 45 },
  { key: 'bill', route: { view: 'money' }, selector: '[data-testid="books-scan"], [data-testid="money"]', icon: 'cam', secs: 30 },
  { key: 'teach', route: { view: 'details' }, selector: '[data-testid="teach-panel"]', icon: 'bulb', secs: 30 },
  { key: 'undo', route: { view: 'today' }, selector: '[data-testid="feed"]', icon: 'shield', secs: 35 },
  { key: 'team', route: { view: 'team' }, selector: '[data-testid="team-new"]', icon: 'team', secs: 40 },
  { key: 'alerts', route: { view: 'alerts' }, selector: '[data-testid="alerts-turn-on"], [data-testid="alerts-view"]', icon: 'bell', secs: 20 },
  { key: 'qr', route: { view: 'grow' }, selector: '[data-testid="qr-kit"]', icon: 'globe', secs: 30 },
];

const visible = (selector: string): HTMLElement | null => {
  for (const s of selector.split(',').map((x) => x.trim())) {
    const el = [...document.querySelectorAll<HTMLElement>(s)].find((e) => e.offsetParent !== null || e.getClientRects().length > 0);
    if (el) return el;
  }
  return null;
};

/**
 * Spotlight tour: dims the screen, glows around one thing at a time, and Orbit
 * explains it in a speech card. Steps whose element isn't on screen are skipped.
 */
export function Tour({ steps, onDone, finish }: { steps: TourStep[]; onDone: (completed: boolean) => void; finish?: { title: string; body: string; cta: string } }) {
  const { t } = useI18n();
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [ending, setEnding] = useState(false);
  const live = useRef(steps);
  live.current = steps;

  const place = useCallback(() => {
    const step = live.current[i];
    const el = step ? visible(step.selector) : null;
    if (!el) return setRect(null);
    setRect(el.getBoundingClientRect());
  }, [i]);

  useLayoutEffect(() => {
    const step = steps[i];
    if (!step) return;
    const el = visible(step.selector);
    if (!el) {
      // Not on this screen (e.g. Needs You is empty): move on.
      if (i < steps.length - 1) setI(i + 1);
      else finish ? setEnding(true) : onDone(true);
      return;
    }
    el.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    const id = setTimeout(place, 350);
    place();
    return () => clearTimeout(id);
  }, [i, steps, place, onDone, finish]);

  useEffect(() => {
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onDone(false);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('keydown', esc);
    };
  }, [place, onDone]);

  if (ending && finish) {
    return (
      <div className="g-welcome" role="dialog" aria-modal="true" aria-label={finish.title} data-testid="tour-finish">
        <div className="g-welcome-card g-burst" style={{ alignItems: 'center', textAlign: 'center', position: 'relative' }}>
          {['#5EE0B5', '#FFC857', '#FF8FC0', '#A99BFF', '#4FC3D9'].map((c, k) => <i key={k} style={{ background: c, ['--x' as any]: `${[-150, 150, -110, 120, 0][k]}px`, ['--y' as any]: `${[-160, -150, 120, 130, -200][k]}px` }} />)}
          <div style={{ width: 110, height: 110, borderRadius: '50%', background: 'radial-gradient(circle at 35% 30%, #8C7DFF, #3A2CB8 70%)', boxShadow: '0 0 60px rgba(122,104,255,.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', animation: 'g-pop .6s var(--ease)' }}>
            <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
          </div>
          <h2 style={{ margin: 0, fontSize: 28 }}>{finish.title}</h2>
          <p style={{ margin: 0, color: 'rgba(230,227,255,.8)' }}>{finish.body}</p>
          <button className="btn g-big" style={{ background: '#fff', color: '#1c1a3a', marginTop: 10 }} onClick={() => onDone(true)} autoFocus>{finish.cta}</button>
        </div>
      </div>
    );
  }
  const step = steps[i];
  if (!step) return null;
  const pad = 8;
  // Taller than the screen: light up only the part that's visible, and keep the card on screen.
  const vh = window.innerHeight;
  const r = rect ? { left: rect.left, width: rect.width, top: Math.max(8, rect.top), bottom: Math.min(vh - 8, rect.bottom) } : null;
  const tall = !!r && r.bottom - r.top > vh * 0.5;
  const below = r ? !tall && r.bottom + 220 < vh : true;
  const last = i === steps.length - 1;
  return (
    <>
      <div className="g-tour-catch" onClick={() => undefined} aria-hidden />
      {r && (
        <div className="g-tour-spot" aria-hidden style={{ left: r.left - pad, top: r.top - pad, width: r.width + pad * 2, height: r.bottom - r.top + pad * 2, borderRadius: Math.min(36, (r.bottom - r.top + pad * 2) / 2) }} />
      )}
      <div key={i} className="g-tour-tip" role="dialog" aria-modal="true" aria-label={step.title} data-testid="tour-tip"
        style={r ? (tall ? { bottom: 24 } : below ? { top: Math.min(vh - 200, r.bottom + pad + 14) } : { bottom: Math.max(16, vh - r.top + pad + 14) }) : { top: '40%' }}>
        <div className="row" style={{ gap: 10 }}>
          <span className="av" aria-hidden>O</span>
          <b style={{ flex: 1, fontSize: 17 }}>{step.title}</b>
          <span className="g-talk" aria-hidden><i /><i /><i /></span>
        </div>
        <p>{step.body}</p>
        <div className="row" style={{ gap: 10 }}>
          {steps.length > 1 && <span className="g-dots" aria-label={t('tour.step', { n: i + 1, total: steps.length })}>{steps.map((_, k) => <i key={k} className={`${k <= i ? 'on' : ''} ${k === i ? 'cur' : ''}`} />)}</span>}
          {steps.length > 1 && <button className="link-btn small" style={{ color: '#625E80' }} onClick={() => onDone(false)}>{t('tour.skip')}</button>}
          <button className="btn small primary" autoFocus onClick={() => (last ? (finish ? setEnding(true) : onDone(true)) : setI(i + 1))} data-testid="tour-next">
            {last ? (steps.length > 1 ? t('tour.finish') : t('tour.got_it')) : t('tour.next')}
          </button>
        </div>
      </div>
    </>
  );
}

/** A built-in 30-second explainer (three 10-second scenes) until the welcome film is uploaded. */
function Explainer() {
  const { t } = useI18n();
  return (
    <>
      <div className="g-scene" style={{ animationDelay: '0s' }}>
        <svg width="64" height="64" viewBox="0 0 24 24" fill="none" stroke="#FFC857" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ animation: 'g-bell 1.2s ease-in-out infinite' }}><rect x="6" y="2" width="12" height="20" rx="3" /><path d="M10.5 18.5h3" /></svg>
        <b style={{ fontSize: 22 }}>{t('welcome.scene1')}</b>
      </div>
      <div className="g-scene" style={{ animationDelay: '10s' }}>
        <div className="orbitp" style={{ position: 'relative', width: 180, height: 180, left: 'auto', top: 'auto', margin: 0 }} aria-hidden>
          <span className="r" />
          {[['#5EE0B5', '#10332A', 'A'], ['#A99BFF', '#1E1660', 'V'], ['#FF8FC0', '#4A0F2B', 'N'], ['#4FC3D9', '#0B3440', 'K']].map(([bg, ink, l], k) => (
            <span key={k} className="lane" style={{ animationDelay: `${-4 * k}s` }}><span className="m" style={{ background: bg, color: ink, animationDelay: `${-4 * k}s` }}>{l}</span></span>
          ))}
        </div>
        <b style={{ fontSize: 22 }}>{t('welcome.scene2')}</b>
      </div>
      <div className="g-scene" style={{ animationDelay: '20s' }}>
        <span className="big" style={{ fontSize: 64, color: '#5EE0B5' }}>82</span>
        <b style={{ fontSize: 22 }}>{t('welcome.scene3')}</b>
      </div>
    </>
  );
}

/** First sign-in: a 30-second video (or the built-in explainer), then "Show me around" or skip. */
export function WelcomeOverlay({ name, video, onTour, onClose, onVideoSeen, whiteLabel = false }: { name: string | null; video: GuidesData['video']; onTour: () => void; onClose: () => void; onVideoSeen: () => void; whiteLabel?: boolean }) {
  const { t, lang } = useI18n();
  const [playing, setPlaying] = useState(false);
  const src = video ? video.byLanguage?.[lang] ?? video.url : null;
  useEffect(() => {
    if (!playing || src) return;
    const id = setTimeout(onVideoSeen, 30_000);
    return () => clearTimeout(id);
  }, [playing, src, onVideoSeen]);
  return (
    <div className="g-welcome" role="dialog" aria-modal="true" aria-label={t('welcome.title')} data-testid="welcome">
      <div className="g-welcome-card">
        <div style={{ textAlign: 'center' }} className="g-rise">
          <div className="small" style={{ fontWeight: 800, letterSpacing: '.1em', color: '#C9C0FF' }}>{name ? t('welcome.hi', { name }) : t('welcome.hi_plain')}</div>
          <h1 style={{ margin: '6px 0 0', fontSize: 30, lineHeight: 1.12 }}>{t('welcome.title')}</h1>
        </div>
        {playing ? (
          <div className="g-video" style={{ cursor: 'default' }} data-testid="welcome-video">
            {src ? (
              <video src={src} poster={video?.poster ?? undefined} autoPlay controls playsInline onEnded={onVideoSeen} />
            ) : (
              <>
                <Explainer />
                <span className="bar" aria-hidden><i /></span>
              </>
            )}
            <button className="btn small" style={{ position: 'absolute', top: 12, right: 12, background: 'rgba(0,0,0,.45)', color: '#fff', borderColor: 'transparent' }} onClick={() => { setPlaying(false); onVideoSeen(); }}>{t('welcome.close_video')}</button>
          </div>
        ) : (
          <button className="g-video g-rise" style={{ animationDelay: '.08s' }} onClick={() => setPlaying(true)} aria-label={t('welcome.play')} data-testid="welcome-play">
            <span className="orbitp" aria-hidden>
              <span className="r" />
              {[['#5EE0B5', '#10332A', 'A'], ['#A99BFF', '#1E1660', 'V'], ['#FF8FC0', '#4A0F2B', 'N'], ['#4FC3D9', '#0B3440', 'K']].map(([bg, ink, l], k) => (
                <span key={k} className="lane" style={{ animationDelay: `${-4 * k}s` }}><span className="m" style={{ background: bg, color: ink, animationDelay: `${-4 * k}s` }}>{l}</span></span>
              ))}
            </span>
            <span className="play" aria-hidden><span className="rp" /><span className="b"><svg width="32" height="32" viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="#4B3BD6" /></svg></span></span>
            <span className="foot"><span><b style={{ fontSize: 17 }}>{whiteLabel ? t('welcome.video_title_wl') : t('welcome.video_title')}</b><br /><span className="small" style={{ opacity: 0.8 }}>English · हिंदी · ಕನ್ನಡ</span></span><span className="chip small">0:30</span></span>
          </button>
        )}
        <div className="g-chip-row g-rise" style={{ animationDelay: '.16s' }}>
          <span className="chip small" style={{ background: 'rgba(94,224,181,.16)', color: '#9AF0D2' }}>{t('welcome.chip.aria')}</span>
          <span className="chip small" style={{ background: 'rgba(255,143,192,.16)', color: '#FFC2DD' }}>{t('welcome.chip.nudge')}</span>
          <span className="chip small" style={{ background: 'rgba(79,195,217,.16)', color: '#A9E8F3' }}>{t('welcome.chip.khata')}</span>
        </div>
        <button className="btn g-big g-rise" style={{ background: '#fff', color: '#1c1a3a', animationDelay: '.24s' }} onClick={onTour} data-testid="welcome-tour">{t('welcome.tour')}</button>
        <button className="link-btn" style={{ color: 'rgba(230,227,255,.8)' }} onClick={onClose} data-testid="welcome-skip">{t('welcome.skip')}</button>
      </div>
    </div>
  );
}

/** Learn Orbit: replay the video or the tour, and one-minute guides that tick off as you go. */
export function LearnView({ state, onVideo, onTour, onGuide, whiteLabel = false }: { state: GuidesState | null; onVideo: () => void; onTour: () => void; onGuide: (key: string) => void; whiteLabel?: boolean }) {
  const { t } = useI18n();
  const { back } = useBridgeNav();
  return (
    <Page className="u-narrow" data-testid="learn-view">
      <BarHead root title={whiteLabel ? t('nav.learn_wl') : t('learn.title')} onBack={back} />
      <LearnBody state={state} onVideo={onVideo} onTour={onTour} onGuide={onGuide} />
    </Page>
  );
}

function LearnBody({ state, onVideo, onTour, onGuide }: { state: GuidesState | null; onVideo: () => void; onTour: () => void; onGuide: (key: string) => void }) {
  const { t } = useI18n();
  const done = new Set(state?.done ?? []);
  const finished = GUIDES.filter((g) => done.has(g.key));
  const left = GUIDES.filter((g) => !done.has(g.key));
  const row = (g: (typeof GUIDES)[number], ok: boolean) => (
    <Row key={g.key} lead={ok ? <Tile n="check" ok /> : g.key === 'reply' ? <Agent agent="aria" size={36} /> : <Tile n={g.icon} />} t={t(`learn.g.${g.key}`)} sub={ok ? undefined : t('learn.secs', { count: g.secs })} label={`${t(`learn.g.${g.key}`)}, ${ok ? t('learn.done') : t('learn.show_me')}`} onClick={() => onGuide(g.key)} data-testid={`guide-${g.key}`} />
  );
  return (
    <>
      <Card>
        <div className="ln-top"><b>{t('learn.count', { done: finished.length, total: GUIDES.length })}</b>{left.length > 0 && <span>{t('learn.left', { count: Math.max(1, Math.round(left.reduce((n, g) => n + g.secs, 0) / 60)) })}</span>}</div>
        <Meter value={finished.length} max={GUIDES.length} tone="ok" />
      </Card>
      {left.length > 0 && <Sec title={t('people.next')}><List>{left.map((g) => row(g, false))}</List></Sec>}
      {finished.length > 0 && <Sec title={t('learn.done')}><List>{finished.map((g) => row(g, true))}</List></Sec>}
      <Sec title={t('learn.all')}>
        <List>
          <Row lead={<Tile n="play" />} t={t('learn.video')} sub={t('learn.video_len')} onClick={onVideo} data-testid="learn-video" />
          <Row lead={<Tile n="bulb" />} t={t('learn.tour')} sub={t('learn.tour_len')} onClick={onTour} data-testid="learn-tour" />
        </List>
      </Sec>
    </>
  );
}
