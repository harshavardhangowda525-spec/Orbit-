'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n';
import type { BridgeData } from '@/lib/bridge-types';
import { timeAgo } from '@/lib/time';
import { Agent, Ic, List, Note, Row, Sec } from '@/components/ui/Ui';

type Stored = { id: string; role: 'me' | 'bot' | 'call'; text: string };
/** The last line of a thread kept on this phone (ids carry the time they were written). */
export function lastStored(biz: string, agent: string): { text: string; at: string | null; mine: boolean } | null {
  try {
    const raw = localStorage.getItem(`orbit.chat.v1.${biz}.${agent}`);
    const list = raw ? (JSON.parse(raw) as Stored[]).filter((m) => m.text) : [];
    const m = list[list.length - 1];
    if (!m) return null;
    const ms = Number(m.id.slice(1));
    return { text: m.text, at: Number.isFinite(ms) && ms > 1e12 ? new Date(ms).toISOString() : null, mine: m.role === 'me' };
  } catch {
    return null;
  }
}

/**
 * Chats: "Ask Orbit anything" on top, then one row per Crew member, like messaging
 * people. A red count shows decisions waiting on that agent.
 */
export function ChatsList({ data, bizId, selected }: { data: BridgeData | null; bizId: string | null; selected: string | null }) {
  const { t, ts } = useI18n();
  const orbitName = data?.experience?.plan.whiteLabel ? t('crewchat.assistant') : 'Orbit';
  const rows = useMemo(() => {
    if (!data) return [];
    return data.crew.filter((c) => c.agent !== 'orbit' && c.enabled).map((c) => {
      const cards = data.needsYou.filter((d) => d.agent === c.agent);
      const stored = bizId ? lastStored(bizId, c.agent) : null;
      const feed = data.feed.find((g) => g.agent === c.agent);
      // Whatever is newest: a decision waiting, what you two last said, or what it last did.
      const latest = [
        cards[0] && { at: cards[0].createdAt, text: ts(cards[0].title), first: true },
        stored && { at: stored.at, text: stored.text },
        feed && { at: feed.at, text: ts(feed.sentence) },
      ].filter(Boolean) as { at: string | null; text: string; first?: boolean }[];
      const last = latest.find((x) => x.first) ?? latest.sort((a, b) => (b.at ?? '').localeCompare(a.at ?? ''))[0];
      return { ...c, badge: cards.length, last: last?.text ?? t(`agent.${c.agent}.job`), at: last?.at ?? null };
    }).sort((a, b) => Number(b.badge > 0) - Number(a.badge > 0));
  }, [data, bizId, t, ts]);
  const hint = data?.suggestions?.[0];
  return (
    <>
      <Link href="/chat?agent=orbit" className="ch-ask" data-testid="chats-hello" aria-current={selected === 'orbit' ? 'true' : undefined}>
        <span><b>{t('chats.ask', { name: orbitName })}</b>{hint && <small>“{t(hint)}”</small>}</span>
        <i aria-hidden><Ic n="mic" size={23} /></i>
      </Link>
      <Sec title={t('chats.crew')} end={data && <Note tone="ok">{t('chats.on_shift', { count: rows.length })}</Note>}>
        {!data ? <div className="u-sk" style={{ height: 320 }} aria-busy="true" /> : (
          <List>
            {rows.map((r) => (
              <Row key={r.agent} clip go={false} href={`/chat?agent=${r.agent}`} on={selected === r.agent} lead={<Agent agent={r.agent} size={44} />} t={r.name} when={r.at ? timeAgo(r.at, t) : undefined} sub={r.last} data-agent={r.agent}
                end={r.badge > 0 && <span className="u-count" aria-label={t('nav.waiting', { count: r.badge })}>{r.badge}</span>} />
            ))}
          </List>
        )}
      </Sec>
    </>
  );
}
