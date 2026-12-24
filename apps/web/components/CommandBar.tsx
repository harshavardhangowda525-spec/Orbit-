'use client';

import { DecodeText } from '@/components/motion/Kit';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Sentence } from '@orbit/shared';
import { apiStream, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useCycle } from '@/lib/motion';
import { useVoiceInput } from '@/lib/voice';
import { TeachCard } from './teach/TeachCard';
import { Ic, Row } from './ui/Ui';
import './command-bar.css';

export type OrbitScreen = 'today' | 'crew' | 'people' | 'money' | 'powers' | 'details' | 'inbox' | 'conversation';
type Turn = { role: 'owner' | 'orbit'; text: string };

/**
 * One conversation shared by every Command Bar on the page, so when Orbit opens
 * another screen (and that screen's bar mounts), the answer keeps arriving there.
 */
type ChatState = { asked: string | null; steps: Sentence[]; reply: string | null; error: Sentence | string | null; busy: boolean; teachId: string | null };
let chat: ChatState = { asked: null, steps: [], reply: null, error: null, busy: false, teachId: null };
let history: Turn[] = [];
const listeners = new Set<() => void>();
const setChat = (patch: Partial<ChatState> | ((c: ChatState) => Partial<ChatState>)) => {
  chat = { ...chat, ...(typeof patch === 'function' ? patch(chat) : patch) };
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const useChat = () => useSyncExternalStore(subscribe, () => chat, () => chat);

/**
 * On a phone, Ask Orbit is a sheet opened by the round mic button; on a laptop it is
 * a field that is always in the page header, with the answer under it.
 */
let askOpen = false;
const askSubs = new Set<() => void>();
const setAsk = (v: boolean) => { askOpen = v; askSubs.forEach((f) => f()); };
export const openAsk = () => setAsk(true);
export const closeAsk = () => setAsk(false);
export const toggleAsk = () => setAsk(!askOpen);
export const useAskOpen = () => useSyncExternalStore((f) => { askSubs.add(f); return () => void askSubs.delete(f); }, () => askOpen, () => false);

/** Put text in Ask Orbit for the owner to edit (e.g. "Edit and send again" after Undo). */
const prefills = new Set<(text: string) => void>();
export function prefillCommand(text: string) {
  setAsk(true);
  prefills.forEach((f) => f(text));
}

/**
 * Ask Orbit anything. The answer comes from the business's AI model; each step
 * ("Checking the schedule", "Opening People") shows as it happens, and screens open
 * in front of the owner. If the owner has left the page, nothing jumps around: the
 * work still finishes on the server and appears in the Feed.
 * Placeholder hints cycle every 2.6s while the bar is idle; hold the mic to speak.
 */
export function CommandBar({ suggestions, onDone, onOpen, running = true, whiteLabel = false }: { suggestions: string[]; onDone: () => void; onOpen?: (screen: OrbitScreen, id?: string) => void; running?: boolean; whiteLabel?: boolean }) {
  const { t, ts, lang } = useI18n();
  const [text, setText] = useState('');
  const { asked, steps, reply, error, busy, teachId } = useChat();
  // Hold to talk: the browser's speech recognition, or a recording Orbit writes down.
  const voice = useVoiceInput(lang, (v) => setText(v));
  const listening = voice.state !== 'idle';
  const hints = [whiteLabel ? 'exp.ask_team' : 'cmd.placeholder', ...suggestions.map((s) => `@${s}`)];
  // Hints rotate only while the bar is idle: never while it is focused or holds text.
  const [focused, setFocused] = useState(false);
  const i = useCycle(hints.length, 2600, running && !text && !focused);
  const hint = hints[i].startsWith('@') ? t('cmd.try', { example: t(hints[i].slice(1)) }) : t(hints[i]);
  useEffect(() => {
    const f = (v: string) => setText(v);
    prefills.add(f);
    return () => void prefills.delete(f);
  }, []);

  async function send(value: string) {
    const q = value.trim();
    if (!q || chat.busy) return;
    setChat({ asked: q, steps: [], reply: null, error: null, busy: true, teachId: null });
    setText('');
    try {
      await apiStream('/bridge/commands', { text: q, history: history.slice(-10), language: lang }, (e) => {
        if (e.type === 'step') setChat((c) => ({ steps: [...c.steps, e.label as Sentence] }));
        // Only move the screen while the owner is looking at it.
        else if (e.type === 'open' && document.visibilityState === 'visible') onOpen?.(e.screen, e.id);
        else if (e.type === 'teach') setChat({ teachId: e.id });
        else if (e.type === 'reply') {
          setChat({ reply: e.text });
          history = [...history, { role: 'owner' as const, text: q }, { role: 'orbit' as const, text: e.text }].slice(-12);
        } else if (e.type === 'error') setChat({ error: e.message as Sentence });
      });
      onDone();
    } catch (e) {
      setChat({ error: (e as ApiError).message });
    } finally {
      setChat({ busy: false });
    }
  }

  // Press "/" anywhere (outside a text field) to start typing to Orbit.
  const box = useRef<HTMLDivElement>(null);
  const open = useAskOpen();
  useEffect(() => {
    if (!open) return;
    // Focus the field as the sheet opens (not on laptops, where the bar is always there).
    if (window.matchMedia('(max-width: 1023px)').matches) setTimeout(() => box.current?.querySelector('input')?.focus(), 60);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setAsk(false);
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [open]);
  useEffect(() => () => setAsk(false), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.key !== '/' || e.metaKey || e.ctrlKey || e.altKey || el?.closest('input, textarea, select, [contenteditable="true"]')) return;
      e.preventDefault();
      setAsk(true);
      box.current?.querySelector('input')?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const clear = () => { setChat({ asked: null, reply: null, error: null, steps: [], teachId: null }); setAsk(false); };
  return (
    <>
    {open && <div className="u-ask-scrim" onClick={() => setAsk(false)} aria-hidden />}
    <div className={`u-ask ${open ? 'open' : ''}`} data-testid="command-bar" ref={box} data-noswipe>
      <div className="u-sheet-head u-ask-head">
        <h2>{t(whiteLabel ? 'ask.title_wl' : 'ask.title')}</h2>
        <button type="button" className="u-x" aria-label={t('common.close')} onClick={() => setAsk(false)}><Ic n="x" size={20} w={2.2} /></button>
      </div>
      {!asked && suggestions.length > 0 && (
        <div className="u-ask-ideas">
          {suggestions.slice(0, 3).map((s) => <Row key={s} plain t={t(s)} onClick={() => send(t(s))} />)}
        </div>
      )}
      {asked && (
        <div className="reply" role="status" aria-live="polite" data-testid="orbit-reply">
          <div className="grow">
            <div className="asked">{asked}</div>
            {steps.length > 0 && (
              <ul className="steps">
                {steps.map((s, i) => (
                  <li key={i} className={busy && i === steps.length - 1 ? 'now' : 'done'}><DecodeText text={ts(s)} /></li>
                ))}
              </ul>
            )}
            {busy && !steps.length && <div className="thinking">{t('assistant.thinking')}</div>}
            {reply && <div className="answer">{reply}</div>}
            {teachId && <TeachCard key={teachId} id={teachId} onDone={onDone} />}
            {error && <div className="answer">{typeof error === 'string' ? error : ts(error)}</div>}
          </div>
          <button type="button" className="u-ask-clear" aria-label={t('common.close')} onClick={clear}><Ic n="x" size={16} w={2.2} /></button>
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); send(text); }}>
        {/* One input for its whole life (never re-keyed), so typing is never interrupted. */}
        <input
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          aria-label={t('cmd.placeholder')}
          placeholder={voice.state === 'transcribing' ? t('voice.transcribing') : listening ? t('cmd.listening') : hint}
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={busy}
        />
        {!text && <kbd className="cmd-kbd" aria-hidden title={t('cmd.shortcut')}>/</kbd>}
        {text.trim() ? (
          <button className="u-go" disabled={busy} aria-label={t('cmd.send')}><Ic n="send" size={22} w={2.2} /></button>
        ) : (
          <button
            type="button"
            className={`u-go mic ${listening ? 'on' : ''}`}
            aria-label={t('cmd.hold')}
            onPointerDown={voice.start}
            onPointerUp={voice.stop}
            onPointerLeave={voice.stop}
            disabled={!voice.supported || voice.state === 'transcribing'}
            title={voice.supported ? t('cmd.hold') : t('cmd.no_voice')}
          >
            <Ic n="mic" size={22} />
          </button>
        )}
      </form>
    </div>
    </>
  );
}
