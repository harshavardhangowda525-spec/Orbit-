'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { DexSettings } from '@orbit/shared';
import { useI18n } from '@/lib/i18n';
import { Btn, Card, List, Pill, Row, Round, Sec, Sheet, type IconName } from '@/components/ui/Ui';
import { useDo, type DexView } from './data';
import { GreyTile, RoseTile, Switch } from './parts';

/** The laptop, what Dex may use on it, and what it never does. */
export function DexLaptopView({ data, reload }: { data: DexView; reload: () => Promise<void> }) {
  const { t } = useI18n();
  const router = useRouter();
  const { run, busy, problem, setProblem } = useDo(reload);
  const [sure, setSure] = useState(false);
  const [sites, setSites] = useState(false);
  const [site, setSite] = useState('');
  const l = data.laptop!;
  const s = l.settings;
  const set = (patch: Partial<DexSettings>) => run('/dex/laptop', { method: 'PATCH', body: patch });
  const line = (k: 'email' | 'files' | 'browser' | 'other', n: IconName, sub: string) => (
    <Row lead={<RoseTile n={n} />} t={t(`dex.l.${k}`)} sub={sub} data-testid={`dex-can-${k}`}
      end={<Switch on={s[k]} label={t('dex.l.can_x', { what: t(`dex.l.${k}`) })} disabled={busy} onChange={(v) => set({ [k]: v })} />} />
  );
  const fixed = (rows: [IconName, string][]) => <List>{rows.map(([n, k]) => <Row key={k} plain lead={<GreyTile n={n} />} t={t(k)} />)}</List>;
  return (
    <>
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <RoseTile n="pc" />
          <div style={{ flex: 1, minWidth: 0 }}><b style={{ display: 'block', fontSize: 17, lineHeight: '23px', overflowWrap: 'anywhere' }}>{l.name}</b><span className={`u-note ${l.on ? 'ok' : ''}`} style={{ display: 'block' }}>{t(!l.accepted ? 'dex.s.yes' : l.on ? 'dex.l.on' : 'dex.l.off')}</span></div>
          <Pill kind="soft" onClick={() => { setProblem(null); setSure(true); }} data-testid="dex-disconnect">{t('dex.l.disconnect')}</Pill>
        </div>
      </Card>
      {problem && !sites && !sure && <p className="u-err" role="alert">{problem.message}</p>}
      {l.mine && (
        <>
          <Sec title={t('dex.l.can')}>
            <List>
              {line('email', 'inbox', t('dex.l.email_sub'))}
              {line('files', 'doc', t('dex.l.files_sub', { folder: l.folder ?? 'Orbit' }))}
              {line('browser', 'globe', t('dex.l.browser_sub'))}
              {line('other', 'grid', t('dex.l.other_sub'))}
            </List>
            {s.browser && <List><Row plain t={t('dex.l.sites_see')} end={<span className="u-val mut">{s.sites.length}</span>} onClick={() => { setProblem(null); setSites(true); }} data-testid="dex-sites" /></List>}
          </Sec>
          <Sec title={t('dex.l.asks')}>{fixed([['send', 'dex.l.asks1'], ['trash', 'dex.l.asks2'], ['down', 'dex.l.asks3']])}</Sec>
          <Sec title={t('dex.l.never')}>{fixed([['lock', 'dex.l.never1'], ['money', 'dex.l.never2']])}</Sec>
          <List>
            <Row lead={<RoseTile n="bolt" />} t={t('dex.l.awake')} sub={t('dex.l.awake_sub')} end={<Switch on={s.awake} label={t('dex.l.awake')} disabled={busy} onChange={(awake) => set({ awake })} />} />
            <Row lead={<RoseTile n="cal" />} t={t('dex.j.title')} href="/dex/jobs" data-testid="dex-jobs-open" />
          </List>
        </>
      )}
      {sites && (
        <Sheet title={t('dex.l.sites')} onClose={() => setSites(false)} testId="dex-sites-sheet">
          <form className="dx-code" onSubmit={async (e) => { e.preventDefault(); if (site.trim() && (await set({ sites: [...s.sites, site.trim()] }))) setSite(''); }}>
            <input className="u-input" style={{ letterSpacing: 0, fontWeight: 400 }} value={site} onChange={(e) => setSite(e.target.value)} placeholder={t('dex.l.site_ph')} aria-label={t('dex.l.sites')} inputMode="url" autoCapitalize="none" autoComplete="off" />
            <Btn type="submit" disabled={busy || !site.trim()}>{t('dex.l.site_add')}</Btn>
          </form>
          {problem && <p className="u-err" role="alert">{problem.message}</p>}
          {s.sites.length ? <List>{s.sites.map((x) => <Row key={x} plain t={x} end={<Round n="x" label={`${t('common.remove')} ${x}`} onClick={() => set({ sites: s.sites.filter((y) => y !== x) })} />} />)}</List> : <p className="u-small">{t('dex.l.site_none')}</p>}
        </Sheet>
      )}
      {sure && (
        <Sheet title={t('dex.l.sure', { name: l.name })} onClose={() => setSure(false)}>
          <p style={{ margin: 0 }}>{t('dex.l.sure_sub')}</p>
          {problem && <p className="u-err" role="alert">{problem.message}</p>}
          <Btn kind="soft" onClick={() => setSure(false)}>{t('common.cancel')}</Btn>
          <Btn kind="bad" disabled={busy} onClick={async () => { if (await run('/dex/laptop', { method: 'DELETE' })) router.replace('/dex'); }} data-testid="dex-disconnect-yes">{t('dex.l.disconnect')}</Btn>
        </Sheet>
      )}
    </>
  );
}
