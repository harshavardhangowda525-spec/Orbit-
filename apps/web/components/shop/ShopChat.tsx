'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { translate } from '@orbit/shared';
import { apiUrl } from '@/lib/api';
import { useLive } from '@/lib/live';
import { Agent, Ic, Pill } from '@/components/ui/Ui';
import { Bubble, ThreadHead } from '@/components/ui/Head';
import { Over } from './Over';
import './shop.css';

interface Msg { id: string; from: 'you' | 'aria' | 'team'; body: string; at: string }

/** Customer chat with Aria. The visitor keeps a private token for their own conversation (stored on this device). */
export function ShopChat({ slug, businessName, lang, onClose, embed = false }: { slug: string; businessName: string; lang: string; onClose?: () => void; embed?: boolean }) {
  const t = (k: string, p: Record<string, string | number> = {}) => translate(lang, k, p);
  const [conv, setConv] = useState<{ id: string; token: string } | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [handledBy, setHandledBy] = useState<'aria' | 'human'>('aria');
  const [text, setText] = useState('');
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const key = `orbit.chat.${slug}`;

  const call = useCallback(async (path: string, init: RequestInit & { token?: string } = {}) => {
    const res = await fetch(`${apiUrl()}/public/businesses/${slug}/chat${path}`, {
      ...init,
      headers: { 'content-type': 'application/json', ...(init.token ? { 'x-visitor-token': init.token } : {}) },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data?.error?.message ?? t('chat.error')), { status: res.status });
    return data;
  }, [slug]);

  const start = useCallback(async () => {
    let saved: { id: string; token: string } | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    } catch {}
    if (saved) {
      try {
        const h = await call(`/${saved.id}/messages`, { token: saved.token });
        setConv(saved);
        setMessages(h.messages);
        setHandledBy(h.handledBy);
        return;
      } catch {}
    }
    const r = await call('', { method: 'POST', body: JSON.stringify({ language: navigator.language, channel: embed ? 'website_chat' : 'chat_link' }) });
    const c = { id: r.conversationId, token: r.visitorToken };
    try {
      localStorage.setItem(key, JSON.stringify(c));
    } catch {}
    setConv(c);
    setMessages(r.messages.map((m: any) => ({ id: m.id, from: 'aria', body: m.body, at: m.at })));
  }, [call, key, embed]);

  useEffect(() => {
    if (!conv) start().catch((e) => setError(e.message));
  }, [conv, start]);
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, waiting]);

  // Team replies arrive live.
  useLive(conv ? `visitor=${encodeURIComponent(conv.token)}&conversation=${conv.id}&slug=${slug}` : null, (e) => {
    if (e.type === 'message.new' && e.data?.message?.direction === 'out') {
      const m = e.data.message;
      setMessages((ms) => (ms.some((x) => x.id === m.id) ? ms : [...ms, { id: m.id, from: m.sender === 'aria' ? 'aria' : 'team', body: m.body, at: m.at }]));
    }
    if (e.type === 'conversation.updated' && e.data?.handledBy) setHandledBy(e.data.handledBy);
  });

  async function send(value: string) {
    if (!conv || !value.trim()) return;
    setText('');
    setError(null);
    const temp: Msg = { id: `tmp-${Date.now()}`, from: 'you', body: value.trim(), at: new Date().toISOString() };
    setMessages((ms) => [...ms, temp]);
    setWaiting(true);
    try {
      const r = await call(`/${conv.id}/messages`, { method: 'POST', body: JSON.stringify({ text: value.trim() }), token: conv.token });
      // Live replies can arrive before this response: merge, de-duplicate, keep time order.
      setMessages((ms) => {
        const rest = ms.filter((m) => m.id !== temp.id);
        return [...rest, ...r.messages.filter((m: Msg) => !rest.some((x) => x.id === m.id))].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());
      });
      setHandledBy(r.handledBy);
    } catch (e: any) {
      if (e.status === 401) {
        try { localStorage.removeItem(key); } catch {}
        setConv(null);
      }
      setError(e.message);
    } finally {
      setWaiting(false);
    }
  }

  return (
    <Over label={t('chat.title', { business: businessName })} testId="chat" embed={embed} onClose={() => onClose?.()} top={
      embed
        ? <header className="u-thread"><Agent agent="aria" size={40} /><div className="u-thread-tx"><h1>{businessName}</h1><div>{t('chat.replies_fast')}</div></div></header>
        : <ThreadHead onBack={onClose} lead={<Agent agent="aria" size={40} />} title={businessName} sub={handledBy === 'human' ? t('chat.team', { business: businessName }) : t('chat.replies_fast')} />
    } foot={
      <>
        {messages.length <= 1 && (
          <div className="sh-asks">
            {['book', 'prices', 'timings', 'human'].map((k) => <Pill key={k} disabled={!conv} onClick={() => send(t(`chat.say.${k}`))}>{t(`chat.chip.${k}`)}</Pill>)}
          </div>
        )}
        {error && <p className="u-err" role="alert" style={{ marginBottom: 10 }}>{error}</p>}
        <form className="u-comp" onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <span className="u-comp-in"><input placeholder={t('chat.placeholder')} aria-label={t('chat.placeholder')} value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} /></span>
          <button className="u-go" disabled={!text.trim() || waiting || !conv} aria-label={t('cmd.send')}><Ic n="send" size={22} w={2.2} /></button>
        </form>
      </>
    }>
      <div className="u-msgs" aria-live="polite">
        {handledBy === 'human' && <p className="u-okmsg">{t('chat.human_joined')}</p>}
        {messages.map((m) => <Bubble key={m.id} mine={m.from === 'you'} meta={m.from === 'team' ? t('chat.team', { business: businessName }) : undefined}>{m.body}</Bubble>)}
        {waiting && <Bubble><span className="sh-typing"><i /><i /><i /></span></Bubble>}
        <div ref={end} />
      </div>
    </Over>
  );
}
