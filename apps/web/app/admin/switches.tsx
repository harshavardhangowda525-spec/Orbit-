'use client';

import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { useToast } from '@/components/motion/Kit';
import { Toggle, useLoad, type OnError } from './lib';

interface Flag { key: string; description: string | null; enabled: boolean; allow: string[]; deny: string[] }

/** Feature switches and the maintenance banner, as iOS toggles. Only an owner flips them. */
export function Switches({ onError, role }: { onError: OnError; role: string }) {
  const { data: settings, load: reloadS } = useLoad<Record<string, any>>('/admin/settings', onError);
  const { data: flags, setData: setFlags, load: reloadF } = useLoad<Flag[]>('/admin/features', onError);
  const owner = role === 'owner';
  const toast = useToast();
  const m = settings?.maintenance ?? { on: false, message: '', blockWrites: false };
  const [msg, setMsg] = useState('');
  useEffect(() => setMsg(m.message ?? ''), [m.message]);
  const [fresh, setFresh] = useState({ key: '', description: '' });

  const setMaint = async (v: object, title: string) => {
    onError(null);
    try {
      await api('/admin/settings/maintenance', { method: 'PUT', body: { value: { ...m, ...v } }, business: false });
      toast.show({ title, sub: 'Live for every business in about 10 seconds', color: '#1E9E5A' });
      reloadS();
    } catch (e) {
      onError((e as ApiError).message);
    }
  };
  const flip = async (f: Flag, enabled: boolean) => {
    onError(null);
    setFlags((xs) => (xs ?? []).map((x) => (x.key === f.key ? { ...x, enabled } : x)));
    try {
      await api(`/admin/features/${f.key}`, { method: 'PUT', body: { enabled, allow: f.allow, deny: f.deny }, business: false });
      toast.show({ title: `${f.description || f.key} ${enabled ? 'on' : 'off'}`, sub: 'Logged in the audit log', color: enabled ? '#1E9E5A' : '#6C6C74' });
    } catch (e) {
      onError((e as ApiError).message);
      reloadF();
    }
  };
  const add = async () => {
    try {
      await api(`/admin/features/${fresh.key}`, { method: 'PUT', body: { enabled: false, description: fresh.description }, business: false });
      setFresh({ key: '', description: '' });
      reloadF();
    } catch (e) {
      onError((e as ApiError).message);
    }
  };

  return (
    <>
      <header className="la-head la-rv">
        <div>
          <div className="la-kicker">{owner ? 'Changes go live in about 10 seconds' : 'Only an owner can flip these'}</div>
          <h1>Switches</h1>
        </div>
      </header>
      <div className="la-switches">
        <section className="la-rv" aria-label="Maintenance">
          <div className="la-group-title"><h2>Maintenance</h2><span className="la-sub">Every business sees this</span></div>
          <div className="la-group">
            <div className="la-srow"><div><b>Show the banner</b><span>A note at the top of every owner’s app</span></div><Toggle label="Show the banner" checked={!!m.on} disabled={!owner} onChange={(v) => setMaint({ on: v }, v ? 'Banner on' : 'Banner off')} /></div>
            <div className="la-srow"><div><b>Pause changes</b><span>Businesses can look but not change anything</span></div><Toggle label="Pause changes" checked={!!m.blockWrites} disabled={!owner} onChange={(v) => setMaint({ blockWrites: v }, v ? 'Changes paused for businesses' : 'Changes allowed again')} /></div>
            <div className="la-srow"><div><b>Banner message</b><input aria-label="Banner message" disabled={!owner} value={msg} placeholder="We're upgrading Orbit tonight, 11pm–12am" onChange={(e) => setMsg(e.target.value)}
              onBlur={() => owner && msg !== (m.message ?? '') && setMaint({ message: msg }, 'Banner message saved')} /></div></div>
          </div>
        </section>
        <section className="la-rv" aria-label="Feature switches">
          <div className="la-group-title"><h2>Features</h2><span className="la-sub">{(flags ?? []).filter((f) => f.enabled).length} of {(flags ?? []).length} on</span></div>
          <div className="la-group">
            {(flags ?? []).map((f) => (
              <div key={f.key} className="la-srow">
                <div>
                  <b>{f.description || f.key}</b>
                  <span className="mono">{f.key}{f.allow.length ? ` · always on for ${f.allow.length}` : ''}{f.deny.length ? ` · off for ${f.deny.length}` : ''}</span>
                </div>
                <Toggle label={f.description || f.key} checked={f.enabled} disabled={!owner} onChange={(v) => flip(f, v)} />
              </div>
            ))}
            {flags && !flags.length && <div className="la-srow"><div><span>No feature switches yet.</span></div></div>}
            {owner && (
              <div className="la-srow" style={{ gap: 8 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 8 }}>
                  <input aria-label="New switch key" placeholder="feature.key" value={fresh.key} onChange={(e) => setFresh({ ...fresh, key: e.target.value.trim() })} />
                  <input aria-label="What it does" placeholder="What it does" value={fresh.description} onChange={(e) => setFresh({ ...fresh, description: e.target.value })} />
                </div>
                <button className="la-btn small" disabled={!fresh.key} onClick={add}>Add</button>
              </div>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
