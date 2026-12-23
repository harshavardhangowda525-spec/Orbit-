'use client';

import { useEffect } from 'react';
import { I18nProvider } from '@/lib/i18n';
import { SessionProvider } from '@/lib/session';
import { TermsGate } from '@/components/legal/TermsGate';
import { WakeNotice } from '@/components/WakeNotice';
import { ToastProvider } from '@/components/motion/Kit';

export function Providers({ children }: { children: React.ReactNode }) {
  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => undefined);
    }
  }, []);
  return (
    <I18nProvider>
      <SessionProvider>
        <ToastProvider>
          <TermsGate />
          <WakeNotice />
          {children}
        </ToastProvider>
      </SessionProvider>
    </I18nProvider>
  );
}
