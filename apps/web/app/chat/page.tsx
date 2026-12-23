'use client';

import { DecodeText } from '@/components/motion/Kit';
import './chat.css';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import type { Sentence } from '@orbit/shared';
import { api, apiStream, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import type { BridgeData } from '@/lib/bridge-types';
import { CallScreen, type CallSummary, type CallTurn } from '@/components/chat/CallScreen';
import { ChatsList } from '@/components/chat/ChatsList';
import { AppNav } from '@/components/AppNav';
import { ScanBill } from '@/components/khata/ScanBill';
import { useVoiceInput } from '@/lib/voice';
import type { Decision } from '@/components/bridge/NeedsYou';
import '@/components/khata/khata.css';

/** Each Crew member's colour: the moon around the mascot and their dot. */
const COLOR: Record<string, string> = { orbit: '#0B0B0F', aria: '#0A64FF', nudge: '#F26B1D', khata: '#3C3C43', vox: '#6B3FD9', ledger: '#1E9E5A', spark: '#E8467C', muse: '#0B7A75' };
const moonOf = (agent: string) => (agent === 'orbit' ? '#1E9E5A' : COLOR[agent] ?? '#1E9E5A');
const LONG = 450;
const WORD_MS = 38;

type Open = { screen: string; id?: string };
interface Msg {
  id: string;
  role: 'me' | 'bot' | 'call';
  text: string;
  steps?: Sentence[];
  opens?: Open[];
  pending?: boolean;
  error?: boolean;
  ms?: number;
  seconds?: number;
  turns?: CallTurn[];
}

const storeKey = (biz: string, agent: string) => `orbit.chat.v1.${biz}.${agent}`;
function loadMsgs(biz: string, agent: string): Msg[] {
  try {
    const raw = localStorage.getItem(storeKey(biz, agent));
    return raw ? (JSON.parse(raw) as Msg[]).filter((m) => !m.pending) : [];
  } catch {
    return [];
  }
}
function saveMsgs(biz: string, agent: string, msgs: Msg[]) {
  try {
    localStorage.setItem(storeKey(biz, agent), JSON.stringify(msgs.filter((m) => !m.pending).slice(-60)));
  } catch {
    /* private mode: the chat just isn't remembered */
  }
}

/** Words appear one by one with a small white dot at the end, then it settles. */
function Reveal({ text, animate, onDone }: { text: string; animate: boolean; onDone: () => void }) {
  const words = text.split(/(\s+)/);
  const [n, setN] = useState(animate ? 0 : words.length);
  useEffect(() => {
    if (!animate) return;
    const id = setInterval(() => setN((x) => {
      if (x + 2 >= words.length) {
        clearInterval(id);
        setTimeout(onDone, 0);
        return words.length;
      }
      return x + 2;
    }), WORD_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const done = n >= words.length;
  return <>{words.slice(0, n).join('')}{!done && <span className="tail" aria-hidden />}</>;
}

/**
 * The Crew strip under the header: tap a face, or press and slide along the strip;
 * a white glass bubble follows the finger (stretching with speed, the face under
 * it growing) and settles on whoever you let go on.
 */
function CrewStrip({ crew, agent, disabled, onPick }: { crew: { agent: string; name: string }[]; agent: string; disabled: boolean; onPick: (a: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const press = useRef<{ x0: number; moved: boolean; pos: number; at: number } | null>(null);
  const dragged = useRef(false);
  const [drag, setDrag] = useState<{ pos: number; speed: number } | null>(null);
  const n = crew.length;
  const at = Math.max(0, crew.findIndex((c) => c.agent === agent));
  // The window listeners live for the whole visit; they read the latest Crew and handler from here.
  const latest = useRef({ crew, onPick });
  latest.current = { crew, onPick };
  useEffect(() => {
    const posAt = (x: number) => {
      const r = ref.current!.getBoundingClientRect();
      const count = latest.current.crew.length;
      return Math.max(0, Math.min(count - 1, ((x - r.left - 4) / (r.width - 8)) * count - 0.5));
    };
    const move = (e: PointerEvent) => {
      const p = press.current;
      if (!p) return;
      if (!p.moved && Math.abs(e.clientX - p.x0) < 8) return;
      p.moved = true;
      const pos = posAt(e.clientX);
      const now = performance.now();
      const speed = (Math.abs(pos - p.pos) / Math.max(8, now - p.at)) * 100;
      p.pos = pos;
      p.at = now;
      setDrag({ pos, speed });
    };
    const up = () => {
      const p = press.current;
      press.current = null;
      if (!p?.moved) return;
      dragged.current = true;
      setTimeout(() => (dragged.current = false), 0);
      setDrag(null);
      const c = latest.current.crew[Math.round(p.pos)];
      if (c) latest.current.onPick(c.agent);
    };
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }, []);
  if (n < 2) return null;
  const pos = drag ? drag.pos : at;
  return (
    <div
      ref={ref}
      className={`crew-strip ${drag ? 'dragging' : ''}`}
      role="tablist"
      aria-label="Crew"
      style={{ ['--n' as any]: n }}
      onPointerDown={(e) => {
        if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
        press.current = { x0: e.clientX, moved: false, pos: at, at: performance.now() };
      }}
    >
      <span className="crew-pill" aria-hidden style={{ transform: `translateX(${pos * 100}%) scale(${drag ? 1 + Math.min(drag.speed * 0.3, 0.38) : 1}, ${drag ? 1.08 : 1})` }} />
      {crew.map((c, i) => (
        <button
          key={c.agent}
          role="tab"
          aria-selected={c.agent === agent}
          disabled={disabled && c.agent !== agent}
          className={Math.round(pos) === i ? 'near' : ''}
          onClick={() => !dragged.current && onPick(c.agent)}
          data-agent={c.agent}
        >
          <i style={{ background: COLOR[c.agent] ?? '#0A64FF', transform: `scale(${drag ? 1 + 0.22 * Math.max(0, 1 - Math.abs(i - drag.pos)) : c.agent === agent ? 1.1 : 1})` }}>{c.name[0]?.toUpperCase()}</i>
          <span>{c.name}</span>
        </button>
      ))}
    </div>
  );
}

/**
 * Chat with your Crew: one thread per Crew member, the Orbit mascot on top that
 * reacts to what is happening, replies that think (one pulsing dot) and then write
 * themselves out, and a call button for talking hands-free.
 */
export default function ChatPage() {
  return (
    <Suspense fallback={<main className="chat-page" />}>
      <ChatRoute />
    </Suspense>
  );
}

/** /chat lists your Crew; /chat?agent=aria opens the conversation with Aria. */
function ChatRoute() {
  const params = useSearchParams();
  const agent = params.get('agent');
  return agent ? <Conversation key="conv" initialAgent={agent} /> : <ChatsHome />;
}

function ChatsHome() {
  const { business, me, loading } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!loading && !me) router.replace('/login');
  }, [loading, me, router]);
  const bizId = business?.id ?? me?.impersonation?.businessId ?? null;
  const [data, setData] = useState<BridgeData | null>(null);
  useEffect(() => {
    if (bizId) api<BridgeData>('/bridge').then(setData).catch(() => undefined);
  }, [bizId]);
  return (
    <main className="chats-page has-nav">
      <div className="chats-blob b1" aria-hidden />
      <div className="chats-blob b2" aria-hidden />
      <ChatsList data={data} bizId={bizId} owner={data?.owner.firstName ?? me?.user.name ?? null} />
      <AppNav active="chat" badges={{ inbox: data?.pulse.numbers.peopleWaiting ?? 0, chat: data?.pulse.numbers.needYou ?? 0 }} whiteLabel={!!data?.experience?.plan.whiteLabel} />
    </main>
  );
}

function Conversation({ initialAgent }: { initialAgent: string }) {
  const { t, ts, lang } = useI18n();
  const params = useSearchParams();
  const { business, me, loading } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!loading && !me) router.replace('/login');
  }, [loading, me, router]);
  const bizId = business?.id ?? me?.impersonation?.businessId ?? null;

  const [data, setData] = useState<BridgeData | null>(null);
  const [agent, setAgent] = useState(initialAgent);
  useEffect(() => {
    const a = params.get('agent');
    if (a) setAgent(a);
  }, [params]);
  const [scan, setScan] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [revealing, setRevealing] = useState<string | null>(null);
  const [happyUntil, setHappyUntil] = useState(0);
  const [picker, setPicker] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [calling, setCalling] = useState(false);
  const [, tick] = useState(0);
  const deliveredId = useRef<string | null>(null);

  useEffect(() => {
    if (!bizId) return;
    api<BridgeData>('/bridge').then(setData).catch(() => undefined);
  }, [bizId]);
  const reloadData = useCallback(() => api<BridgeData>('/bridge').then(setData).catch(() => undefined), []);
  useEffect(() => {
    if (!bizId) return;
    setMsgs(loadMsgs(bizId, agent));
    try { localStorage.setItem(`orbit.chat.v1.${bizId}.agent`, agent); } catch { /* fine */ }
  }, [bizId, agent]);
  useEffect(() => {
    if (bizId) saveMsgs(bizId, agent, msgs);
  }, [bizId, agent, msgs]);

  const crew = [{ agent: 'orbit', name: 'Orbit', enabled: true }, ...(data?.crew ?? []).filter((c) => c.agent !== 'orbit' && c.enabled)];
  const current = crew.find((c) => c.agent === agent) ?? crew[0];
  const orbitName = data?.experience?.plan.whiteLabel ? t('crewchat.assistant') : 'Orbit';
  const name = current.agent === 'orbit' ? orbitName : current.name;
  const moon = moonOf(current.agent);
  const pickAgent = useCallback((a: string) => {
    if (busy) return;
    setAgent(a);
    window.history.replaceState(null, '', `/chat?agent=${a}`);
  }, [busy]);

  const happy = () => {
    setHappyUntil(Date.now() + 1300);
    setTimeout(() => tick((x) => x + 1), 1350);
  };

  const send = useCallback(async (value: string) => {
    const q = value.trim();
    if (!q || busy) return;
    const meId = `m${Date.now()}`;
    const botId = `b${Date.now()}`;
    const started = Date.now();
    const history = msgs.filter((m) => (m.role === 'me' || m.role === 'bot') && !m.error && m.text).slice(-10).map((m) => ({ role: m.role === 'me' ? ('owner' as const) : ('orbit' as const), text: m.text.slice(0, 4000) }));
    setDraft('');
    setBusy(true);
    setPicker(false);
    deliveredId.current = null;
    setMsgs((x) => [...x, { id: meId, role: 'me', text: q }, { id: botId, role: 'bot', text: '', steps: [], opens: [], pending: true }]);
    const patch = (p: Partial<Msg> | ((m: Msg) => Partial<Msg>)) => setMsgs((x) => x.map((m) => (m.id === botId ? { ...m, ...(typeof p === 'function' ? p(m) : p) } : m)));
    try {
      await apiStream('/bridge/commands', { text: q, history, language: lang, agent }, (e) => {
        deliveredId.current = meId;
        if (e.type === 'step') patch((m) => ({ steps: [...(m.steps ?? []), e.label as Sentence] }));
        else if (e.type === 'open') patch((m) => ({ opens: [...(m.opens ?? []), { screen: e.screen, id: e.id }] }));
        else if (e.type === 'reply') {
          patch({ text: e.text, pending: false, ms: Date.now() - started });
          setRevealing(botId);
        } else if (e.type === 'error') patch({ text: ts(e.message as Sentence), pending: false, error: true });
      });
    } catch (e) {
      patch({ text: (e as ApiError).message, pending: false, error: true });
    } finally {
      patch((m) => (m.pending ? { pending: false, error: true, text: t('assistant.failed') } : {}));
      setBusy(false);
    }
  }, [busy, msgs, lang, agent, t, ts]);

  const goTo = (o: Open) => {
    if (o.screen === 'inbox') router.push('/inbox');
    else if (o.screen === 'conversation' && o.id) router.push(`/inbox/${o.id}`);
    else router.push(o.screen === 'today' ? '/bridge' : `/bridge?view=${o.screen}`);
  };
  const screenName = (s: string) => (s === 'conversation' ? t('crewchat.open_chat') : t(`nav.${s}`));
  const readAloud = (text: string) => {
    const s = window.speechSynthesis;
    if (!s) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = ({ en: 'en-IN', hi: 'hi-IN', kn: 'kn-IN' } as Record<string, string>)[lang] ?? 'en-IN';
    s.cancel();
    s.speak(u);
  };
  const endCall = (s: CallSummary) => {
    setCalling(false);
    if (s.seconds < 2 && !s.turns.length) return;
    setMsgs((x) => [...x, { id: `c${Date.now()}`, role: 'call', text: '', seconds: s.seconds, turns: s.turns.slice(-8) }]);
  };

  // Hold the mic to talk: what you say is written into the message and sent when you let go.
  const heard = useRef('');
  const voice = useVoiceInput(lang, (v) => { heard.current = v; setDraft(v); });
  const holding = voice.state === 'listening';
  const micDown = (e: React.PointerEvent) => { e.preventDefault(); heard.current = ''; voice.start(); };
  const micUp = () => {
    if (voice.state === 'idle') return;
    voice.stop();
    setTimeout(() => { if (heard.current.trim()) send(heard.current); }, 350);
  };
  // Decisions waiting on this agent appear in the thread, ready to approve.
  const cards: Decision[] = (data?.needsYou ?? []).filter((d) => (current.agent === 'orbit' ? true : d.agent === current.agent));
  const [deciding, setDeciding] = useState<string | null>(null);
  const [decided, setDecided] = useState<Record<string, string>>({});
  const decide = async (c: Decision, key: string, label: string) => {
    setDeciding(c.id);
    try {
      const r = await api<{ open?: string | null }>(`/bridge/cards/${c.id}/decide`, { body: { option: key } });
      setDecided((d) => ({ ...d, [c.id]: label }));
      setTimeout(reloadData, 1400);
      if (r.open) router.push(r.open);
    } catch (e) {
      setDecided((d) => ({ ...d, [c.id]: (e as ApiError).message }));
    } finally {
      setDeciding(null);
    }
  };
  const chips = (data?.suggestions ?? []).map((s) => t(s));
  const startedAt = new Intl.DateTimeFormat(lang === 'en' ? 'en-IN' : `${lang}-IN`, { hour: 'numeric', minute: '2-digit' }).format(new Date());

  const lastMe = [...msgs].reverse().find((m) => m.role === 'me');
  const owner = data?.owner.firstName ?? me?.user.name?.split(' ')[0] ?? '';

  return (
    <main className="chat-page" data-testid="chat-page">
      <div className="chat-scroll">
        <div className="chat-list" aria-live="polite">
          <div className="chat-stamp">{t('chats.today_at', { time: startedAt })}</div>
          {!msgs.length && (
            <div className="bot-row">
              <span className="bot-av" style={{ background: COLOR[current.agent] ?? '#0A64FF' }} aria-hidden>{name[0]?.toUpperCase()}</span>
              <div className="bub bot hello" data-testid="chat-hello">{t('chats.hello', { owner: owner || '', name, role: t(`agent.${current.agent}.role`) }).replace(/^(Hi|नमस्ते|ನಮಸ್ಕಾರ) !/, '$1!')}</div>
            </div>
          )}
          {msgs.map((m) => {
            if (m.role === 'me') {
              return (
                <div key={m.id} style={{ display: 'contents' }}>
                  <div className="bub me">{m.text}</div>
                  {m.id === lastMe?.id && (deliveredId.current === m.id || !busy) && <span className="delivered">{t('crewchat.delivered')}</span>}
                </div>
              );
            }
            if (m.role === 'call') {
              const last = [...(m.turns ?? [])].reverse();
              const ask = last.find((x) => x.role === 'owner');
              const ans = last.find((x) => x.role === 'orbit');
              return (
                <div key={m.id} className="bub me call">
                  <div className="call-head">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden style={{ transform: 'rotate(135deg)' }}><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
                    <span>{Math.floor((m.seconds ?? 0) / 60)}:{String((m.seconds ?? 0) % 60).padStart(2, '0')} · {t('crewchat.call.ended')}</span>
                    <button onClick={() => setCalling(true)}>{t('crewchat.call.again')}</button>
                  </div>
                  {ask ? <>“{ask.text}”{ans ? `\n${ans.text}` : ''}</> : t('crewchat.call.no_words')}
                </div>
              );
            }
            const long = !m.pending && m.text.length > LONG;
            const animate = revealing === m.id;
            const body = m.pending ? (
              <div className="think">
                <div className="think-row"><span className="think-dot" aria-hidden /><span className="shim">{t('crewchat.thinking')}</span></div>
                {!!m.steps?.length && <small><DecodeText key={m.steps.length} text={ts(m.steps[m.steps.length - 1])} /></small>}
              </div>
            ) : (
              <>
                {!!m.steps?.length && (
                  <button className="thought" onClick={() => setOpen((o) => ({ ...o, [`s${m.id}`]: !o[`s${m.id}`] }))}>
                    {open[`s${m.id}`] ? t('crewchat.hide_steps') : t('crewchat.thought_for', { s: Math.max(1, Math.round((m.ms ?? 1000) / 1000)) })}
                  </button>
                )}
                {open[`s${m.id}`] && <ul className="thought-steps">{m.steps!.map((s, i) => <li key={i}>✓ {ts(s)}</li>)}</ul>}
                <Reveal text={m.text} animate={animate} onDone={() => { setRevealing(null); happy(); }} />
              </>
            );
            return (
              <div key={m.id} className="bot-row">
                <span className="bot-av" style={{ background: COLOR[current.agent] ?? '#0A64FF' }} aria-hidden>{name[0]?.toUpperCase()}</span>
                <div className="bot-col">
                <div className={`bub bot ${m.error ? 'err' : ''}`}>
                  {long && !animate ? (
                    <div className={`bub-clip ${open[m.id] ? 'open' : ''}`}>
                      {body}
                      <div className="bub-more"><button onClick={() => setOpen((o) => ({ ...o, [m.id]: !o[m.id] }))}>{open[m.id] ? t('crewchat.show_less') : t('crewchat.show_more')}</button></div>
                    </div>
                  ) : body}
                </div>
                {!m.pending && !m.error && !animate && (
                  <div className="bub-acts">
                    <button className="bub-act" aria-label={t('crewchat.copy')} title={t('crewchat.copy')} onClick={() => navigator.clipboard?.writeText(m.text)}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h8" /></svg>
                    </button>
                    <button className="bub-act" aria-label={t('crewchat.read_aloud')} title={t('crewchat.read_aloud')} onClick={() => readAloud(m.text)}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M11 5L6 9H3v6h3l5 4zM16 9a4 4 0 0 1 0 6M19 6a8 8 0 0 1 0 12" /></svg>
                    </button>
                    {(m.opens ?? []).map((o, i) => <button key={i} className="bub-open" onClick={() => goTo(o)}>{t('crewchat.open', { screen: screenName(o.screen) })} →</button>)}
                  </div>
                )}
                </div>
              </div>
            );
          })}
          {cards.map((c) => {
            const preview = c.context?.suggestedReply ?? c.context?.draft ?? c.context?.sample ?? null;
            return (
              <div key={c.id} className="bot-row" data-card-type={c.type}>
                <span className="bot-av" style={{ background: COLOR[c.agent] ?? '#0A64FF' }} aria-hidden>{(c.agentName || c.agent)[0]?.toUpperCase()}</span>
                <div className="bot-col">
                  <div className="bub bot">{ts(c.title)}</div>
                  <div className="ok-card" data-testid="chat-card">
                    <div className="ok-label">{t('chats.needs_ok')}{c.channel ? ` · ${t(`channel.${c.channel}`)}` : ''}</div>
                    {preview && <div className="ok-text">“{preview}”</div>}
                    {decided[c.id] ? (
                      <div className="ok-done">✓ {decided[c.id]}</div>
                    ) : (
                      <div className="ok-acts">
                        {c.options.map((o) => (
                          <button key={o.key} className={o.style === 'primary' ? 'go' : ''} disabled={deciding === c.id} onClick={() => decide(c, o.key, t(o.label))}>{t(o.label)}</button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <header className="chat-head">
        <div className="chat-bar">
          <Link className="chat-round" href="/chat" aria-label={t('chats.all')}>
            <svg width="11" height="18" viewBox="0 0 10 16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M8 2 2 8l6 6" /></svg>
          </Link>
          <button className="chat-name" onClick={() => setPicker(!picker)} aria-expanded={picker} aria-haspopup="menu">
            <b>{name}<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg></b>
            <small><i className="live-dot" aria-hidden />{t(`agent.${current.agent}.role`)}</small>
          </button>
          <button className="chat-round call-btn" onClick={() => setCalling(true)} aria-label={t('crewchat.call.title', { name })} data-testid="chat-call">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
          </button>
        </div>
        <CrewStrip crew={crew.map((c) => ({ agent: c.agent, name: c.agent === 'orbit' ? orbitName : c.name }))} agent={current.agent} disabled={busy} onPick={pickAgent} />
        {picker && (
          <div className="chat-picker" role="menu">
            <span className="lbl">{t('crewchat.chat_with')}</span>
            {crew.map((c) => (
              <button key={c.agent} className="chat-pick" role="menuitem" onClick={() => { pickAgent(c.agent); setPicker(false); }}>
                <i style={{ background: COLOR[c.agent] ?? '#0A64FF' }} />
                <span style={{ flex: 1 }}>
                  <b>{c.agent === 'orbit' ? name : c.name}</b>
                  <small>{t(`agent.${c.agent}.role`)}</small>
                </span>
                {c.agent === agent && <span aria-hidden>✓</span>}
              </button>
            ))}
            <a href="/bridge?view=crew">{t('crewchat.rename')}</a>
          </div>
        )}
      </header>

      <div className="chat-compose">
        {!busy && !holding && !draft && chips.length > 0 && (
          <div className="chat-chips" data-noswipe>
            {chips.map((c) => <button key={c} className="chat-chip" onClick={() => send(c)}>{c}</button>)}
          </div>
        )}
        {holding && <div className="chat-holding" role="status"><span className="wv" aria-hidden><i /><i /><i /><i /><i /></span>{t('chats.listening')}</div>}
        <div className="chat-row">
          <form onSubmit={(e) => { e.preventDefault(); send(draft); }}>
            <button type="button" className="chat-cam" onClick={() => setScan(true)} aria-label={t('chats.snap')}>
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 8h3l2-2.5h6L17 8h3v11H4zM12 10.5a3 3 0 1 0 0 6 3 3 0 1 0 0-6" /></svg>
            </button>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t('crewchat.placeholder', { name })} aria-label={t('crewchat.placeholder', { name })} maxLength={1000} />
          </form>
          {busy ? (
            <span className="chat-send" aria-label={t('crewchat.thinking')}><span className="think-dot" /></span>
          ) : draft.trim() && !holding ? (
            <button className="chat-send" aria-label={t('cmd.send')} onClick={() => send(draft)}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 19V5M6 11l6-6 6 6" /></svg>
            </button>
          ) : (
            <button
              type="button"
              className={`chat-mic ${holding ? 'on' : ''}`}
              aria-label={t('chats.hold')}
              onPointerDown={micDown}
              onPointerUp={micUp}
              onPointerLeave={micUp}
              onPointerCancel={micUp}
              onClick={() => { if (!voice.supported) setCalling(true); }}
              disabled={voice.state === 'transcribing'}
            >
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M12 3.5a3 3 0 0 0-3 3V12a3 3 0 0 0 6 0V6.5a3 3 0 0 0-3-3ZM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" /></svg>
            </button>
          )}
        </div>
      </div>
      {scan && (
        <div className="khata-sheet" role="dialog" aria-modal="true" aria-label={t('khata.scan.title')} onClick={(e) => e.target === e.currentTarget && setScan(false)}>
          <ScanBill onDone={(m) => { setScan(false); if (m) router.push(`/bridge?view=money&month=${m}`); }} currency={data?.business.currency} />
        </div>
      )}

      {calling && <CallScreen agent={current.agent} name={name} moon={moon} ownerPhone={me?.user.phone ?? null} onEnd={endCall} />}
    </main>
  );
}
