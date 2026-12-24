'use client';

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useI18n } from '@/lib/i18n';
import { useVoiceInput } from '@/lib/voice';
import { Ic } from './Ui';

/**
 * A conversation: head, messages that scroll, and the reply box under them. The box
 * has its own row, so it never sits on top of a message. Fills a phone's screen;
 * on a laptop it is the glass pane beside the list. `at` changes when there is something new to show.
 */
export function Convo({ head, foot, at, children, ...r }: { head: ReactNode; foot?: ReactNode; at?: unknown; children: ReactNode; 'data-testid'?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const low = useRef(true);
  // Stay at the newest message as text, photos or the keyboard change the height, unless they scrolled up to read.
  useLayoutEffect(() => {
    const el = box.current!;
    const down = () => { if (low.current) el.scrollTop = el.scrollHeight; };
    const o = new ResizeObserver(down);
    o.observe(el);
    o.observe(inner.current!);
    down();
    return () => o.disconnect();
  }, []);
  useLayoutEffect(() => {
    low.current = true;
    box.current!.scrollTop = box.current!.scrollHeight;
  }, [at]);
  return (
    <section className="u-convo" {...r}>
      <div className="u-convo-head">{head}</div>
      <div className="u-convo-box" ref={box} onScroll={(e) => { const el = e.currentTarget; low.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
        <div className="u-convo-in" ref={inner}>{children}</div>
      </div>
      {foot && <div className="u-convo-foot">{foot}</div>}
    </section>
  );
}

/** Write or speak a message. Empty: the round button is a microphone (hold to talk). With words: it sends. */
export function Composer({ value, onChange, onSend, label, placeholder, busy, lang, sendVoice, onNoVoice, onPhoto, photoLabel, onListening, testId }: {
  value: string; onChange: (v: string) => void; onSend: (v: string) => void; label: string; placeholder?: string; busy?: boolean; lang: string;
  /** Send what was said as soon as they let go (otherwise it waits in the box). */
  sendVoice?: boolean; onNoVoice?: () => void; onPhoto?: () => void; photoLabel?: string; onListening?: (on: boolean) => void; testId?: string;
}) {
  const { t } = useI18n();
  const heard = useRef('');
  const voice = useVoiceInput(lang, (v) => { heard.current = v; onChange(v); });
  const holding = voice.state === 'listening';
  const down = (e: React.PointerEvent) => { e.preventDefault(); heard.current = ''; voice.start(); onListening?.(true); };
  const up = () => {
    if (voice.state === 'idle') return;
    voice.stop();
    onListening?.(false);
    if (sendVoice) setTimeout(() => { if (heard.current.trim()) onSend(heard.current); }, 350);
  };
  const send = value.trim() && !holding;
  return (
    <form className="u-comp" onSubmit={(e) => { e.preventDefault(); if (value.trim() && !busy) onSend(value); }}>
      <div className={`u-comp-in ${onPhoto ? 'cam' : ''}`}>
        {onPhoto && <button type="button" onClick={onPhoto} aria-label={photoLabel}><Ic n="cam" size={22} /></button>}
        <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={holding ? t('cmd.listening') : voice.state === 'transcribing' ? t('voice.transcribing') : placeholder ?? label} aria-label={label} data-testid={testId && `${testId}-input`} maxLength={2000} enterKeyHint="send" />
      </div>
      {send || busy ? (
        <button type="submit" className="u-go" disabled={busy || !value.trim()} aria-label={t('cmd.send')} data-testid={testId && `${testId}-go`}>{busy ? <span className="think-dot" /> : <Ic n="send" size={22} w={2.2} />}</button>
      ) : (
        <button type="button" className={`u-go mic ${holding ? 'on' : ''}`} aria-label={t('chats.hold')} title={voice.supported ? t('cmd.hold') : t('cmd.no_voice')} disabled={voice.state === 'transcribing' || (!voice.supported && !onNoVoice)}
          onPointerDown={down} onPointerUp={up} onPointerLeave={up} onPointerCancel={up} onClick={() => { if (!voice.supported) onNoVoice?.(); }}><Ic n="mic" size={23} /></button>
      )}
    </form>
  );
}
