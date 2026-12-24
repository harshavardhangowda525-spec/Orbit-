'use client';

import { useCallback, useEffect, useState } from 'react';
import { api, apiBlobUrl, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useLive, ownerLiveQuery } from '@/lib/live';
import { useSession } from '@/lib/session';
import type { Decision } from '@/components/bridge/NeedsYou';
import { Agent, Btn, Ic, Note, Person, Pill, Quote, Round, Two } from '@/components/ui/Ui';
import { Composer, Convo } from '@/components/ui/Convo';
import { Bubble, ThreadHead } from '@/components/ui/Head';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * One customer's conversation: their whole history across channels, who is replying
 * (Aria or you), the decision Aria is waiting on, and the reply box.
 */
export function Thread({ id, phone }: { id: string; phone: boolean }) {
  const { t, ts, money, lang } = useI18n();
  const { me } = useSession();
  const [data, setData] = useState<any>(null);
  const [asks, setAsks] = useState<Decision[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => Promise.all([
    api(`/inbox/${id}`).then((d) => { setData(d); }).catch((e) => setError((e as ApiError).message)),
    api<{ needsYou: Decision[] }>('/bridge').then((b) => setAsks(b.needsYou.filter((c) => c.context?.conversationId === id))).catch(() => undefined),
  ]), [id]);
  useEffect(() => { void load(); }, [load]);
  useLive(ownerLiveQuery(), (e) => (e.type === 'message.new' || e.type === 'conversation.updated') && void load());

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await load();
      return true;
    } catch (e) {
      setError((e as ApiError).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const act = (path: string, body?: object) => run(() => api(`/inbox/${id}/${path}`, { body: body ?? {} }));

  const handled = data?.conversation.handledBy as string | undefined;
  const aria = handled === 'aria';
  const c = data?.customer;
  const name = c?.name ?? t('details.visitor');
  const loc = lang === 'en' ? 'en-IN' : `${lang}-IN`;
  const clock = (iso: string) => new Date(iso).toLocaleTimeString(loc, { hour: 'numeric', minute: '2-digit' });
  const dayOf = (iso: string) => {
    const d = new Date(iso), now = new Date(), y = new Date(Date.now() - 864e5);
    if (d.toDateString() === now.toDateString()) return t('today.today');
    if (d.toDateString() === y.toDateString()) return t('today.yesterday');
    return d.toLocaleDateString(loc, { day: 'numeric', month: 'long' });
  };
  const status = aria ? t('inbox.aria_replying') : handled === `user:${me?.user.id}` ? t('inbox.you_replying') : t('inbox.team_replying');
  const swap = data && <Pill kind="main" disabled={busy} onClick={() => act(aria ? 'takeover' : 'handback')}>{t(aria ? 'inbox.take_over' : 'inbox.hand_back')}</Pill>;
  const sub = data && [cap(t(`channel.${data.conversation.channel}`)), c && t('inbox.visits', { count: c.visitCount }), c && !phone && c.lifetimeSpend > 0 && t('inbox.spent', { amount: money(c.lifetimeSpend) })].filter(Boolean).join(', ');

  let day = '';
  return (
    <Convo
      at={data?.messages.length}
      data-testid="thread"
      head={
        <div data-testid="customer-card">
          <ThreadHead back={phone ? '/inbox' : undefined} lead={<Person name={data ? name : ''} />} title={data ? name : ''} sub={sub}
            end={<>{!phone && <Note>{data && status}</Note>}{!phone && swap}{c?.phone && <Round n="phone" label={t('inbox.call', { name })} href={`tel:${c.phone}`} />}</>} />
          {phone && data && <div className="u-strip"><span>{status}</span>{swap}</div>}
        </div>
      }
      foot={<Composer value={text} onChange={setText} lang={lang} busy={busy} label={t('inbox.reply')} placeholder={data ? t('inbox.reply_to', { name: name.split(' ')[0]! }) : undefined} onSend={(v) => act('reply', { body: v }).then((ok) => { if (ok) setText(''); })} />}
    >
      <div className="u-msgs" data-testid="conversation" aria-live="polite">
        {data?.messages.map((m: any) => {
          const d = dayOf(m.at);
          const first = d !== day;
          day = d;
          const mine = m.direction === 'out';
          const who = m.sender === 'aria' ? 'Aria' : m.sender === `user:${me?.user.id}` ? t('inbox.you') : m.sender?.startsWith('user:') ? t('inbox.team') : m.sender;
          const tick = mine && !['website_chat', 'chat_link'].includes(m.channel) && m.deliveryStatus !== 'failed';
          return (
            <div key={m.id} style={{ display: 'contents' }}>
              {first && <div className="u-day">{d}</div>}
              <Bubble mine={mine} meta={mine ? (
                m.deliveryStatus === 'failed'
                  ? <span style={{ color: 'var(--u-bad)' }}>{t('inbox.not_delivered', { reason: m.deliveryError ?? '' })}</span>
                  : <>{who}, {clock(m.at)}{tick && <span aria-label={t(`inbox.status.${m.deliveryStatus ?? 'sent'}`)}> {['read', 'delivered'].includes(m.deliveryStatus) ? '✓✓' : '✓'}</span>}</>
              ) : undefined}>
                {m.voice ? <VoiceNote voice={m.voice} body={m.body} /> : m.body}
              </Bubble>
            </div>
          );
        })}
      </div>
      {data?.upcoming?.map((b: any) => <div key={b.id} className="u-day">{t('inbox.booked_for', { service: b.service, when: `${dayOf(b.startAt)}, ${clock(b.startAt)}` })}</div>)}
      {asks.map((card) => {
        const draft = card.context?.suggestedReply ?? card.context?.draft;
        return (
          <div key={card.id} className="u-card pad u-ask-card" data-card-type={card.type}>
            <div className="mn-why"><Agent agent={card.agent} size={26} /><span>{ts(card.title)}</span></div>
            {draft && <Quote>{draft}</Quote>}
            <Two>{card.options.map((o) => <Btn key={o.key} small kind={o.style === 'primary' ? 'main' : 'soft'} disabled={busy} onClick={() => run(() => api(`/bridge/cards/${card.id}/decide`, { body: { option: o.key } }))}>{t(o.label)}</Btn>)}</Two>
          </div>
        );
      })}
      {error && <p className="u-err">{error}</p>}
    </Convo>
  );
}

/** A customer's voice note: play it, read what Orbit heard, and in which language. */
function VoiceNote({ voice, body }: { voice: { fileId: string | null; language: string | null; confidence: number | null; heard: boolean }; body: string }) {
  const { t } = useI18n();
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let url: string | null = null;
    if (voice.fileId) apiBlobUrl(`/files/${voice.fileId}`).then((u) => { url = u; setSrc(u); }).catch(() => null);
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [voice.fileId]);
  return (
    <span className="u-voice" data-testid="voice-note">
      <small><Ic n="mic" size={16} />{[t('inbox.voice_note'), voice.language && t('inbox.voice_heard', { language: t(`lang.name.${voice.language}`) })].filter(Boolean).join(', ')}</small>
      {src && <audio controls preload="none" src={src} aria-label={t('inbox.voice_play')} />}
      <span>{voice.heard ? body : <i>{t('inbox.voice_not_heard')}</i>}</span>
      {voice.heard && voice.confidence != null && voice.confidence < 0.6 && <small>{t('inbox.voice_unsure')}</small>}
    </span>
  );
}
