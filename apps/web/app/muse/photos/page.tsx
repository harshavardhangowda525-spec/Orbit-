'use client';

import { useEffect, useState } from 'react';
import type { Sentence } from '@orbit/shared';
import { api, apiUpload, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { preparePhotos } from '@/lib/photos';
import { useSession } from '@/lib/session';
import { tintsFor, useMuse, type MusePhoto } from '@/components/muse/data';
import { MusePage, Thumb, Wait } from '@/components/muse/parts';
import { Ic, List, Row, Sec, Small } from '@/components/ui/Ui';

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
    <MusePage title={t('muse.ph.title')} back="/muse" testid="muse-photos">
      {!data ? <Wait error={error} retry={reload} /> : (
        <>
          <div className="u-stack">
            <label className={`u-btn main mu-file u-narrow ${busy === 'add' ? 'busy' : ''}`}><Ic n="plus" size={20} />{busy === 'add' ? t('common.wait') : t('muse.add_photos')}<input type="file" accept="image/*" multiple disabled={!!busy} onChange={(e) => add(e.target)} aria-label={t('muse.ph.add')} data-testid="add-photos" /></label>
            <Small>{t('muse.ph.note')} {t('muse.ph.face')}{data.whatsapp ? ` ${t('muse.ph.wa')}` : ''}</Small>
          </div>
          {problem && <p className="u-err" role="alert">{problem}</p>}
          {!!asks?.length && (
            <Sec title={left ? t('muse.ph.needs', { count: left }) : t('muse.r.done')} className="u-narrow">
              <List>
                {asks.map((a) => {
                  const done = got.includes(a.key);
                  return (
                    <Row key={a.key} t={ts(a.title)} sub={done ? t('muse.ph.thanks') : ts(a.tip)} end={
                      <label className={`mu-cam mu-file ${done ? 'got' : ''} ${busy === a.key ? 'busy' : ''}`}>
                        <Ic n={done ? 'check' : 'cam'} size={22} />
                        <input type="file" accept="image/*" capture="environment" disabled={!!busy || done} onChange={(e) => add(e.target, a.key)} aria-label={t(done ? 'muse.ph.added' : 'muse.ph.take', { label: ts(a.title) })} data-testid="ask-photo" />
                      </label>
                    } />
                  );
                })}
              </List>
            </Sec>
          )}
          {data.photos.length > 0 && (
            <Sec title={t('muse.ph.ready')} end={String(data.photos.length)}>
              <div className="mu-grid">
                {data.photos.map((p) => (
                  <div key={p.id} className="mu-tile" data-testid="photo-tile">
                    <button type="button" onClick={() => setOpen(open === p.id ? null : p.id)} aria-label={p.label ?? t('muse.ph.photo')} aria-expanded={open === p.id}><Thumb fileId={p.fileId} alt="" /></button>
                    {open === p.id && <button type="button" className="mu-rm" onClick={() => remove(p.id)}>{t('muse.ph.remove')}</button>}
                  </div>
                ))}
              </div>
            </Sec>
          )}
        </>
      )}
    </MusePage>
  );
}
