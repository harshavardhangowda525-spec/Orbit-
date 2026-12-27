'use client';

import './connections.css';
import { useEffect, useState } from 'react';
import { DEFAULT_PLANS, planAllowsPower } from '@orbit/shared';
import { api, ApiError } from '@/lib/api';
import { useBridgeNav } from '@/lib/bridge-nav';
import { useI18n } from '@/lib/i18n';
import { MetaNotReady, PAGE_PICK, pagesLogin, preferRedirect, preloadMeta, startInstagramLogin, startMetaRedirect, whatsappSignup, type MetaFlow, type MetaSetup } from '@/lib/meta';
import { useLoad } from '@/lib/useLoad';
import { HoldDialog } from '@/components/premium/HoldButton';
import { BarHead } from '@/components/ui/Head';
import { Btn, Chip, Field, List, Note, Page, Pill, Row, Sec, Sheet, Small, Tile, type IconName } from '@/components/ui/Ui';
import { VoxPanel } from '@/components/VoxPanel';
import { MetaConnectForm, PagePicker, RazorpayForm, SmsConnectForm, WhatsAppTemplateForm, type MetaType } from './Forms';

interface Power {
  type: string; available: boolean; onPlan: boolean; form: 'meta' | 'microsoft' | 'sms' | 'razorpay' | 'zoho' | 'exotel' | null;
  connection: { id: string; status: string; account: string | null; error: string | null; settings?: { url?: string; locations?: { name: string; title: string }[]; templateName?: string; templateLanguage?: string } } | null;
}
/** What to connect first, then by what it is for. */
const GROUPS: [string, string[]][] = [
  ['start', ['whatsapp', 'instagram', 'google_calendar']],
  ['paid', ['razorpay']],
  ['messages', ['messenger', 'gmail', 'outlook', 'outlook_calendar', 'sms', 'phone']],
  ['records', ['google_sheets', 'zoho_books', 'google_business_profile']],
];
const ICON: Record<string, IconName> = { whatsapp: 'chat', instagram: 'cam', google_calendar: 'cal', razorpay: 'money', messenger: 'chat', gmail: 'doc', outlook: 'doc', outlook_calendar: 'cal', sms: 'kb', phone: 'phone', google_sheets: 'doc', zoho_books: 'doc', google_business_profile: 'star' };
type Open = { type: string; how: 'manage' | 'form' | 'template' };

/** Connections: the services Orbit works through. One button each; details and forms open in a sheet. */
export function PowersView({ result, resultPower }: { result: string | null; resultPower: string | null }) {
  const { t } = useI18n();
  const { go, back, phone } = useBridgeNav();
  const { data, error, reload } = useLoad<Power[]>('/powers');
  const { data: metaSetup } = useLoad<MetaSetup>('/channels/meta/setup');
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ type: string; text: string } | null>(null);
  const [cutting, setCutting] = useState<{ id: string; type: string } | null>(null);
  const [pagePick, setPagePick] = useState<{ selection: string; pages: { id: string; name: string; instagram: { id: string; username: string | null } | null }[]; want: 'messenger' | 'instagram'; only?: 'instagram' } | null>(null);
  useEffect(() => preloadMeta(metaSetup), [metaSetup]);
  // Back from Meta's sign-in page (phones): the Pages the owner shared, to pick from.
  useEffect(() => {
    const raw = sessionStorage.getItem(PAGE_PICK);
    if (!raw) return;
    sessionStorage.removeItem(PAGE_PICK);
    try { setPagePick(JSON.parse(raw)); } catch { /* ignore */ }
  }, []);
  const find = (type: string) => data?.find((x) => x.type === type);
  const oneClick = (type: string) => !!metaSetup && (type === 'whatsapp' ? metaSetup.oneClick.whatsapp : metaSetup.oneClick.pages || (type === 'instagram' && metaSetup.oneClick.instagram));
  const done = () => { setOpen(null); void reload(); };

  const connectMeta = async (type: string) => {
    if (type === 'instagram' && metaSetup!.oneClick.instagram) return startInstagramLogin(metaSetup!);
    if (preferRedirect()) return startMetaRedirect(metaSetup!, type as MetaFlow);
    try {
      if (type === 'whatsapp') {
        await api('/channels/whatsapp/signup', { body: await whatsappSignup(metaSetup!) });
        await reload();
      } else {
        const code = await pagesLogin(metaSetup!);
        const r = await api<{ selection: string; pages: any[] }>('/channels/pages/login', { body: { code } });
        setPagePick({ ...r, want: type as 'messenger' | 'instagram' });
      }
    } catch (e) {
      // Never silent: a closed or blocked window says so, with what to do next.
      const text = e instanceof MetaNotReady ? t('meta.loading') : (e as Error).message === 'cancelled' ? t(type === 'whatsapp' ? 'meta.window_closed' : 'meta.pages_window_closed') : (e as ApiError).message;
      setMsg({ type, text });
    }
    setBusy(null);
  };
  const connect = async (p: Power) => {
    const { type } = p;
    setMsg(null);
    if (['sms', 'razorpay', 'exotel'].includes(p.form ?? '') || (p.form === 'meta' && !oneClick(type))) return setOpen({ type, how: 'form' });
    setBusy(type);
    if (p.form === 'meta') return connectMeta(type);
    try {
      const at: Record<string, string> = { outlook: '/channels/outlook/connect', outlook_calendar: '/channels/outlook-calendar/connect', zoho_books: '/ledger/zoho/connect' };
      window.location.href = (await api<{ url: string }>(at[type] ?? `/powers/${type}/connect`, { body: {} })).url;
    } catch (e) {
      setMsg({ type, text: (e as ApiError).message });
      setBusy(null);
    }
  };
  const pickLocation = async (location: string) => {
    const type = 'google_business_profile';
    setBusy(type);
    setMsg(null);
    await api('/reviews/location', { body: { location } }).catch((e) => setMsg({ type, text: (e as ApiError).message }));
    setBusy(null);
    void reload();
  };
  const disconnect = async (id: string, type: string) => {
    setCutting(null);
    setOpen(null);
    setBusy(type);
    await api(`/powers/${id}`, { method: 'DELETE' }).catch((e) => setMsg({ type, text: (e as ApiError).message }));
    setBusy(null);
    void reload();
  };

  const line = (p: Power) => {
    const { type, connection: c } = p;
    const on = c?.status === 'connected';
    const name = t(`conn.${type}`);
    const plan = DEFAULT_PLANS.find((x) => planAllowsPower(x.features, type))?.name ?? 'Pro';
    const trouble = c?.status === 'error' ? t('powers.reconnect_needed') : on && c.error === 'sync_failed' ? t('powers.sync_failed') : null;
    const sheet = type === 'google_sheets' && on && c.settings?.url?.startsWith('https://docs.google.com/') ? c.settings.url : null;
    const places = type === 'google_business_profile' && on ? c.settings?.locations ?? [] : [];
    const manage = on || (type === 'phone' && p.onPlan && p.available);
    const end = on ? <Chip tone="ok">{t('conn.on')}</Chip>
      : !p.available ? <Note>{c?.status === 'pending' ? t('powers.pending') : t('conn.not_yet')}</Note>
      : !p.onPlan ? <Chip>{plan}</Chip>
      : <Pill kind={type === 'whatsapp' ? 'main' : 'line'} disabled={busy === type} onClick={(e) => { e.stopPropagation(); void connect(p); }} aria-label={t('conn.connect', { power: name })}>{t(c?.status === 'error' ? 'powers.reconnect' : 'powers.connect')}</Pill>;
    const extra = (
      <>
        {trouble && <span className="cn-warn">{trouble}</span>}
        {msg?.type === type && <span className="cn-warn" role="alert">{msg.text}</span>}
      </>
    );
    return (
      <div key={type} data-power={type}>
        <Row lead={<Tile n={ICON[type] ?? 'bolt'} />} t={name} sub={on && c.account ? c.account : t(`conn.${type}.sub`)} dim={!p.available} end={end}
          go={on || (p.available && !p.onPlan)} onClick={on ? () => setOpen({ type, how: 'manage' }) : p.available && !p.onPlan ? () => go({ view: 'plan' }) : undefined}>{extra}</Row>
        {sheet && <a className="cn-under" href={sheet} target="_blank" rel="noopener noreferrer">{t('powers.open_sheet')}</a>}
        {places.length > 0 && (
          <div className="cn-pick"><Field label={t('powers.pick_location')}>
            <select className="u-input" value="" disabled={busy === type} onChange={(e) => pickLocation(e.target.value)}>
              <option value="" disabled>{t('powers.pick_location.choose')}</option>
              {places.map((l) => <option key={l.name} value={l.name}>{l.title}</option>)}
            </select>
          </Field></div>
        )}
        {manage && type === 'phone' && !on && <button type="button" className="cn-under" onClick={() => setOpen({ type, how: 'form' })}>{t('vox.open')}</button>}
      </div>
    );
  };
  const group = ([key, types]: [string, string[]]) => {
    const rows = types.map(find).filter((p): p is Power => !!p);
    return rows.length > 0 && <Sec key={key} title={t(`conn.g.${key}`)}><List>{rows.map(line)}</List></Sec>;
  };
  const meta = (data ?? []).filter((p) => p.form === 'meta' && p.available && p.onPlan && p.connection?.status !== 'connected' && oneClick(p.type));
  const byHand = meta.length > 0 && <Sec title={t('conn.by_hand')}><List>{meta.map((p) => <Row key={p.type} plain t={t(`conn.${p.type}`)} onClick={() => setOpen({ type: p.type, how: 'form' })} data-by-hand={p.type} />)}</List></Sec>;
  const cur = open && find(open.type);
  const wa = cur?.connection?.settings;
  return (
    <Page data-testid="connections">
      <BarHead root title={t('nav.powers')} onBack={back} />
      {result && <p className={result === 'connected' ? 'u-okmsg' : 'u-strip'} role="status">{t(`powers.result.${result}`, { power: resultPower ? t(`power.${resultPower}`) : '' })}</p>}
      {error && <p className="u-err">{error}</p>}
      {!data && !error && <div className="u-sk" style={{ height: 420 }} aria-busy="true" />}
      {data && (phone ? <>{GROUPS.map(group)}{byHand}</> : (
        <div className="u-cols half"><div className="u-col">{GROUPS.slice(0, 2).map(group)}{byHand}</div><div className="u-col">{GROUPS.slice(2).map(group)}</div></div>
      ))}
      {open && cur && (
        <Sheet title={t(`conn.${open.type}`)} onClose={() => { setOpen(null); void reload(); }} testId="power-sheet">
          {open.how === 'manage' && (
            <div className="u-stack">
              <Small>{cur.connection?.account ? t('conn.connected_as', { account: cur.connection.account }) : t(`power.${open.type}.what`)}</Small>
              {open.type === 'whatsapp' && <List className="in"><Row t={t('conn.template')} sub={wa?.templateName ?? t('conn.template_none')} onClick={() => setOpen({ type: open.type, how: 'template' })} /></List>}
              {open.type === 'phone' && <VoxPanel onChange={reload} />}
              <Btn kind="bad" onClick={() => setCutting({ id: cur.connection!.id, type: open.type })}>{t('powers.disconnect')}</Btn>
            </div>
          )}
          {open.how === 'template' && <WhatsAppTemplateForm current={wa ?? {}} onDone={done} />}
          {open.how === 'form' && (cur.form === 'meta' ? <MetaConnectForm type={open.type as MetaType} onDone={done} onCancel={() => setOpen(null)} />
            : cur.form === 'sms' ? <SmsConnectForm onDone={done} onCancel={() => setOpen(null)} />
            : cur.form === 'razorpay' ? <RazorpayForm onDone={done} onCancel={() => setOpen(null)} />
            : <VoxPanel onChange={reload} />)}
        </Sheet>
      )}
      {pagePick && data && <Sheet title={t(pagePick.only ? 'meta.pick_ig' : 'meta.pick_page')} onClose={() => setPagePick(null)}><PagePicker pick={pagePick} allowMessenger={!!find('messenger')?.onPlan} allowInstagram={!!find('instagram')?.onPlan} onDone={() => { setPagePick(null); void reload(); }} onCancel={() => setPagePick(null)} /></Sheet>}
      {cutting && <HoldDialog title={t(`conn.${cutting.type}`)} body={t('powers.confirm_disconnect', { power: t(`power.${cutting.type}`) })} action={t('powers.hold_disconnect')} onConfirm={() => void disconnect(cutting.id, cutting.type)} onClose={() => setCutting(null)} />}
    </Page>
  );
}
