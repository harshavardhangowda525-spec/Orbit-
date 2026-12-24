'use client';

import { useEffect, useRef, useState } from 'react';
import type { Sentence } from '@orbit/shared';
import { useI18n } from '@/lib/i18n';
import { timeAgo } from '@/lib/time';
import { Agent, List, Note, Row, Sec } from '@/components/ui/Ui';
import { openWhy } from '@/components/trust/WhySheet';

export { timeAgo };

export interface FeedGroup {
  id: string;
  agent: string;
  type: string;
  at: string;
  channel: string | null;
  sentence: Sentence;
  items: { id: string; sentence: Sentence; at: string; entityType: string | null; entityId: string | null; traceId?: string | null }[];
  traceId?: string | null;
}

const FEW = 4;

/** "What your Crew did": new lines slide in at the top; tap one for its details, where it happened, and why. */
export function CrewFeed({ groups, onOpen }: { groups: FeedGroup[]; onOpen: (g: FeedGroup['items'][number]) => void }) {
  const { t, ts } = useI18n();
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const fresh = new Set<string>();
  if (seen.current) for (const g of groups) if (!seen.current.has(g.id)) fresh.add(g.id);
  useEffect(() => {
    seen.current = new Set(groups.map((g) => g.id));
  }, [groups]);

  return (
    <Sec title={t('zone.crew_did')} end={groups.length > FEW && <button type="button" className="u-link tap" onClick={() => setAll(!all)} data-testid="feed-all">{t(all ? 'common.show_less' : 'common.see_all')}</button>} data-testid="feed">
      {groups.length === 0 ? (
        <List><div className="u-empty">{t('feed.empty')}</div></List>
      ) : (
        <ul className="u-list feed2">
          {(all ? groups : groups.slice(0, FEW)).map((g) => {
            const many = g.items.length > 1;
            const isOpen = open === g.id;
            return (
              <li key={g.id} data-type={g.type} className={fresh.has(g.id) ? 'new' : ''}>
                <Row plain lead={<Agent agent={g.agent} size={32} />} t={ts(g.sentence)} end={<Note>{timeAgo(g.at, t)}</Note>} go={false} onClick={() => setOpen(isOpen ? null : g.id)} expanded={isOpen} />
                {isOpen && (
                  <div className="td-sub">
                    {g.items.map((it) => (
                      <div key={it.id}>
                        {many && <p>{ts(it.sentence)}</p>}
                        {it.entityType && <button type="button" className="u-link tap" onClick={() => onOpen(it)}>{t('feed.open')}</button>}
                        {g.type !== 'held_cancelled' && <button type="button" className="u-link tap why-link feed-why" onClick={() => openWhy(it.traceId ?? null)} aria-label={`${t('why.link')} ${ts(it.sentence)}`} data-testid="feed-why">{t('why.link')}</button>}
                      </div>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Sec>
  );
}
