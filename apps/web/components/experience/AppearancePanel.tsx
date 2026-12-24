'use client';

import './look.css';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { AVATAR_STYLES, THEMES, planFor, type AvatarStyle, type ThemeKey } from '@orbit/shared';
import { setLook, useLook } from '@/lib/sky';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useBridgeNav } from '@/lib/bridge-nav';
import { useLoad } from '@/lib/useLoad';
import { BarHead } from '@/components/ui/Head';
import { Chip, Ic, List, Page, Row, Sec, Sheet } from '@/components/ui/Ui';
import type { ExperienceData } from '@/lib/bridge-types';
import { FeatureLockSheet } from './FeatureLockSheet';
import { themeWipe, useToast } from '@/components/motion/Kit';

const UI_LANGS = [['en', 'English'], ['hi', 'हिन्दी'], ['kn', 'ಕನ್ನಡ']] as const;
const BRAND_SWATCHES = ['#D97706', '#E11D48', '#0D9488', '#2563EB', '#7C3AED', '#059669'];

/** Look and language: Orbit, Liquid or Dark, the owner's language, and (by plan) Crew pictures and the shop's own colour. */
export function LookView() {
  const { t } = useI18n();
  const { back } = useBridgeNav();
  return <Page className="u-narrow"><BarHead title={t('nav.look')} onBack={back} /><LookBody /></Page>;
}

/** Changes save at once and can be undone for 24 hours (Safety, Recent changes). Owners and managers only for the look; everyone picks a language. */
export function LookBody() {
  const toast = useToast();
  const router = useRouter();
  const { t, lang, setLang } = useI18n();
  const { data: exp, reload } = useLoad<ExperienceData>('/experience');
  const [err, setErr] = useState<string | null>(null);
  const [locked, setLocked] = useState<string | null>(null);
  const [open, setOpen] = useState<'avatar' | 'brand' | null>(null);
  const look = useLook();
  const perks = exp?.plan.experience.perks ?? [];
  const patch = async (body: Record<string, unknown>) => {
    setErr(null);
    try {
      await api('/experience/appearance', { method: 'PATCH', body });
      window.dispatchEvent(new Event('orbit:look'));
      await reload();
      return true;
    } catch (e) {
      setErr((e as ApiError).message);
      return false;
    }
  };
  const choose = (th: ThemeKey, e: React.MouseEvent) => {
    if (look === th) return;
    const prev = look;
    // Show the new look at once and wipe it in; save it behind the animation.
    themeWipe(e.clientX || e.clientY ? { clientX: e.clientX, clientY: e.clientY } : null, () => setLook(th));
    void patch({ theme: th }).then((ok) => (ok ? toast.show({ title: t('exp.theme_set', { theme: t(`exp.theme.${th}`) }) }) : setLook(prev)));
  };
  const plan = (perk: 'avatarStyles' | 'brandColor', name: string) => planFor(exp?.allPlans ?? [], perk)?.name ?? name;
  const app = exp?.appearance;
  return (
    <div className="u-col" data-testid="appearance-panel">
      <div className="lk-row" role="radiogroup" aria-label={t('exp.appearance.themes')}>
        {THEMES.map((th: ThemeKey) => (
          <button key={th} type="button" role="radio" aria-checked={look === th} className={`lk-opt lk-${th}`} data-testid={`theme-${th}`} onClick={(e) => choose(th, e)}>
            <span aria-hidden><i /><i /><i /></span>{t(`exp.theme.${th}`)}
          </button>
        ))}
      </div>
      <Sec title={t('common.language')}>
        <List>{UI_LANGS.map(([code, label]) => <Row key={code} plain t={<span lang={code}>{label}</span>} go={false} onClick={() => setLang(code)} pressed={lang === code} end={lang === code && <span style={{ color: 'var(--u-link)', display: 'grid' }}><Ic n="check" size={22} w={2.4} /></span>} data-lang={code} />)}</List>
      </Sec>
      {app && (
        <Sec title={t('look.more')}>
          <List>
            <Row plain t={t('look.pictures')} end={perks.includes('avatarStyles') ? <span className="u-val mut">{t(`exp.avatar.${app.effectiveAvatar}`)}</span> : <Chip>{plan('avatarStyles', 'Pro')}</Chip>} onClick={() => (perks.includes('avatarStyles') ? setOpen('avatar') : setLocked('avatarStyles'))} data-testid="open-avatars" />
            <Row plain t={t('look.brand')} end={perks.includes('brandColor') ? app.brandColor && <span className="lk-dot" style={{ background: app.brandColor }} /> : <Chip>{plan('brandColor', 'Business')}</Chip>} onClick={() => (perks.includes('brandColor') ? setOpen('brand') : setLocked('brandColor'))} data-testid="open-brand" />
          </List>
        </Sec>
      )}
      {err && <p className="u-err">{err}</p>}
      {open === 'avatar' && (
        <Sheet title={t('look.pictures')} onClose={() => setOpen(null)}>
          <List className="in">{AVATAR_STYLES.map((st: AvatarStyle) => <Row key={st} plain t={t(`exp.avatar.${st}`)} go={false} on={app!.effectiveAvatar === st} onClick={() => patch({ avatarStyle: st })} end={app!.effectiveAvatar === st && <Ic n="check" size={22} w={2.4} />} data-testid={`avatar-${st}`} />)}</List>
        </Sheet>
      )}
      {open === 'brand' && (
        <Sheet title={t('look.brand')} onClose={() => setOpen(null)}>
          <p className="u-small">{t('exp.brand.hint')}</p>
          <div className="lk-brand">{BRAND_SWATCHES.map((hex) => <button key={hex} type="button" aria-label={hex} aria-pressed={app!.brandColor === hex} data-testid={`brand-color-${hex.slice(1)}`} onClick={() => patch({ brandColor: hex })} style={{ background: hex }} />)}</div>
        </Sheet>
      )}
      {locked && <FeatureLockSheet feature={locked} onClose={() => setLocked(null)} onUpgrade={() => router.push('/bridge?view=plan')} />}
    </div>
  );
}
