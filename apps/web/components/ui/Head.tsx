'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { MeButton } from '@/components/AppNav';
import { useI18n } from '@/lib/i18n';
import { Ic, Round, type IconName } from './Ui';

/** The top of a tab: a small line, the big title, then the look button and the owner's avatar (phones). */
export function TopHead({ title, line, owner, testId }: { title: ReactNode; line?: ReactNode; owner?: string | null; testId?: string }) {
  return (
    <header className="u-top">
      <div>
        {line && <div className="u-date">{line}</div>}
        <h1 data-testid={testId}>{title}</h1>
      </div>
      <MeButton name={owner} />
    </header>
  );
}

/** The top of a page opened from a tab or the Menu: Back, the title in the middle, one action. `root`: it has its own place in the laptop's side menu, so no Back there. */
export function BarHead({ title, onBack, back, backLabel, end, root }: { title: ReactNode; onBack?: () => void; back?: string; backLabel?: string; end?: ReactNode; root?: boolean }) {
  const { t } = useI18n();
  return (
    <header className={`u-bar ${root ? 'root' : ''}`}>
      <Round n="back" label={backLabel ?? t('common.back')} href={back} onClick={onBack} />
      <h1>{title}</h1>
      <span className="u-bar-end">{end}</span>
    </header>
  );
}

/** The top of a conversation: Back, who it is, one action. */
export function ThreadHead({ back, onBack, lead, title, sub, end }: { back?: string; onBack?: () => void; lead: ReactNode; title: ReactNode; sub?: ReactNode; end?: ReactNode }) {
  const { t } = useI18n();
  return (
    <header className="u-thread">
      <Round n="back" label={t('common.back')} href={back} onClick={onBack} />
      {lead}
      <div className="u-thread-tx"><h1>{title}</h1>{sub && <div>{sub}</div>}</div>
      {end}
    </header>
  );
}

/** One message. Mine sit on the right in blue; everyone else's on the left. */
export function Bubble({ mine, meta, children, className = '', ...r }: { mine?: boolean; meta?: ReactNode; children: ReactNode; className?: string } & Record<`data-${string}`, unknown>) {
  return (
    <div className={`u-bub ${mine ? 'mine' : ''} ${className}`} {...r}>
      <div className="u-bub-in">{children}</div>
      {meta && <div className="u-bub-meta">{meta}</div>}
    </div>
  );
}

export function MoreLink({ href, onClick, children }: { href?: string; onClick?: () => void; children: ReactNode }) {
  return href ? <Link className="u-link" href={href}>{children}</Link> : <button type="button" className="u-link" onClick={onClick}>{children}</button>;
}
export const IconText = ({ n, children }: { n: IconName; children: ReactNode }) => <span className="u-ictext"><Ic n={n} size={18} />{children}</span>;
