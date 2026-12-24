'use client';

import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { useLoad } from '@/lib/useLoad';
import { useBridgeNav } from '@/lib/bridge-nav';
import { BarHead } from '@/components/ui/Head';
import { Btn, Chip, Field, Glass, Ic, List, Page, Person, Row, Sec, Sheet, Small, Tile, Val } from '@/components/ui/Ui';
import './growth.css';

interface Referral {
  code: string; link: string; message: string; whatsapp: string; days: number;
  stats: { opened: number; signedUp: number; rewarded: number };
  invites: { name: string; status: string; createdAt: string; rewardedAt: string | null; live: boolean }[];
}
interface Kit { name: string; slug: string; url: string; qrSvg: string; upiId: string | null; upiName: string | null; checks: { upi: boolean; review: boolean; whatsapp: boolean } }

type Format = 'stand' | 'sticker' | 'footer';

/** Grow: the counter code (book, pay, review, chat) and a free month for inviting another shop. */
export function GrowView() {
  const { t } = useI18n();
  const { go, back, phone } = useBridgeNav();
  const { data: kit, error, reload } = useLoad<Kit>('/growth/qr-kit');
  const { data: ref } = useLoad<Referral>('/growth/referral');
  const [sheet, setSheet] = useState<'print' | 'upi' | 'invite' | null>(null);
  const close = () => setSheet(null);
  const code = (
    <Glass className="gr-code" data-testid="qr-kit">
      <h2>{t('grow.code_of', { name: kit?.name ?? '' })}</h2>
      {kit ? <div className="gr-qr" role="img" aria-label={t('grow.qr.code')} dangerouslySetInnerHTML={{ __html: kit.qrSvg }} /> : <div className="gr-qr u-sk" />}
      <p>{t('grow.code_sub')}</p>
      <Btn disabled={!kit} onClick={() => setSheet('print')} data-testid="qr-print-open">{t('grow.print')}</Btn>
    </Glass>
  );
  const on = <Chip tone="ok">{t('conn.on')}</Chip>;
  const add = (label: string) => <span className="u-link">{label}</span>;
  const rest = (
    <>
      {kit && (
        <Sec title={t('grow.opens')}>
          <List>
            <Row lead={<Tile n="cal" />} t={t('grow.o.book')} end={on} />
            <Row lead={<Tile n="chat" />} t={t('grow.o.chat')} end={kit.checks.whatsapp ? on : add(t('grow.add_number'))} onClick={kit.checks.whatsapp ? undefined : () => go({ view: 'details', section: 'info' })} />
            <Row lead={<Tile n="money" />} t={t('grow.o.upi')} sub={kit.upiId ?? undefined} end={kit.checks.upi ? on : add(t('grow.add_upi'))} onClick={() => setSheet('upi')} data-testid="qr-upi-open" />
            <Row lead={<Tile n="star" />} t={t('grow.o.review')} end={kit.checks.review ? on : add(t('grow.add_link'))} onClick={() => go({ view: 'crew', agent: 'nudge' })} />
          </List>
        </Sec>
      )}
      {ref && (
        <Sec title={t('grow.month')} data-testid="invite-friend">
          <List>
            <Row lead={<Tile n="gift" />} t={t('grow.invite')} sub={t('grow.invite_sub', { days: ref.days })} onClick={() => setSheet('invite')} data-testid="invite-open" />
            <Row plain t={t('grow.earned')} end={<Val>{ref.stats.rewarded}</Val>} />
            {ref.invites.map((i, k) => <Row key={k} lead={<Person name={i.name} />} t={i.name} sub={i.status === 'rewarded' ? t('grow.i.done') : i.live ? t('grow.i.waiting') : t('grow.refer.setting_up')} />)}
          </List>
        </Sec>
      )}
    </>
  );
  return (
    <Page data-testid="grow-view">
      <BarHead root title={t('nav.grow')} onBack={back} />
      {error && <p className="u-err">{error}</p>}
      {phone ? <>{code}{rest}</> : <div className="u-cols flip"><div className="u-col">{code}</div><div className="u-col">{rest}</div></div>}
      {sheet === 'print' && kit && <PrintSheet url={kit.url} onClose={close} />}
      {sheet === 'upi' && kit && <UpiSheet upi={kit.upiId} onClose={close} onSaved={() => { close(); void reload(); }} />}
      {sheet === 'invite' && ref && <InviteSheet data={ref} onClose={close} />}
    </Page>
  );
}

function PrintSheet({ url, onClose }: { url: string; onClose: () => void }) {
  const { t } = useI18n();
  const [format, setFormat] = useState<Format>('stand');
  return (
    <Sheet title={t('grow.qr.print_as')} onClose={onClose} testId="print-sheet">
      <div className="u-stack">
        <List className="in">{(['stand', 'sticker', 'footer'] as const).map((f) => <Row key={f} plain t={t(`grow.qr.format.${f}`)} go={false} on={format === f} onClick={() => setFormat(f)} end={format === f && <Ic n="check" size={22} w={2.4} />} />)}</List>
        <a className="u-btn main" href={`/print/qr?format=${format}`} target="_blank" rel="noopener" data-testid="qr-print">{t('grow.qr.print')}</a>
        <a className="u-btn text" href={url} target="_blank" rel="noopener">{t('grow.qr.preview')}</a>
      </div>
    </Sheet>
  );
}

function UpiSheet({ upi, onClose, onSaved }: { upi: string | null; onClose: () => void; onSaved: () => void }) {
  const { t } = useI18n();
  const [v, setV] = useState(upi ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api('/growth/upi', { method: 'PATCH', body: { upiId: v.trim() || null } });
      onSaved();
    } catch (x) {
      setError((x as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <Sheet title={t('grow.o.upi')} onClose={onClose}>
      <form className="u-stack" onSubmit={save}>
        <Field label={t('grow.qr.upi_label')} hint={t('grow.qr.upi_help')}><input className="u-input" value={v} onChange={(e) => setV(e.target.value)} placeholder="yourshop@okaxis" autoCapitalize="none" autoCorrect="off" autoFocus data-testid="qr-upi" /></Field>
        {error && <p className="u-err">{error}</p>}
        <Btn type="submit" disabled={busy || v.trim() === (upi ?? '')}>{t('common.save')}</Btn>
      </form>
    </Sheet>
  );
}

function InviteSheet({ data, onClose }: { data: Referral; onClose: () => void }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <Sheet title={t('grow.month')} onClose={onClose} testId="invite-sheet">
      <div className="u-stack">
        <Small>{t('grow.refer.sub', { days: data.days })}</Small>
        <input className="u-input" readOnly value={data.link} aria-label={t('grow.refer.link')} onFocus={(e) => e.target.select()} data-testid="refer-link" />
        <a className="u-btn main" href={data.whatsapp} target="_blank" rel="noopener" data-testid="refer-whatsapp">{t('grow.refer.whatsapp')}</a>
        <Btn kind="soft" onClick={() => navigator.clipboard?.writeText(data.link).then(() => setCopied(true))}>{copied ? t('team.copied') : t('team.copy')}</Btn>
        <Small>{t('grow.refer.fine')}</Small>
      </div>
    </Sheet>
  );
}
