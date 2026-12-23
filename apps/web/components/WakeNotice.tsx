'use client';

import './wake-notice.css';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { useI18n } from '@/lib/i18n';
import { useWake, wakeServer } from '@/lib/wake';

/** Screens of the owner's app. Customers' pages (booking, invoices) keep their own wording. */
const APP = /^\/($|login|bridge|onboarding|agree|account|inbox|chats?|home|my-day|admin|join|link|connect)/;

/** "Waking Orbit up…" while the server starts, and a way to try again if it does not. */
export function WakeNotice() {
  const { t } = useI18n();
  const path = usePathname() ?? '';
  const state = useWake();
  const start = path === '/' || path === '/login';
  // Start waking it while the person is still typing.
  useEffect(() => { if (start) void wakeServer(); }, [start]);
  if (state === 'ok' || !APP.test(path)) return null;
  const down = state === 'down';
  return (
    <div className={`wake ${down ? 'down' : ''} ${path === '/login' ? 'low' : ''}`} role="status" data-testid="wake-notice">
      <span className="wake-orb" aria-hidden><i /><i /></span>
      <span className="wake-text"><b>{t(down ? 'wake.down' : 'wake.title')}</b><small>{t(down ? 'wake.down_sub' : path === '/login' ? 'wake.sub_login' : 'wake.sub')}</small></span>
      {down && <button type="button" onClick={() => void wakeServer(true).then((ok) => { if (ok && path !== '/login') window.location.reload(); })}>{t('wake.retry')}</button>}
    </div>
  );
}
