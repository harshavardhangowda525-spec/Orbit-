'use client';

import { useEffect, useRef, useState } from 'react';
import type { Sentence } from '@orbit/shared';
import { api, apiStream, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useVoiceInput } from '@/lib/voice';

const SPEECH_LANG: Record<string, string> = { en: 'en-IN', hi: 'hi-IN', kn: 'kn-IN' };
const CALL_LANGS = ['en', 'hi', 'kn'] as const;
const LANG_LABEL: Record<string, string> = { en: 'English', hi: 'हिंदी', kn: 'ಕನ್ನಡ' };

export interface CallTurn { role: 'owner' | 'orbit'; text: string }
export interface CallSummary { seconds: number; turns: CallTurn[] }
type Phase = 'listen' | 'think' | 'speak' | 'idle';

/**
 * Talk to a Crew member inside the app, like a phone call: they listen, think,
 * and answer out loud, hands-free. Browsers without speech recognition get a
 * hold-to-talk button instead. "Call my phone" has Vox ring the owner from the
 * business's Orbit number (when a phone line is connected).
 */
export function CallScreen({ agent, name, moon, ownerPhone, onEnd }: { agent: string; name: string; moon: string; ownerPhone: string | null; onEnd: (s: CallSummary) => void }) {
  const { t, ts, lang: appLang } = useI18n();
  const [lang, setLang] = useState<string>(CALL_LANGS.includes(appLang as any) ? appLang : 'en');
  const [phase, setPhase] = useState<Phase>('idle');
  const [caption, setCaption] = useState('');
  const [lines, setLines] = useState<{ who: 'me' | 'bot'; t: string }[]>([]);
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const [ring, setRing] = useState<{ ok: boolean; vox: string } | null>(null);
  const turns = useRef<CallTurn[]>([]);
  const live = useRef({ ended: false, muted: false, lang });
  const rec = useRef<any>(null);
  live.current.muted = muted;
  live.current.lang = lang;

  const SR = typeof window !== 'undefined' ? (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition : null;
  const hold = useVoiceInput(lang, (text, final) => {
    setCaption(text);
    if (final && text.trim()) ask(text.trim());
  });

  // Can Vox ring the owner's own phone from the Orbit number?
  useEffect(() => {
    if (!ownerPhone) return;
    api<any>('/voice').then((v) => setRing({ ok: !!(v.speechReady && v.onPlan && v.vox?.enabled && v.exotel?.outbound), vox: v.vox?.name ?? 'Vox' })).catch(() => undefined);
  }, [ownerPhone]);

  useEffect(() => {
    const id = setInterval(() => setSeconds((s) => s + 1), 1000);
    if (SR) listen();
    else setPhase('idle');
    return () => {
      clearInterval(id);
      live.current.ended = true;
      try { rec.current?.abort(); } catch { /* already stopped */ }
      window.speechSynthesis?.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function listen() {
    if (!SR || live.current.ended || live.current.muted) return;
    let heard = '';
    const r = new SR();
    r.lang = SPEECH_LANG[live.current.lang] ?? 'en-IN';
    r.interimResults = true;
    r.continuous = false;
    r.onresult = (e: any) => {
      heard = Array.from(e.results).map((x: any) => x[0].transcript).join(' ');
      setCaption(heard);
    };
    r.onerror = (e: any) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        live.current.muted = true;
        setMuted(true);
        setNote(t('voice.no_mic'));
      }
    };
    r.onend = () => {
      if (live.current.ended) return;
      if (heard.trim()) ask(heard.trim());
      else setTimeout(listen, 200);
    };
    rec.current = r;
    setPhase('listen');
    setCaption('');
    try { r.start(); } catch { /* starting twice */ }
  }

  async function ask(text: string) {
    setPhase('think');
    setCaption('');
    setLines((l) => [...l, { who: 'me' as const, t: text }].slice(-2));
    turns.current.push({ role: 'owner', text });
    let reply = '';
    try {
      await apiStream('/bridge/commands', { text, history: turns.current.slice(-11, -1), language: live.current.lang, agent, spoken: true }, (e) => {
        if (e.type === 'step') setCaption(ts(e.label as Sentence)); // shown as the status while thinking
        else if (e.type === 'reply') reply = e.text;
        else if (e.type === 'error') reply = ts(e.message as Sentence);
      });
    } catch (e) {
      reply = (e as ApiError).message;
    }
    if (live.current.ended) return;
    if (reply) turns.current.push({ role: 'orbit', text: reply });
    speak(reply || t('assistant.failed'));
  }

  function speak(text: string) {
    setPhase('speak');
    setCaption('');
    setLines((l) => [...l, { who: 'bot' as const, t: text }].slice(-2));
    const next = () => {
      if (live.current.ended) return;
      if (SR) listen();
      else setPhase('idle');
    };
    const synth = window.speechSynthesis;
    if (!synth) return void setTimeout(next, Math.min(9000, 1200 + text.length * 55));
    const u = new SpeechSynthesisUtterance(text);
    u.lang = SPEECH_LANG[live.current.lang] ?? 'en-IN';
    const voice = synth.getVoices().find((v) => v.lang.replace('_', '-').toLowerCase() === u.lang.toLowerCase());
    if (voice) u.voice = voice;
    u.onend = next;
    u.onerror = next;
    synth.cancel();
    synth.speak(u);
  }

  function toggleMute() {
    const m = !muted;
    setMuted(m);
    live.current.muted = m;
    if (m) {
      try { rec.current?.abort(); } catch { /* fine */ }
      setPhase('idle');
    } else if (phase !== 'think' && phase !== 'speak') listen();
  }

  function end() {
    live.current.ended = true;
    try { rec.current?.abort(); } catch { /* fine */ }
    window.speechSynthesis?.cancel();
    onEnd({ seconds, turns: turns.current });
  }

  async function ringMe() {
    try {
      await api('/voice/test-call', { method: 'POST', body: { phone: ownerPhone } });
      setNote(t('crewchat.call.ringing', { name: ring?.vox ?? 'Vox' }));
    } catch (e) {
      setNote((e as ApiError).message);
    }
  }

  const mm = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  const label = phase === 'listen' ? t('crewchat.call.listening') : phase === 'think' ? `${t('crewchat.call.thinking')}…` : phase === 'speak' ? t('crewchat.call.speaking') : SR ? `${t('crewchat.call.connecting')}…` : t('crewchat.call.hold_hint');
  const status = !SR || phase !== 'idle' || muted ? `${mm} · ${muted ? t('crewchat.call.muted_short') : label}` : label;
  const isLive = phase === 'listen' || phase === 'speak';
  const speed = phase === 'think' ? 2 : phase === 'speak' ? 3.5 : 7;
  // The live words being heard show as the owner's bubble until they are sent.
  const shown = phase === 'listen' && caption ? [...lines, { who: 'me' as const, t: caption }].slice(-2) : lines;

  return (
    <div className="call" role="dialog" aria-label={t('crewchat.call.title', { name })} data-testid="call-screen" style={{ ['--moon' as any]: moon }}>
      <i className="call-blob b1" aria-hidden /><i className="call-blob b2" aria-hidden />
      <div className="call-top">
        <div className="call-status" data-testid="call-status">{status}</div>
        <div className="call-name">{name}</div>
        <div className="call-role">
          {t(`agent.${agent}.role`)} ·{' '}
          <button className="call-lang" aria-label={t('crewchat.call.language')} onClick={() => setLang(CALL_LANGS[(CALL_LANGS.indexOf(lang as any) + 1) % CALL_LANGS.length])}>{LANG_LABEL[lang]}</button>
        </div>
      </div>
      <div className="call-orbw" style={{ transform: `scale(${phase === 'speak' ? 1.06 : phase === 'think' ? 0.94 : 1})` }} role="img" aria-label={`${name}: ${label}`}>
        <div className="call-halo" aria-hidden style={{ transform: `scale(${isLive ? 1.12 : 0.9})`, opacity: isLive ? 1 : 0 }} />
        <div className="call-orb" aria-hidden>
          {[0, 1, 2].map((i) => <i key={i} style={{ animationDuration: `${speed}s` }} />)}
          <span />
        </div>
      </div>
      <div className="call-wave" aria-hidden style={{ opacity: isLive && !muted ? 1 : 0.15 }}>
        {[10, 18, 28, 22, 34, 26, 36, 24, 30, 20, 14, 8].map((h, i) => (
          <i key={i} style={{ height: h, background: phase === 'speak' ? '#0A64FF' : '#1E9E5A', animationDelay: `${(i * 97) % 600}ms` }} />
        ))}
      </div>
      <div className="call-lines" aria-live="polite">
        {phase === 'think' && caption && <span className="call-step">{caption}</span>}
        {shown.map((l, i) => <div key={`${shown.length - i}-${l.t}`} className={`call-line ${l.who}`}>{l.t}</div>)}
        {!SR && (
          <button className="call-hold" onPointerDown={hold.start} onPointerUp={hold.stop} onPointerLeave={hold.stop} disabled={!hold.supported || phase === 'think' || phase === 'speak' || hold.state === 'transcribing'}>
            {hold.state === 'listening' ? t('cmd.listening') : hold.state === 'transcribing' ? t('voice.transcribing') : t('cmd.hold')}
          </button>
        )}
        {ring?.ok && <button className="call-ring" onClick={ringMe}>{t('crewchat.call.ring_me', { name: ring.vox })}</button>}
        {note && <span className="call-note" role="status">{note}</span>}
      </div>
      <div className="call-foot">
        <div className="call-ctl">
          <button className={`call-b ${muted ? 'on' : ''}`} onClick={toggleMute} disabled={!SR} aria-label={muted ? t('crewchat.call.unmute') : t('crewchat.call.mute')} aria-pressed={muted}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M12 3.5a3 3 0 0 0-3 3V12a3 3 0 0 0 6 0V6.5a3 3 0 0 0-3-3ZM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" />{muted && <path d="M4 4l16 16" />}</svg>
          </button>
          <span aria-hidden>{muted ? t('crewchat.call.unmute') : t('crewchat.call.mute')}</span>
        </div>
        <div className="call-ctl">
          <button className="call-b end" onClick={end} aria-label={t('crewchat.call.end')}>
            <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M12 9c-3.6 0-7 1.2-9 3.2-.4.4-.4 1 0 1.4l2 2c.4.4 1 .4 1.4.1l2.3-1.6c.3-.2.4-.5.4-.8V11c1-.3 1.9-.4 2.9-.4s1.9.1 2.9.4v2.3c0 .3.1.6.4.8l2.3 1.6c.4.3 1 .3 1.4-.1l2-2c.4-.4.4-1 0-1.4C19 10.2 15.6 9 12 9z" /></svg>
          </button>
          <span aria-hidden>{t('crewchat.call.end_short')}</span>
        </div>
        <div className="call-ctl">
          <button className="call-b" onClick={end} aria-label={t('crewchat.call.type_instead')}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="3" y="6" width="18" height="12" rx="2.5" /><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8" /></svg>
          </button>
          <span aria-hidden>{t('crewchat.call.type_instead')}</span>
        </div>
      </div>
    </div>
  );
}
