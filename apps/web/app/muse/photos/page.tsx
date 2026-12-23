'use client';

import { useEffect, useState } from 'react';
import type { Sentence } from '@orbit/shared';
import { api, apiUpload, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { preparePhotos } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { tintsFor, useMuse, type MusePhoto } from '@/components/muse/data';
import { Camera, MusePage, Note, Plus, Thumb, Tick, Wait } from '@/components/muse/parts';

interface Ask { key: string; title: Sentence; tip: Sentence }

/** The owner's own photos: the two Muse needs most, then everything it may use. */
export default function MusePhotos() {
  const { t, ts } = useI18n();
  const { me } = useSession();
  const { data, error, reload } = useMuse<{ onPlan: boolean; photos: MusePhoto[]; asks: Ask[]; whatsapp: boolean }>(me ? '/muse/photos' : null);
  const [asks, setAsks] = useState<Ask[] | null>(null); // kept from the first look, so a tick stays where it was tapped
  const [got, setGot] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => { if (data) setAsks((a) => a ?? data.asks); }, [data]);

  const add = async (input: HTMLInputElement, ask?: string) => {
    const files = [...(input.files ?? [])];
    input.value = '';
    if (!files.length) return;
    setBusy(ask ?? 'add');
    setProblem(null);
    try {
      const ready = await preparePhotos(files.filter((f) => f.type.startsWith('image/')));
      const q = new URLSearchParams({ tints: JSON.stringify(await tintsFor(ready)), ...(ask ? { ask } : {}) });
      await apiUpload(`/muse/photos?${q}`, ready);
      if (ask) setGot((g) => [...g, ask]);
      await reload();
    } catch (e) {
      setProblem(e instanceof ApiError ? e.message : t('chat.error'));
    }
    setBusy(null);
  };
  const remove = async (id: string) => {
    setOpen(null);
    await api(`/muse/photos/${id}`, { method: 'DELETE' }).catch((e) => setProblem((e as ApiError).message));
    await reload();
  };
  const left = (asks ?? []).filter((a) => !got.includes(a.key)).length;
  return (
    <MusePage title={t('muse.ph.title')} sub={t('muse.ph.sub')} back="/muse" wide testid="muse-photos">
      {!data ? <Wait error={error} retry={reload} /> : (
        <>
          {!!asks?.length && (
            <>
              <h2>{left ? t('muse.ph.needs', { count: left }) : t('muse.r.done')}</h2>
              <div className="mu-card mu-asks">
                {asks.map((a) => {
                  const done = got.includes(a.key);
                  return (
                    <div key={a.key}>
                      <span><b>{ts(a.title)}</b><small>{done ? t('muse.ph.thanks') : ts(a.tip)}</small></span>
                      <label className={`mu-cam ${done ? 'got' : ''} ${busy === a.key ? 'busy' : ''}`}>
                        {done ? <Tick /> : <Camera />}
                        <input type="file" accept="image/*" capture="environment" disabled={!!busy || done} onChange={(e) => add(e.target, a.key)} aria-label={t(done ? 'muse.ph.added' : 'muse.ph.take', { label: ts(a.title) })} data-testid="ask-photo" />
                      </label>
                    </div>
                  );
                })}
              </div>
            </>
          )}
          <Note>{t('muse.ph.face')}</Note>
          {problem && <p className="mu-err" role="alert">{problem}</p>}
          <div className="mu-row"><h2>{t('muse.ph.ready')}</h2><span>{t('muse.ph.count', { count: data.photos.length })}</span></div>
          <div className="mu-grid">
            {data.photos.map((p) => (
              <div key={p.id} className="mu-tile" data-testid="photo-tile">
                <button type="button" className="mu-tile" style={{ width: '100%' }} onClick={() => setOpen(open === p.id ? null : p.id)} aria-label={p.label ?? t('muse.ph.photo')} aria-expanded={open === p.id}><Thumb fileId={p.fileId} alt="" /></button>
                {open === p.id && <button type="button" className="mu-rm" onClick={() => remove(p.id)}>{t('muse.ph.remove')}</button>}
              </div>
            ))}
            <label className={`mu-add ${busy === 'add' ? 'busy' : ''}`}><Plus /><input type="file" accept="image/*" multiple disabled={!!busy} onChange={(e) => add(e.target)} aria-label={t('muse.ph.add')} data-testid="add-photos" /></label>
          </div>
          <div className="mu-grow" />
          {data.whatsapp && <p className="mu-foot">{t('muse.ph.wa')}</p>}
        </>
      )}
    </MusePage>
  );
}
