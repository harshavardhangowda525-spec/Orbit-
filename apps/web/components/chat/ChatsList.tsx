'use client';

import '@/app/bridge/liquid-panes.css';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n';
import type { BridgeData } from '@/lib/bridge-types';
import { AGENT_COLOR } from '@/components/bridge/Liquid';
import { MeButton } from '@/components/AppNav';
import { timeAgo } from '@/components/bridge/Feed';

type Stored = { id: string; role: 'me' | 'bot' | 'call'; text: string };
/** The last line of a thread kept on this phone (ids carry the time they were written). */
function lastStored(biz: string, agent: string): { text: string; at: string | null; mine: boolean } | null {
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
 * Chats: one row per Crew member, like messaging people. "Ask Orbit anything" on
 * top; Your Crew / Needs you below. A blue count shows decisions waiting on that
 * agent; a green dot shows who is working right now.
 */
export function ChatsList({ data, bizId, owner }: { data: BridgeData | null; bizId: string | null; owner: string | null }) {
  const { t, ts } = useI18n();
  const [need, setNeed] = useState(false);
  const [q, setQ] = useState('');
  const orbitName = data?.experience?.plan.whiteLabel ? t('crewchat.assistant') : 'Orbit';
  const rows = useMemo(() => {
    if (!data) return [];
    const crew = [{ agent: 'orbit', name: orbitName, enabled: true, working: data.crew.some((c) => c.working) }, ...data.crew.filter((c) => c.agent !== 'orbit' && c.enabled)];
    return crew.map((c) => {
      const cards = data.needsYou.filter((d) => (c.agent === 'orbit' ? d.agent === 'orbit' : d.agent === c.agent));
      const stored = bizId ? lastStored(bizId, c.agent) : null;
      const feed = data.feed.find((g) => g.agent === c.agent);
      const live = data.ticker.find((x) => x.agent === c.agent && x.live);
      const last = c.agent === 'orbit' && !stored ? ts(data.pulse.sentence) : stored?.text ?? (feed ? ts(feed.sentence) : t(`agent.${c.agent}.role`));
      const at = stored?.at ?? (c.agent === 'orbit' ? data.now : feed?.at ?? null);
      return { ...c, badge: cards.length, last, at, typing: !!live, live: c.working || !!live };
    });
  }, [data, bizId, orbitName, t, ts]);
  const needCount = rows.filter((r) => r.badge > 0).length;
  const shown = rows.filter((r) => (!need || r.badge > 0) && (!q.trim() || `${r.name} ${r.last}`.toLowerCase().includes(q.trim().toLowerCase())));

  return (
    <div className="chats" data-testid="chats">
      <div className="chats-head">
        <h1>{t('chats.title')}</h1>
        <MeButton name={owner} size={36} />
      </div>
      <label className="chats-search">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('chats.search')} aria-label={t('chats.search')} />
      </label>

      <Link href="/chat?agent=orbit" className="chats-ask rw">
        <span className="chats-orb" aria-hidden><i /><i /><i /><b>{orbitName[0]}</b></span>
        <span className="chats-ask-txt"><b>{t('chats.ask', { name: orbitName })}</b><span>{(data?.suggestions ?? []).slice(0, 2).map((s) => `“${t(s)}”`).join(' · ')}</span></span>
        <span className="chats-ask-mic" aria-hidden>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M12 3.5a3 3 0 0 0-3 3V12a3 3 0 0 0 6 0V6.5a3 3 0 0 0-3-3ZM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" /></svg>
        </span>
      </Link>

      <div className="lq-seg chats-seg" role="tablist" style={{ ['--n' as any]: 2 }}>
        <span className="lq-seg-pill" aria-hidden style={{ transform: `translateX(${need ? 100 : 0}%)` }} />
        <button role="tab" aria-selected={!need} onClick={() => setNeed(false)}>{t('chats.crew')}</button>
        <button role="tab" aria-selected={need} onClick={() => setNeed(true)}>{t('chats.need', { count: needCount })}</button>
      </div>

      <div className="chats-list">
        {!data && [0, 1, 2, 3].map((i) => <div key={i} className="lq-conv-sk" />)}
        {data && shown.length === 0 && <p className="chats-empty">{need ? t('needs.nothing') : t('chats.none')}</p>}
        {shown.map((r, i) => (
          <Link key={r.agent} href={`/chat?agent=${r.agent}`} className="chats-row rw" style={{ animationDelay: `${i * 55}ms` }} data-agent={r.agent}>
            <span className="chats-av" style={{ background: AGENT_COLOR[r.agent] ?? '#0A64FF' }}>
              {r.name[0]?.toUpperCase()}
              {r.live && <i className="live-ring" aria-label={t('crew.status.working')} />}
            </span>
            <span className="chats-mid">
              <span className="chats-l1"><b>{r.name} <small>{t(`chats.role.${r.agent}`)}</small></b><span className={r.badge ? 'blue' : ''}>{r.typing ? t('chats.now') : r.at ? timeAgo(r.at, t) : ''}</span></span>
              <span className="chats-l2">
                <span className="chats-last">{r.typing ? <span className="chats-typing">{t('chats.typing')} <i>•</i><i>•</i><i>•</i></span> : r.last}</span>
                {r.badge > 0 && <span className="chats-badge">{r.badge}</span>}
              </span>
            </span>
          </Link>
        ))}
      </div>
      <p className="chats-foot">{t('chats.foot')}</p>
    </div>
  );
}
