'use client';

import { useEffect, useRef, useState } from 'react';
import type { Sentence } from '@orbit/shared';
import { api, apiStream, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useVoiceInput } from '@/lib/voice';
import type { BuddyMood } from './OrbitBuddy';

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
    setCaption(text);
    turns.current.push({ role: 'owner', text });
    let reply = '';
    try {
      await apiStream('/bridge/commands', { text, history: turns.current.slice(-11, -1), language: live.current.lang, agent, spoken: true }, (e) => {
        if (e.type === 'step') setCaption(ts(e.label as Sentence));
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
    setCaption(text);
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

  const mood: BuddyMood = phase === 'speak' ? 'talk' : phase === 'think' ? 'think' : phase === 'listen' ? 'listen' : 'idle';
  const stateLabel = muted ? t('crewchat.call.muted') : phase === 'listen' ? t('crewchat.call.listening') : phase === 'think' ? t('crewchat.call.thinking') : phase === 'speak' ? name : SR ? t('crewchat.call.connecting') : t('crewchat.call.hold_hint');
  const glow = phase === 'speak' || phase === 'think' ? `radial-gradient(circle, ${moon}2e, transparent 60%)` : 'radial-gradient(circle, rgba(10,100,255,.12), transparent 60%)';
  const mm = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <div className="call" role="dialog" aria-label={t('crewchat.call.title', { name })} data-testid="call-screen">
      <div className="call-glow" style={{ background: glow }} aria-hidden />
      <div className="call-top">
        <span className="call-pill"><i style={{ width: 9, height: 9, borderRadius: '50%', background: moon, boxShadow: `0 0 10px ${moon}` }} />{name}</span>
        <button className="call-pill" style={{ cursor: 'pointer' }} aria-label={t('crewchat.call.language')} onClick={() => setLang(CALL_LANGS[(CALL_LANGS.indexOf(lang as any) + 1) % CALL_LANGS.length])}>
          {LANG_LABEL[lang]} ⌄
        </button>
      </div>
      <div className="call-mid">
        {/* A glass orb in the agent's colour: breathes while listening, swirls while thinking, swells while speaking. */}
        <div className={`call-orb ${mood}`} role="img" aria-label={`${name}: ${stateLabel}`} style={{ ['--moon' as any]: moon }}>
          <i /><i /><i /><span />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }} aria-live="polite">
          <span className="call-state" style={{ color: phase === 'speak' || phase === 'listen' ? moon : '#6C6C74' }}>{stateLabel}</span>
          <p className="call-cap">{caption}</p>
          <span className="call-time">{mm}</span>
        </div>
        {!SR && (
          <button className="call-hold" onPointerDown={hold.start} onPointerUp={hold.stop} onPointerLeave={hold.stop} disabled={!hold.supported || phase === 'think' || phase === 'speak' || hold.state === 'transcribing'}>
            {hold.state === 'listening' ? t('cmd.listening') : hold.state === 'transcribing' ? t('voice.transcribing') : t('cmd.hold')}
          </button>
        )}
        {ring?.ok && <button className="call-ring" onClick={ringMe}>{t('crewchat.call.ring_me', { name: ring.vox })}</button>}
        {note && <span className="call-note" role="status">{note}</span>}
      </div>
      <div className="call-foot">
        {SR && (
          <button className={`call-b ${muted ? 'on' : ''}`} onClick={toggleMute} aria-label={muted ? t('crewchat.call.unmute') : t('crewchat.call.mute')} aria-pressed={muted}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />{muted && <path d="M4 4l16 16" />}</svg>
          </button>
        )}
        <button className="call-b" onClick={end} aria-label={t('crewchat.call.type_instead')}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><rect x="3" y="6" width="18" height="12" rx="2" /><path d="M7 10h.01M11 10h.01M15 10h.01M8 14h8" /></svg>
        </button>
        <button className="call-b end" onClick={end} aria-label={t('crewchat.call.end')}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
    </div>
  );
}
