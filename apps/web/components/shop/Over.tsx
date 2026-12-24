'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Booking or chat, open over the shop's page. The phone's own Back button and Escape close it. */
export function Over({ label, testId, onClose, top, foot, children, embed }: { label: string; testId: string; onClose: () => void; top: ReactNode; foot?: ReactNode; children: ReactNode; embed?: boolean }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (embed) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', key);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = overflow; };
  }, [embed]);
  // Placed directly in the page, above its pinned button.
  const [host, setHost] = useState<Element | null>(null);
  useEffect(() => setHost(document.querySelector('.space-theme') ?? document.body), []);
  const body = (
    <div className={`sh-over ${embed ? 'embed' : ''}`} onClick={(e) => !embed && e.target === e.currentTarget && onClose()}>
      <div className="sh-card" role="dialog" aria-modal={!embed} aria-label={label} data-testid={testId}>
        <div className="sh-over-top">{top}</div>
        <div className="sh-over-body">{children}</div>
        {foot && <div className="sh-over-foot">{foot}</div>}
      </div>
    </div>
  );
  if (embed) return body;
  return host && createPortal(body, host);
}
