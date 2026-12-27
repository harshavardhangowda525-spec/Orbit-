'use client';

import { useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';

export type MetaType = 'whatsapp' | 'messenger' | 'instagram';
const META_FIELDS: Record<MetaType, { key: string; label: string; hint: string; secret?: boolean; optional?: boolean }[]> = {
  whatsapp: [
    { key: 'phoneNumberId', label: 'meta.f.phone_number_id', hint: 'meta.h.phone_number_id' },
    { key: 'wabaId', label: 'meta.f.waba_id', hint: 'meta.h.waba_id' },
    { key: 'accessToken', label: 'meta.f.token', hint: 'meta.h.token_wa', secret: true },
    { key: 'templateName', label: 'meta.f.template', hint: 'meta.h.template', optional: true },
    { key: 'templateLanguage', label: 'meta.f.template_lang', hint: 'meta.h.template_lang', optional: true },
  ],
  messenger: [
    { key: 'pageId', label: 'meta.f.page_id', hint: 'meta.h.page_id' },
    { key: 'accessToken', label: 'meta.f.token', hint: 'meta.h.token_page', secret: true },
  ],
  instagram: [
    { key: 'accessToken', label: 'meta.f.token', hint: 'meta.h.token_ig', secret: true },
    { key: 'pageId', label: 'meta.f.page_id', hint: 'meta.h.page_id_ig', optional: true },
    { key: 'instagramId', label: 'meta.f.instagram_id', hint: 'meta.h.instagram_id', optional: true },
  ],
};

/** Connect WhatsApp / Messenger / Instagram: the IDs and token from Meta, with where to find each one. */
export function MetaConnectForm({ type, onDone, onCancel }: { type: MetaType; onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [v, setV] = useState<Record<string, string>>(type === 'whatsapp' ? { templateLanguage: 'en' } : {});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api(`/channels/${type}/connect`, { body: v });
      onDone();
    } catch (x) {
      setErr((x as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="cn-form u-stack" onSubmit={submit} data-testid={`connect-${type}`}>
      <details className="meta-help">
        <summary>{t('meta.help.title')}</summary>
        <ol>{t(`meta.help.${type}`, { var: '{{1}}' }).split('\n').map((line, i) => <li key={i}>{line}</li>)}</ol>
      </details>
      {META_FIELDS[type].map((f) => (
        <label key={f.key} className="u-field">
          <span>{t(f.label)}{f.optional ? ` (${t('common.optional')})` : ''}</span>
          <input className="u-input" type={f.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} value={v[f.key] ?? ''} required={!f.optional}
            onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
          <small>{t(f.hint, { var: '{{1}}' })}</small>
        </label>
      ))}
      <p className="u-small">{t('meta.secure')}</p>
      {err && <p className="u-err">{err}</p>}
      <div className="cn-acts">
        <button className="u-btn main" disabled={busy}>{busy ? t('common.wait') : t('powers.connect')}</button>
        <button type="button" className="u-btn soft" onClick={onCancel}>{t('meta.cancel')}</button>
      </div>
    </form>
  );
}

/** After Facebook Login: choose the Page and which of its channels to connect. */
export function PagePicker({ pick, allowMessenger, allowInstagram, onDone, onCancel }: {
  pick: { selection: string; pages: { id: string; name: string; instagram: { id: string; username: string | null } | null }[]; want: 'messenger' | 'instagram'; only?: 'instagram' };
  allowMessenger: boolean; allowInstagram: boolean; onDone: () => void; onCancel: () => void;
}) {
  const { t } = useI18n();
  const [pageId, setPageId] = useState(pick.pages[0]?.id ?? '');
  const page = pick.pages.find((x) => x.id === pageId);
  const [messenger, setMessenger] = useState(allowMessenger && pick.want === 'messenger');
  const [instagram, setInstagram] = useState(allowInstagram && (pick.want === 'instagram' || !!pick.pages[0]?.instagram));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      await api('/channels/pages/connect', { body: { selection: pick.selection, pageId, messenger, instagram: instagram && !!page?.instagram } });
      onDone();
    } catch (e) {
      setErr((e as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <div className="cn-form u-stack" data-testid="page-picker">
      <b>{t(pick.only ? 'meta.pick_ig' : 'meta.pick_page')}</b>
      {pick.pages.map((pg) => (
        <label key={pg.id} className="check-line">
          <input type="radio" name="page" checked={pageId === pg.id} onChange={() => setPageId(pg.id)} />
          <span>{pg.name}{pg.instagram?.username ? ` · @${pg.instagram.username}` : ''}</span>
        </label>
      ))}
      {!pick.only && <label className="check-line"><input type="checkbox" checked={messenger} disabled={!allowMessenger} onChange={(e) => setMessenger(e.target.checked)} /> <span>{t('power.messenger')}{allowMessenger ? '' : ` (${t('powers.upgrade')})`}</span></label>}
      {!pick.only && <label className="check-line"><input type="checkbox" checked={instagram && !!page?.instagram} disabled={!allowInstagram || !page?.instagram} onChange={(e) => setInstagram(e.target.checked)} /> <span>{t('power.instagram')}{!page?.instagram ? ` (${t('meta.no_instagram')})` : !allowInstagram ? ` (${t('powers.upgrade')})` : ''}</span></label>}
      {err && <p className="u-err">{err}</p>}
      <div className="cn-acts">
        <button className="u-btn main" disabled={busy || (!messenger && !(instagram && page?.instagram))} onClick={go}>{busy ? t('common.wait') : t('powers.connect')}</button>
        <button className="u-btn soft" onClick={onCancel}>{t('meta.cancel')}</button>
      </div>
    </div>
  );
}

/** The approved WhatsApp template Orbit uses after the 24-hour window (reminders, follow-ups). */
export function WhatsAppTemplateForm({ current, onDone }: { current: { templateName?: string; templateLanguage?: string }; onDone: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState(current.templateName ?? '');
  const [lang, setLang] = useState(current.templateLanguage ?? 'en');
  const [err, setErr] = useState<string | null>(null);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api('/channels/whatsapp/settings', { body: { templateName: name, templateLanguage: lang } });
      onDone();
    } catch (x) {
      setErr((x as ApiError).message);
    }
  };
  return (
    <form className="cn-form u-stack" onSubmit={save}>
      <label className="u-field"><span>{t('meta.f.template')}</span><input className="u-input" value={name} onChange={(e) => setName(e.target.value)} /><small>{t('meta.h.template', { var: '{{1}}' })}</small></label>
      <label className="u-field"><span>{t('meta.f.template_lang')}</span><input className="u-input" value={lang} onChange={(e) => setLang(e.target.value)} /></label>
      {err && <p className="u-err">{err}</p>}
      <div className="cn-acts"><button className="u-btn main">{t('meta.save')}</button><button type="button" className="u-btn soft" onClick={onDone}>{t('meta.cancel')}</button></div>
    </form>
  );
}

/** SMS in India: MSG91 with a DLT-approved template. */
export function SmsConnectForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [v, setV] = useState<Record<string, string>>({ variables: '4' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const fields: { key: string; label: string; hint: string; secret?: boolean }[] = [
    { key: 'authKey', label: 'sms.f.auth_key', hint: 'sms.h.auth_key', secret: true },
    { key: 'senderId', label: 'sms.f.sender', hint: 'sms.h.sender' },
    { key: 'templateId', label: 'sms.f.template', hint: 'sms.h.template' },
    { key: 'variables', label: 'sms.f.variables', hint: 'sms.h.variables' },
  ];
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api('/channels/sms/connect', { body: { ...v, variables: Number(v.variables || 4) } });
      onDone();
    } catch (x) {
      setErr((x as ApiError).message);
      setBusy(false);
    }
  };
  return (
    <form className="cn-form u-stack" onSubmit={submit} data-testid="connect-sms">
      <details className="meta-help">
        <summary>{t('meta.help.title')}</summary>
        <ol>{t('sms.help', { var: '{#var#}' }).split('\n').map((line, i) => <li key={i}>{line}</li>)}</ol>
      </details>
      {fields.map((f) => (
        <label key={f.key} className="u-field">
          <span>{t(f.label)}</span>
          <input className="u-input" type={f.secret ? 'password' : 'text'} inputMode={f.key === 'variables' ? 'numeric' : undefined} autoComplete="off" spellCheck={false} value={v[f.key] ?? ''} required
            onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />
          <small>{t(f.hint, { var: '{#var#}' })}</small>
        </label>
      ))}
      <p className="u-small">{t('sms.one_way')}</p>
      {err && <p className="u-err">{err}</p>}
      <div className="cn-acts">
        <button className="u-btn main" disabled={busy}>{busy ? t('common.wait') : t('powers.connect')}</button>
        <button type="button" className="u-btn soft" onClick={onCancel}>{t('meta.cancel')}</button>
      </div>
    </form>
  );
}

/** Razorpay: the business's own keys; then (optional) the webhook to paste into Razorpay. */
export function RazorpayForm({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [keyId, setKeyId] = useState('');
  const [keySecret, setKeySecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hook, setHook] = useState<{ webhookUrl: string; webhookSecret: string } | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      setHook(await api('/ledger/razorpay/connect', { body: { keyId: keyId.trim(), keySecret: keySecret.trim() } }));
    } catch (x) {
      setErr((x as ApiError).message);
    } finally {
      setBusy(false);
    }
  };
  if (hook) {
    return (
      <div className="cn-form u-stack" data-testid="razorpay-webhook">
        <p className="note small">{t('rzp.connected')}</p>
        <p className="small">{t('rzp.webhook_intro')}</p>
        <label className="u-field"><span>{t('rzp.webhook_url')}</span><input className="u-input" readOnly value={hook.webhookUrl} onFocus={(e) => e.target.select()} /></label>
        <label className="u-field"><span>{t('rzp.webhook_secret')}</span><input className="u-input" readOnly value={hook.webhookSecret} onFocus={(e) => e.target.select()} /></label>
        <p className="u-small">{t('rzp.webhook_steps')}</p>
        <div className="cn-acts"><button className="u-btn main" onClick={onDone}>{t('rzp.done')}</button></div>
      </div>
    );
  }
  return (
    <form className="cn-form u-stack" onSubmit={submit} data-testid="connect-razorpay">
      <details className="meta-help">
        <summary>{t('meta.help.title')}</summary>
        <ol>{t('rzp.help').split('\n').map((line, i) => <li key={i}>{line}</li>)}</ol>
      </details>
      <label className="u-field"><span>Key ID</span><input className="u-input" autoComplete="off" spellCheck={false} placeholder="rzp_live_..." value={keyId} onChange={(e) => setKeyId(e.target.value)} required /></label>
      <label className="u-field"><span>Key Secret</span><input className="u-input" type="password" autoComplete="off" value={keySecret} onChange={(e) => setKeySecret(e.target.value)} required /></label>
      <p className="u-small">{t('meta.secure')}</p>
      {err && <p className="u-err">{err}</p>}
      <div className="cn-acts">
        <button className="u-btn main" disabled={busy}>{busy ? t('common.wait') : t('powers.connect')}</button>
        <button type="button" className="u-btn soft" onClick={onCancel}>{t('meta.cancel')}</button>
      </div>
    </form>
  );
}
