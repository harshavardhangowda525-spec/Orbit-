'use client';

import { DecodeText } from '@/components/motion/Kit';
import './chat.css';
import { createPortal } from 'react-dom';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { Sentence } from '@orbit/shared';
import { api, apiStream, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { usePhone } from '@/lib/use-phone';
import { AppPage } from '@/components/ui/AppPage';
import { Composer, Convo } from '@/components/ui/Convo';
import { Bubble, ThreadHead, TopHead } from '@/components/ui/Head';
import { Agent, agentColor, Btn, Page, Quote, Round, Sheet, Two } from '@/components/ui/Ui';
import type { BridgeData } from '@/lib/bridge-types';
import { CallScreen, type CallSummary, type CallTurn } from '@/components/chat/CallScreen';
import { ChatsList } from '@/components/chat/ChatsList';
import { ScanBill } from '@/components/khata/ScanBill';
import type { Decision } from '@/components/bridge/NeedsYou';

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
 * the blue ring follows the finger and settles on whoever you let go on.
 */
function CrewStrip({ crew, agent, disabled, onPick }: { crew: { agent: string; name: string }[]; agent: string; disabled: boolean; onPick: (a: string) => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const press = useRef<{ x0: number; moved: boolean; pos: number } | null>(null);
  const dragged = useRef(false);
  const [drag, setDrag] = useState<{ pos: number } | null>(null);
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
      p.pos = pos;
      setDrag({ pos });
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
      className={`ch-strip ${drag ? 'dragging' : ''}`}
      role="tablist"
      aria-label={t('crewchat.chat_with')}
      data-noswipe
      style={{ ['--n' as any]: n }}
      onPointerDown={(e) => {
        if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
        press.current = { x0: e.clientX, moved: false, pos: at };
      }}
    >
      <span className="ring" aria-hidden style={{ transform: `translateX(${pos * 100}%)` }} />
      {crew.map((c) => (
        <button key={c.agent} role="tab" aria-selected={c.agent === agent} disabled={disabled && c.agent !== agent} onClick={() => !dragged.current && onPick(c.agent)} data-agent={c.agent}>
          <Agent agent={c.agent} size={36} /><span>{c.name}</span>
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

/** /chat lists your Crew; /chat?agent=aria opens the conversation with Aria. A laptop shows both, side by side. */
function ChatRoute() {
  const agent = useSearchParams().get('agent');
  const phone = usePhone();
  const { t } = useI18n();
  const { business, me } = useSession();
  const bizId = business?.id ?? me?.impersonation?.businessId ?? null;
  const [data, setData] = useState<BridgeData | null>(null);
  const reload = useCallback(() => (bizId ? api<BridgeData>('/bridge').then(setData).catch(() => undefined) : Promise.resolve()), [bizId]);
  useEffect(() => { void reload(); }, [reload]);
  const owner = data?.owner.firstName ?? me?.user.name ?? null;
  const convo = (a: string) => <Conversation initialAgent={a} data={data} bizId={bizId} reloadData={reload} phone={phone} />;
  const nav = { active: 'chat' as const, badges: { inbox: data?.pulse.numbers.peopleWaiting ?? 0, chat: data?.pulse.numbers.needYou ?? 0 }, whiteLabel: !!data?.experience?.plan.whiteLabel };
  if (phone && agent) return <AppPage {...nav} noDock noAsk testId="chat-page">{convo(agent)}</AppPage>;
  const list = <ChatsList data={data} bizId={bizId} selected={phone ? null : agent ?? 'aria'} />;
  return (
    <AppPage {...nav} testId={phone ? undefined : 'chat-page'}>
      <Page data-testid="chats"><TopHead title={t('nav.chat')} owner={owner} />{phone ? list : <div className="u-panes"><div className="u-col">{list}</div>{convo(agent ?? 'aria')}</div>}</Page>
    </AppPage>
  );
}

function Conversation({ initialAgent, data, bizId, reloadData, phone }: { initialAgent: string; data: BridgeData | null; bizId: string | null; reloadData: () => Promise<unknown>; phone: boolean }) {
  const { t, ts, lang } = useI18n();
  const params = useSearchParams();
  const { me } = useSession();
  const router = useRouter();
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
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [calling, setCalling] = useState(params.get('call') === '1');
  const deliveredId = useRef<string | null>(null);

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
  const pickAgent = useCallback((a: string) => {
    if (busy) return;
    setAgent(a);
    window.history.replaceState(null, '', `/chat?agent=${a}`);
  }, [busy]);

  const send = useCallback(async (value: string) => {
    const q = value.trim();
    if (!q || busy) return;
    const meId = `m${Date.now()}`;
    const botId = `b${Date.now()}`;
    const started = Date.now();
    const history = msgs.filter((m) => (m.role === 'me' || m.role === 'bot') && !m.error && m.text).slice(-10).map((m) => ({ role: m.role === 'me' ? ('owner' as const) : ('orbit' as const), text: m.text.slice(0, 4000) }));
    setDraft('');
    setBusy(true);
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

  const [role] = t(`agent.${current.agent}.role`).split(/\s+—\s+/);
  const callBtn = <Round n="phone" label={t('crewchat.call.title', { name })} onClick={() => setCalling(true)} data-testid="chat-call" />;
  return (
    <>
      <Convo
        at={`${agent}${msgs.length}${cards.length}`}
        head={
          <div>
            <ThreadHead back={phone ? '/chat' : undefined} lead={<Agent agent={current.agent} />} title={name} sub={phone ? role : `${role}, ${t(`agent.${current.agent}.job`).toLowerCase()}`} end={callBtn} />
            {phone && <CrewStrip crew={crew.map((c) => ({ agent: c.agent, name: c.agent === 'orbit' ? orbitName : c.name }))} agent={current.agent} disabled={busy} onPick={pickAgent} />}
          </div>
        }
        foot={
          <>
            {!busy && !draft && chips.length > 0 && <div className="ch-chips" data-noswipe>{chips.map((c) => <button key={c} type="button" onClick={() => send(c)}>{c}</button>)}</div>}
            <Composer value={draft} onChange={setDraft} onSend={send} sendVoice busy={busy} lang={lang} label={t('crewchat.placeholder', { name })} onNoVoice={() => setCalling(true)} onPhoto={() => setScan(true)} photoLabel={t('chats.snap')} />
          </>
        }
      >
        <div className="u-msgs" aria-live="polite">
          <div className="u-day">{t('chats.today_at', { time: startedAt })}</div>
          {!msgs.length && <Bubble data-testid="chat-hello">{t('chats.hello', { owner: owner || '', name, role: t(`agent.${current.agent}.job`).toLowerCase() }).replace(/^(Hi|नमस्ते|ನಮಸ್ಕಾರ) !/, '$1!')}</Bubble>}
          {msgs.map((m) => {
            if (m.role === 'me') return <Bubble key={m.id} mine meta={m.id === lastMe?.id && (deliveredId.current === m.id || !busy) ? t('crewchat.delivered') : undefined}>{m.text}</Bubble>;
            if (m.role === 'call') {
              const last = [...(m.turns ?? [])].reverse();
              const ask = last.find((x) => x.role === 'owner');
              const ans = last.find((x) => x.role === 'orbit');
              return (
                <Bubble key={m.id}>
                  <div className="ch-call"><span><b>{t('crewchat.call.ended')}</b> {Math.floor((m.seconds ?? 0) / 60)}:{String((m.seconds ?? 0) % 60).padStart(2, '0')}</span><button type="button" className="u-link" onClick={() => setCalling(true)}>{t('crewchat.call.again')}</button></div>
                  {ask ? `“${ask.text}”${ans ? `\n${ans.text}` : ''}` : t('crewchat.call.no_words')}
                </Bubble>
              );
            }
            const long = !m.pending && m.text.length > LONG;
            const animate = revealing === m.id;
            const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));
            const body = m.pending ? (
              <div className="think" role="status">
                <div className="think-row"><span className="think-dot" aria-hidden />{t('crewchat.thinking')}</div>
                {!!m.steps?.length && <small><DecodeText key={m.steps.length} text={ts(m.steps[m.steps.length - 1])} /></small>}
              </div>
            ) : (
              <>
                {!!m.steps?.length && <button type="button" className="ch-thought" onClick={() => toggle(`s${m.id}`)}>{open[`s${m.id}`] ? t('crewchat.hide_steps') : t('crewchat.thought_for', { s: Math.max(1, Math.round((m.ms ?? 1000) / 1000)) })}</button>}
                {open[`s${m.id}`] && <ul className="ch-steps">{m.steps!.map((s, i) => <li key={i}>{ts(s)}</li>)}</ul>}
                <Reveal text={m.text} animate={animate} onDone={() => setRevealing(null)} />
              </>
            );
            return (
              <div key={m.id} style={{ display: 'contents' }}>
                {m.error ? <p className="u-err" style={{ alignSelf: 'flex-start' }}>{m.text}</p> : <Bubble>{long && !animate ? <div className={`ch-clip ${open[m.id] ? 'open' : ''}`}>{body}</div> : body}</Bubble>}
                {!m.pending && !m.error && !animate && (
                  <div className="ch-acts">
                    {long && <button type="button" className="go" onClick={() => toggle(m.id)}>{open[m.id] ? t('crewchat.show_less') : t('crewchat.show_more')}</button>}
                    {(m.opens ?? []).map((o, i) => <button key={i} type="button" className="go" onClick={() => goTo(o)}>{t('crewchat.open', { screen: screenName(o.screen) })}</button>)}
                    <button type="button" onClick={() => navigator.clipboard?.writeText(m.text)}>{t('crewchat.copy')}</button>
                    <button type="button" onClick={() => readAloud(m.text)}>{t('crewchat.read_aloud')}</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {cards.map((c) => {
          const preview = c.context?.suggestedReply ?? c.context?.draft ?? c.context?.sample ?? null;
          return (
            <div key={c.id} className="u-card pad u-ask-card" data-card-type={c.type} data-testid="chat-card">
              <div className="mn-why"><Agent agent={c.agent} size={26} /><span>{ts(c.title)}</span></div>
              {preview && <Quote>{preview}</Quote>}
              {decided[c.id] ? <p className="u-okmsg" role="status">{decided[c.id]}</p> : <Two>{c.options.map((o) => <Btn key={o.key} small kind={o.style === 'primary' ? 'main' : 'soft'} disabled={deciding === c.id} onClick={() => decide(c, o.key, t(o.label))}>{t(o.label)}</Btn>)}</Two>}
            </div>
          );
        })}
      </Convo>
      {scan && <Sheet title={t('khata.scan.title')} onClose={() => setScan(false)}><ScanBill onDone={(m) => { setScan(false); if (m) router.push(`/bridge?view=money&month=${m}`); }} currency={data?.business.currency} /></Sheet>}
      {calling && createPortal(<CallScreen agent={current.agent} name={name} moon={agentColor(current.agent)} ownerPhone={me?.user.phone ?? null} onEnd={endCall} />, document.body)}
    </>
  );
}
