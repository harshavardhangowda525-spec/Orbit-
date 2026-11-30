'use client';

import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useLoad } from '@/lib/useLoad';
import './growth.css';

interface Referral {
  code: string; link: string; message: string; whatsapp: string; days: number;
  stats: { opened: number; signedUp: number; rewarded: number };
  invites: { name: string; status: string; createdAt: string; rewardedAt: string | null; live: boolean }[];
}
interface Kit { name: string; slug: string; url: string; qrSvg: string; upiId: string | null; upiName: string | null; checks: { upi: boolean; review: boolean; whatsapp: boolean } }

const AVATARS = [['#5EE0B5', '#10332A'], ['#FF8FC0', '#4A0F2B'], ['#A99BFF', '#1E1660']];

/** Grow: invite another business owner (a month of Plus each) and the counter QR kit. */
export function GrowView({ onOpenDetails }: { onOpenDetails: () => void }) {
  return (
    <section className="stack" data-testid="grow-view">
      <InviteFriend />
      <QrKit onOpenDetails={onOpenDetails} />
    </section>
  );
}

function InviteFriend() {
  const { t } = useI18n();
  const { data } = useLoad<Referral>('/growth/referral');
  const [copied, setCopied] = useState(false);
  const names = (data?.invites ?? []).slice(0, 3).map((i) => i.name);
  return (
    <div className="card g-hero g-rise" data-testid="invite-friend" style={{ background: 'radial-gradient(ellipse at 50% -10%, rgba(255,200,87,.28), transparent 60%), var(--glass, var(--surface))' }}>
      <div className="g-gift-orbit" aria-hidden>
        <span className="ring" />
        {AVATARS.map(([bg, ink], i) => (
          <span key={i} className="lane" style={{ animationDelay: `${-6 * i}s` }}>
            <span className="av" style={{ background: bg, color: ink, animationDelay: `${-6 * i}s` }}>{(names[i] ?? '+')[0]?.toUpperCase()}</span>
          </span>
        ))}
        <span className="g-gift">
          <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="8" width="18" height="13" rx="2" /><path d="M12 8v13M3 12h18M12 8c-2-4-6-4-6-1.5S10 8 12 8zM12 8c2-4 6-4 6-1.5S14 8 12 8z" /></svg>
          <i />
        </span>
      </div>
      <h2>{t('grow.refer.title')} <span style={{ color: '#FFC857' }}>{t('grow.refer.title2')}</span></h2>
      <p>{t('grow.refer.sub', { days: data?.days ?? 30 })}</p>
      {data && (
        <>
          <div className="g-chip-row" style={{ gap: 18 }}>
            <div><b style={{ fontSize: 24 }}>{data.stats.opened}</b><div className="small muted">{t('grow.refer.opened')}</div></div>
            <div><b style={{ fontSize: 24 }}>{data.stats.signedUp}</b><div className="small muted">{t('grow.refer.signed')}</div></div>
            <div><b style={{ fontSize: 24, color: '#FFC857' }}>{data.stats.rewarded}</b><div className="small muted">{t('grow.refer.months')}</div></div>
          </div>
          <a className="btn g-wa g-big block" href={data.whatsapp} target="_blank" rel="noopener" data-testid="refer-whatsapp">{t('grow.refer.whatsapp')}</a>
          <div className="row" style={{ gap: 8, width: '100%' }}>
            <input className="input" readOnly value={data.link} aria-label={t('grow.refer.link')} onFocus={(e) => e.target.select()} data-testid="refer-link" />
            <button className="btn small" onClick={() => navigator.clipboard?.writeText(data.link).then(() => setCopied(true))}>{copied ? t('team.copied') : t('team.copy')}</button>
          </div>
          {!!data.invites.length && (
            <div className="stack" style={{ width: '100%', gap: 8, textAlign: 'left' }}>
              {data.invites.map((i, k) => (
                <div key={k} className="g-step">
                  <span className={`dot ${i.status === 'rewarded' ? 'on' : ''}`} aria-hidden>{i.status === 'rewarded' ? '✓' : '…'}</span>
                  <div className="grow" style={{ minWidth: 0 }}><b>{i.name}</b><div className="small muted">{i.status === 'rewarded' ? t('grow.refer.rewarded', { days: data.days }) : i.live ? t('grow.refer.waiting_booking') : t('grow.refer.setting_up')}</div></div>
                </div>
              ))}
            </div>
          )}
          <p className="small muted">{t('grow.refer.fine')}</p>
        </>
      )}
    </div>
  );
}

function QrKit({ onOpenDetails }: { onOpenDetails: () => void }) {
  const { t } = useI18n();
  const { data, reload } = useLoad<Kit>('/growth/qr-kit');
  const [format, setFormat] = useState<'stand' | 'sticker' | 'footer'>('stand');
  const [upi, setUpi] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const upiValue = upi ?? data?.upiId ?? '';
  const saveUpi = async () => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      await api('/growth/upi', { method: 'PATCH', body: { upiId: upiValue.trim() || null } });
      setSaved(true);
      reload();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="card stack g-rise" style={{ animationDelay: '.08s' }} data-testid="qr-kit">
      <div>
        <h2 style={{ margin: 0 }}>{t('grow.qr.title')}</h2>
        <p className="small muted" style={{ margin: '4px 0 0' }}>{t('grow.qr.sub')}</p>
      </div>
      {data && (
        <>
          <div style={{ display: 'flex', justifyContent: 'center', padding: '10px 0 4px' }}>
            <div className="g-stand">
              <b style={{ fontSize: 18 }}>{data.name}</b>
              <div className="qrbox" role="img" aria-label={t('grow.qr.code')}>
                <span dangerouslySetInnerHTML={{ __html: data.qrSvg }} />
                <i className="beam" aria-hidden />
              </div>
              <span style={{ fontSize: 14, fontWeight: 800 }}>{t('grow.qr.caption')}</span>
            </div>
          </div>
          <div className="stack" style={{ gap: 6 }}>
            <span className="g-check">{data.checks.upi ? <span className="ok">✓</span> : <span className="no">!</span>} {t('grow.qr.check.upi')}</span>
            <span className="g-check">{data.checks.review ? <span className="ok">✓</span> : <span className="no">!</span>} {t('grow.qr.check.review')}{!data.checks.review && <button className="link-btn small" onClick={onOpenDetails}>{t('grow.qr.add')}</button>}</span>
            <span className="g-check">{data.checks.whatsapp ? <span className="ok">✓</span> : <span className="no">!</span>} {t('grow.qr.check.chat')}</span>
          </div>
          <label className="stack" style={{ gap: 6 }}>
            <span className="small" style={{ fontWeight: 700 }}>{t('grow.qr.upi_label')}</span>
            <div className="row" style={{ gap: 8 }}>
              <input className="input" value={upiValue} onChange={(e) => { setUpi(e.target.value); setSaved(false); }} placeholder="yourshop@okaxis" autoCapitalize="none" autoCorrect="off" data-testid="qr-upi" />
              <button className="btn small primary" disabled={saving || upiValue === (data.upiId ?? '')} onClick={saveUpi}>{t('common.save')}</button>
            </div>
            <span className="small muted">{saved ? t('grow.qr.upi_saved') : t('grow.qr.upi_help')}</span>
          </label>
          {error && <p className="error small">{error}</p>}
          <b className="small">{t('grow.qr.print_as')}</b>
          <div className="g-formats" role="group">
            {(['stand', 'sticker', 'footer'] as const).map((f) => (
              <button key={f} type="button" aria-pressed={format === f} onClick={() => setFormat(f)}>{t(`grow.qr.format.${f}`)}</button>
            ))}
          </div>
          <a className="btn primary g-big" href={`/print/qr?format=${format}`} target="_blank" rel="noopener" data-testid="qr-print">{t('grow.qr.print')}</a>
          <a className="link-btn small" href={data.url} target="_blank" rel="noopener" style={{ alignSelf: 'center' }}>{t('grow.qr.preview')}</a>
        </>
      )}
    </div>
  );
}
