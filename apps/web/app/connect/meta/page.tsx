'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { metaReturnUrl, PAGE_PICK, takeMetaPending } from '@/lib/meta';

/**
 * Meta's sign-in page sends the owner back here with a short-lived code. Orbit's server swaps
 * it for the account's token and connects; then the owner is back on Powers, connected.
 */
function MetaReturn() {
  const { t } = useI18n();
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    const flow = takeMetaPending(params.get('state'));
    const code = params.get('code');
    const back = (q: string) => router.replace(`/bridge?view=powers&${q}`);
    if (!flow) return back('result=expired');
    if (!code) return back(`result=declined&power=${flow.startsWith('ig') ? 'instagram' : flow}`);
    (async () => {
      try {
        if (flow === 'whatsapp') {
          await api('/channels/whatsapp/signup', { body: { code, redirectUri: metaReturnUrl() } });
          back('result=connected&power=whatsapp');
        } else if (flow === 'ig') {
          await api('/channels/instagram/login', { body: { code, redirectUri: metaReturnUrl() } });
          back('result=connected&power=instagram');
        } else if (flow === 'igu') {
          const r = await api<{ ok?: boolean; selection?: string }>('/channels/instagram/unified', { body: { code, redirectUri: metaReturnUrl() } });
          if (r.ok) return back('result=connected&power=instagram');
          sessionStorage.setItem(PAGE_PICK, JSON.stringify({ ...r, want: 'instagram' }));
          back('power=instagram');
        } else {
          const r = await api<{ selection: string; pages: unknown[] }>('/channels/pages/login', { body: { code, redirectUri: metaReturnUrl() } });
          sessionStorage.setItem(PAGE_PICK, JSON.stringify({ ...r, want: flow }));
          back(`power=${flow}`);
        }
      } catch (e) {
        setError((e as ApiError).message);
      }
    })();
  }, [params, router]);
  return (
    <main className="stack" style={{ minHeight: '100dvh', display: 'grid', placeContent: 'center', padding: 24, textAlign: 'center', gap: 16 }} data-testid="meta-return">
      {error ? (
        <>
          <p role="alert" className="error">{error}</p>
          <button className="btn primary" onClick={() => router.replace('/bridge?view=powers')}>{t('meta.back_to_powers')}</button>
        </>
      ) : (
        <p className="muted">{t('meta.finishing')}</p>
      )}
    </main>
  );
}

export default function MetaReturnPage() {
  return <Suspense><MetaReturn /></Suspense>;
}
