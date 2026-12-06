'use client';

import './chat.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import type { Sentence } from '@orbit/shared';
import { api, apiStream, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import type { BridgeData } from '@/lib/bridge-types';
import { OrbitBuddy, type BuddyMood } from '@/components/chat/OrbitBuddy';
import { CallScreen, type CallSummary, type CallTurn } from '@/components/chat/CallScreen';

/** Each Crew member's colour: the moon around the mascot and their dot. */
const COLOR: Record<string, string> = { orbit: '#A99BFF', aria: '#5EE0B5', nudge: '#FFC857', khata: '#7FD3F7', vox: '#FF9AC8', ledger: '#9DB8FF', spark: '#FF9A7A' };
const moonOf = (agent: string) => (agent === 'orbit' ? '#5EE0B5' : COLOR[agent] ?? '#5EE0B5');
const SUG_DOTS = ['#FF9A7A', '#5EE0B5', '#7FD3F7', '#FFC857'];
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
 * Chat with your Crew: one thread per Crew member, the Orbit mascot on top that
 * reacts to what is happening, replies that think (one pulsing dot) and then write
 * themselves out, and a call button for talking hands-free.
 */
export default function ChatPage() {
  const { t, ts, lang } = useI18n();
  const { business, me, loading } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!loading && !me) router.replace('/login');
  }, [loading, me, router]);
  const bizId = business?.id ?? me?.impersonation?.businessId ?? null;

  const [data, setData] = useState<BridgeData | null>(null);
  const [agent, setAgent] = useState('orbit');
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
    try {
      const last = localStorage.getItem(`orbit.chat.v1.${bizId}.agent`);
      if (last) setAgent(last);
    } catch { /* fine */ }
  }, [bizId]);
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
  const name = current.agent === 'orbit' ? (data?.experience?.plan.whiteLabel ? t('crewchat.assistant') : 'Orbit') : current.name;
  const moon = moonOf(current.agent);

  const happy = () => {
    setHappyUntil(Date.now() + 1300);
    setTimeout(() => tick((x) => x + 1), 1350);
  };
  const mood: BuddyMood = Date.now() < happyUntil ? 'happy' : busy ? 'think' : revealing ? 'talk' : draft.trim() ? 'listen' : 'idle';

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

  const lastMe = [...msgs].reverse().find((m) => m.role === 'me');
  const owner = data?.owner.firstName ?? me?.user.name?.split(' ')[0] ?? '';

  return (
    <main className="chat-page" data-testid="chat-page">
      <div className="chat-scroll">
        <div className="chat-list" aria-live="polite">
          {!msgs.length && (
            <div className="chat-empty">
              <h1>{owner ? t('crewchat.hello', { name: owner }) : t('crewchat.hello_plain')}</h1>
              {(data?.suggestions ?? []).map((s, i) => (
                <button key={s} className="chat-sug" style={{ animationDelay: `${0.1 + i * 0.07}s` }} onClick={() => send(t(s))}>
                  <i style={{ background: SUG_DOTS[i % SUG_DOTS.length] }} />{t(s)}
                </button>
              ))}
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
                {!!m.steps?.length && <small>{ts(m.steps[m.steps.length - 1])}</small>}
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
              <div key={m.id} style={{ display: 'contents' }}>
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
                    {(m.opens ?? []).map((o, i) => <button key={i} className="bub-open" onClick={() => goTo(o)}>{t('crewchat.open', { screen: screenName(o.screen) })}</button>)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="chat-fade" aria-hidden />
      <Link className="chat-round left" href="/bridge" aria-label={t('crewchat.home')}>
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M4 8h16M4 16h10" /></svg>
      </Link>
      <button className="chat-round right" onClick={() => setCalling(true)} aria-label={t('crewchat.call.title', { name })} data-testid="chat-call">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><path d="M6.6 10.8a15.1 15.1 0 0 0 6.6 6.6l2.2-2.2a1 1 0 0 1 1-.25 11.4 11.4 0 0 0 3.6.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.45.57 3.57a1 1 0 0 1-.25 1z" /></svg>
      </button>

      <div className="chat-top">
        <button className="buddy-btn" onClick={happy} aria-label={t('crewchat.say_hi', { name })}>
          <OrbitBuddy mood={mood} moon={moon} size={160} label={name} />
        </button>
        <button className="chat-name" onClick={() => setPicker(!picker)} aria-expanded={picker} aria-haspopup="menu">
          {name}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#A6A2C8" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M6 9l6 6 6-6" /></svg>
        </button>
        {picker && (
          <div className="chat-picker" role="menu">
            <span className="lbl">{t('crewchat.chat_with')}</span>
            {crew.map((c) => (
              <button key={c.agent} className="chat-pick" role="menuitem" onClick={() => { setAgent(c.agent); setPicker(false); }}>
                <i style={{ background: COLOR[c.agent] ?? '#A99BFF', boxShadow: `0 0 10px ${COLOR[c.agent] ?? '#A99BFF'}` }} />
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
      </div>

      <div className="chat-compose">
        <form onSubmit={(e) => { e.preventDefault(); send(draft); }}>
          <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={t('crewchat.placeholder', { name })} aria-label={t('crewchat.placeholder', { name })} maxLength={1000} />
          {busy ? (
            <span className="chat-send" aria-label={t('crewchat.thinking')}><span className="think-dot" /></span>
          ) : draft.trim() ? (
            <button className="chat-send" aria-label={t('cmd.send')}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 19V5M5 12l7-7 7 7" /></svg>
            </button>
          ) : (
            <button type="button" className="chat-ci" onClick={() => setCalling(true)} aria-label={t('crewchat.call.title', { name })}>
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
            </button>
          )}
        </form>
      </div>

      {calling && <CallScreen agent={current.agent} name={name} moon={moon} ownerPhone={me?.user.phone ?? null} onEnd={endCall} />}
    </main>
  );
}
