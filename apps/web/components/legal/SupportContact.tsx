'use client';

import { useEffect, useState } from 'react';
import { publicEnv } from '@/lib/env';
import { useI18n } from '@/lib/i18n';

/** Where to write for help or about your data. Hidden until ORBIT_SUPPORT_EMAIL is set on the website. */
export function SupportContact({ className = 'small muted' }: { className?: string }) {
  const { t } = useI18n();
  // Read after mounting: the address comes from the host's settings, which the server render does not have.
  const [email, setEmail] = useState('');
  useEffect(() => setEmail(publicEnv('SUPPORT_EMAIL')), []);
  if (!email) return null;
  return <p className={className} data-testid="support-contact">{t('account.support')} <a href={`mailto:${email}`}>{email}</a></p>;
}
