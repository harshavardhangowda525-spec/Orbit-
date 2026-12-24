'use client';

import type { AvatarStyle, Sentence } from '@orbit/shared';
import { AgentGlyph } from '@/components/experience/PlanBadge';

export const AGENT_INITIAL: Record<string, string> = { aria: 'A', vox: 'V', nudge: 'N', ledger: 'L', spark: 'S', muse: 'M', khata: 'K', orbit: 'O' };

export interface CrewMember {
  agent: string;
  name: string;
  enabled: boolean;
  working: boolean;
}

export function AgentDot({ agent, size = '', avatarStyle = 'initials' }: { agent: string; size?: '' | 'sm' | 'lg'; avatarStyle?: AvatarStyle }) {
  return (
    <span className={`agent-dot ${size} a-${agent}`} aria-hidden>
      <AgentGlyph agent={agent} style={avatarStyle} />
    </span>
  );
}

/** One line of what is happening right now. */
export interface TickerItem {
  agent: string;
  name: string;
  sentence: Sentence;
  live: boolean;
}
