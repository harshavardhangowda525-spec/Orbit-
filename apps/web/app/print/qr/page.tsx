'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { api } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

/** The printable counter QR: A5 table stand, door sticker or a strip for the bottom of bills. Print or save as PDF. */
export default function PrintQrPage() {
  return <Suspense fallback={null}><PrintQr /></Suspense>;
}

function PrintQr() {
  const { t } = useI18n();
  const format = (useSearchParams().get('format') ?? 'stand') as 'stand' | 'sticker' | 'footer';
  const [kit, setKit] = useState<{ name: string; url: string; qrSvg: string } | null>(null);
  useEffect(() => {
    api('/growth/qr-kit').then(setKit).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (kit) setTimeout(() => window.print(), 400);
  }, [kit]);
  if (!kit) return <p style={{ padding: 24 }}>{t('common.loading')}</p>;
  const size = format === 'stand' ? { w: '148mm', h: '210mm', qr: '92mm', title: '15mm' } : format === 'sticker' ? { w: '100mm', h: '100mm', qr: '62mm', title: '8mm' } : { w: '180mm', h: '40mm', qr: '32mm', title: '6mm' };
  const row = format === 'footer';
  return (
    <div style={{ background: '#fff', color: '#1c1a3a', fontFamily: 'var(--font-jakarta), system-ui, sans-serif', minHeight: '100vh', display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: 16 }}>
      <style>{`@page { size: ${format === 'stand' ? 'A5 portrait' : format === 'sticker' ? '100mm 100mm' : 'A4 portrait'}; margin: 0; } @media print { body { background: #fff !important; } .no-print { display: none !important; } }`}</style>
      <div className="no-print" style={{ position: 'fixed', top: 12, right: 12 }}><button className="btn primary" onClick={() => window.print()}>{t('grow.qr.print')}</button></div>
      <div data-testid="print-qr" style={{ width: size.w, height: size.h, boxSizing: 'border-box', padding: row ? '4mm 6mm' : '10mm', display: 'flex', flexDirection: row ? 'row' : 'column', alignItems: 'center', justifyContent: 'center', gap: row ? '6mm' : '6mm', border: '0.4mm solid #DCD8EE', borderRadius: '6mm', textAlign: row ? 'left' : 'center' }}>
        {!row && <b style={{ fontSize: size.title, lineHeight: 1.1 }}>{kit.name}</b>}
        <div style={{ width: size.qr, height: size.qr, flexShrink: 0 }} dangerouslySetInnerHTML={{ __html: kit.qrSvg.replace('<svg ', '<svg width="100%" height="100%" ') }} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: '2mm' }}>
          {row && <b style={{ fontSize: size.title }}>{kit.name}</b>}
          <b style={{ fontSize: row ? '5mm' : format === 'stand' ? '8mm' : '5mm' }}>{t('grow.qr.caption')}</b>
          <span style={{ fontSize: row ? '3.5mm' : '4.5mm', color: '#4c4870' }}>{t('grow.qr.print_sub')}</span>
        </div>
      </div>
    </div>
  );
}
