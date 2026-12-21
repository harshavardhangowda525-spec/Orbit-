'use client';

import { useState } from 'react';
import { AVATAR_STYLES, THEMES, planFor, type AvatarStyle, type ThemeKey } from '@orbit/shared';
import { setLook, useLook } from '@/lib/sky';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import type { ExperienceData } from '@/lib/bridge-types';
import { FeatureLockSheet } from './FeatureLockSheet';
import { themeWipe, useToast } from '@/components/motion/Kit';

const BRAND_SWATCHES = ['#D97706', '#E11D48', '#0D9488', '#2563EB', '#7C3AED', '#059669'];

/** Appearance & themes settings panel (Details view). Undoable for 24 hours. */
export function AppearancePanel({
  experience,
  onChanged,
  onUpgrade,
}: {
  experience: ExperienceData;
  onChanged: () => unknown;
  onUpgrade: () => void;
}) {
  const toast = useToast();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [lockedFeature, setLockedFeature] = useState<string | null>(null);
  const exp = experience.plan.experience;
  const app = experience.appearance;
  const hasBrand = exp.perks.includes('brandColor');
  const hasAvatars = exp.perks.includes('avatarStyles');
  const look = useLook();

  const patch = async (body: Record<string, unknown>) => {
    setBusy(true);
    setErr(null);
    setSaved(false);
    try {
      await api('/experience/appearance', { method: 'PATCH', body });
      setSaved(true);
      await onChanged();
      return true;
    } catch (e) {
      setErr((e as ApiError).message);
      return false;
    } finally {
      setBusy(false);
    }
  };


  return (
    <section className="card stack" data-testid="appearance-panel">
      <div>
        <h3 style={{ margin: 0 }}>{t('exp.appearance.title')}</h3>
        <p className="muted small" style={{ margin: '4px 0 0' }}>{t('exp.appearance.sub')}</p>
      </div>

      {/* Look: Orbit, Liquid or Dark, on every plan (also on the round button beside the photo) */}
      <div className="stack" style={{ gap: 8 }}>
        <span className="label" style={{ color: 'var(--muted)' }}>{t('exp.appearance.themes')}</span>
        <div className="look-row" role="radiogroup" aria-label={t('exp.appearance.themes')}>
          {THEMES.map((th: ThemeKey) => {
            const active = look === th;
            return (
              <button
                key={th}
                type="button"
                role="radio"
                aria-checked={active}
                className={`look-opt ${active ? 'on' : ''}`}
                disabled={busy}
                data-testid={`theme-${th}`}
                onClick={(e) => {
                  if (active) return;
                  const prev = look;
                  const at = { clientX: e.clientX, clientY: e.clientY };
                  // Show the new look at once and wipe it in; save it behind the animation.
                  themeWipe(at.clientX || at.clientY ? at : null, () => setLook(th));
                  patch({ theme: th }).then((ok) => {
                    if (ok) toast.show({ title: t('exp.theme_set', { theme: t(`exp.theme.${th}`) }) });
                    else setLook(prev);
                  });
                }}
              >
                <span className={`look-sw look-sw-${th}`} aria-hidden />
                {t(`exp.theme.${th}`)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Crew avatar style (Pro+) */}
      <div className="stack" style={{ gap: 6 }}>
        <div className="row between">
          <span className="label" style={{ color: 'var(--muted)' }}>{t('exp.avatars.title')}</span>
          {hasAvatars ? (
            <span className="included-pill">{t('exp.included')}</span>
          ) : (
            <span className="lock-pill">🔒 {planFor(experience.allPlans, 'avatarStyles')?.name ?? 'Pro'}</span>
          )}
        </div>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {AVATAR_STYLES.map((st: AvatarStyle) => {
            const locked = st !== 'initials' && !hasAvatars;
            const active = app.effectiveAvatar === st;
            return (
              <button
                key={st}
                type="button"
                className={`btn small ${active ? 'primary' : ''}`}
                disabled={busy}
                data-testid={`avatar-${st}`}
                onClick={() => (locked ? setLockedFeature('avatarStyles') : patch({ avatarStyle: st }))}
              >
                {locked ? '🔒 ' : ''}{t(`exp.avatar.${st}`)}
              </button>
            );
          })}
        </div>
      </div>

      {/* Custom brand colour (Business+) */}
      <div className="stack" style={{ gap: 6 }}>
        <div className="row between">
          <span className="label" style={{ color: 'var(--muted)' }}>{t('exp.brand.title')}</span>
          {hasBrand ? (
            <span className="included-pill">{t('exp.included')}</span>
          ) : (
            <span className="lock-pill">🔒 {planFor(experience.allPlans, 'brandColor')?.name ?? 'Business'}</span>
          )}
        </div>
        <p className="small muted" style={{ margin: 0 }}>{t('exp.brand.hint')}</p>
        <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
          {BRAND_SWATCHES.map((hex) => (
            <button
              key={hex}
              type="button"
              aria-label={hex}
              disabled={busy}
              data-testid={`brand-color-${hex.slice(1)}`}
              onClick={() => (hasBrand ? patch({ brandColor: hex }) : setLockedFeature('brandColor'))}
              style={{
                width: 34, height: 34, borderRadius: 999, background: hex, cursor: 'pointer',
                border: app.brandColor === hex ? '3px solid #fff' : '2px solid rgba(255,255,255,0.25)',
              }}
            />
          ))}
        </div>
      </div>

      {saved && <p className="small" style={{ color: '#5ee0b5', margin: 0 }}>{t('exp.appearance.saved')}</p>}
      {err && <p className="error small" style={{ margin: 0 }}>{err}</p>}

      {lockedFeature && (
        <FeatureLockSheet feature={lockedFeature} onClose={() => setLockedFeature(null)} onUpgrade={onUpgrade} />
      )}
    </section>
  );
}
