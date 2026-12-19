'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Reorder, useDragControls, useMotionValue, useTransform, useVelocity } from 'motion/react';
import { haptic, useToast } from '@/components/motion/Kit';
import { WEEKDAYS, type WeeklyHours } from '@orbit/shared';
import { api, apiUpload, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { preparePhotos } from '@/lib/photos';
import { PhotoButtons, Scanning, SnapPriceList } from './SnapPriceList';
import './snap.css';

interface Service { id: string; name: string; nameEn: string | null; price: number | null; priceType: string; priceMax: number | null; durationMin: number }

/** Details → Services: the list, and Snap to add from a photo of the price board. */
export function ServicesCard() {
  const { t, money } = useI18n();
  const [list, setList] = useState<Service[] | null>(null);
  const [mode, setMode] = useState<'list' | 'snap' | 'details'>('list');
  const load = useCallback(() => api<Service[]>('/snap/services').then(setList).catch(() => setList([])), []);
  useEffect(() => void load(), [load]);
  const toast = useToast();
  const saved = useRef<string>('');
  // Drag to reorder: Aria quotes the price list in this order.
  const saveOrder = useCallback(async (l: Service[]) => {
    const ids = l.map((x) => x.id);
    if (ids.join() === saved.current) return;
    try {
      await api('/snap/services/order', { method: 'PATCH', body: { ids } });
      saved.current = ids.join();
      toast.show({ title: t('motion.order_saved'), sub: t('motion.order_saved_sub') });
    } catch (e) {
      toast.show({ title: (e as ApiError).message });
    }
  }, [t, toast]);
  useEffect(() => {
    if (list && !saved.current) saved.current = list.map((x) => x.id).join();
  }, [list]);
  const move = (i: number, d: number) => {
    if (!list || i + d < 0 || i + d >= list.length) return;
    const l = [...list];
    [l[i], l[i + d]] = [l[i + d], l[i]];
    setList(l);
    saveOrder(l);
  };
  const price = (s: Service) =>
    s.price == null ? t('snap.on_request') : s.priceType === 'range' && s.priceMax ? `${money(s.price)} – ${money(s.priceMax)}` : s.priceType === 'from' ? `${t('snap.from')} ${money(s.price)}` : s.priceType === 'per_hour' ? `${money(s.price)} ${t('snap.per_hour')}` : money(s.price);

  return (
    <section className="stack" data-testid="services-card">
      <div className="row between"><h2 style={{ margin: 0 }}>{t('snap.services')}</h2></div>
      {mode === 'snap' ? (
        <SnapPriceList onDone={() => { setMode('list'); load(); }} onCancel={() => setMode('list')} />
      ) : mode === 'details' ? (
        <SnapDetails onDone={() => setMode('list')} />
      ) : (
        <>
          <button className="btn snap-cta block" onClick={() => setMode('snap')} data-testid="details-snap">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 8h3l2-3h6l2 3h3v11H4z" /><circle cx="12" cy="13" r="3.6" /></svg>
            <span><b>{t('snap.snap')}</b><small>{t('snap.cta_sub')}</small></span>
          </button>
          <div className="card">
            {list && list.length === 0 && <p className="muted">{t('snap.no_services')}</p>}
            {list && list.length > 0 && (
              <Reorder.Group as="ol" axis="y" values={list} onReorder={setList} className="mk-reorder" aria-label={t('snap.services')}>
                {list.map((s, i) => (
                  <ServiceRow key={s.id} s={s} price={price(s)} last={i === list.length - 1} onSettle={() => saveOrder(list)} onMove={(d) => move(i, d)} />
                ))}
              </Reorder.Group>
            )}
          </div>
          <button className="link-btn small" style={{ alignSelf: 'flex-start' }} onClick={() => setMode('details')}>{t('snap.card_cta')}</button>
        </>
      )}
    </section>
  );
}

/** One price-list row. Hold the grip to lift it (it rises, tilts with your speed and casts a deeper shadow). */
function ServiceRow({ s, price, last, onSettle, onMove }: { s: Service; price: string; last: boolean; onSettle: () => void; onMove: (d: number) => void }) {
  const { t } = useI18n();
  const controls = useDragControls();
  const y = useMotionValue(0);
  const rotate = useTransform(useVelocity(y), [-1600, 0, 1600], [-2.5, 0, 2.5], { clamp: true });
  return (
    <Reorder.Item
      value={s}
      as="li"
      dragListener={false}
      dragControls={controls}
      className="list-item mk-lift"
      style={{ y, rotate, borderBottom: last ? 0 : undefined }}
      whileDrag={{ scale: 1.035, zIndex: 5, borderRadius: 16, backgroundColor: 'var(--surface, #fff)', boxShadow: '0 28px 48px -18px rgba(20,40,90,.45), 0 8px 16px -8px rgba(20,40,90,.2)' }}
      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
      onDragStart={() => haptic(6)}
      onDragEnd={onSettle}
    >
      <div className="grow">
        <b>{s.name}</b>
        {s.nameEn && <div className="small muted">{s.nameEn}</div>}
      </div>
      <span className="small muted">{t('snap.minutes_n', { count: s.durationMin })}</span>
      <b style={{ minWidth: 90, textAlign: 'right' }}>{price}</b>
      <button
        type="button"
        className="mk-grip"
        aria-label={t('motion.drag_hint', { name: s.name })}
        onPointerDown={(e) => controls.start(e)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            onMove(e.key === 'ArrowUp' ? -1 : 1);
            requestAnimationFrame(() => (document.activeElement as HTMLElement | null)?.focus());
          }
        }}
      >
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden><circle cx="5" cy="3" r="1.4" /><circle cx="11" cy="3" r="1.4" /><circle cx="5" cy="8" r="1.4" /><circle cx="11" cy="8" r="1.4" /><circle cx="5" cy="13" r="1.4" /><circle cx="11" cy="13" r="1.4" /></svg>
      </button>
    </Reorder.Item>
  );
}

type Found = { name?: string | null; phone?: string | null; address?: string | null; hours?: WeeklyHours | null };

/** A business card, signboard or hours board: tick what to keep. */
export function SnapDetails({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const [state, setState] = useState<{ s: 'pick' } | { s: 'reading'; preview: string | null } | { s: 'review'; id: string; found: Found } | { s: 'problem'; problem: string }>({ s: 'pick' });
  const [keep, setKeep] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  async function read(files: File[], kind: 'card' | 'hours') {
    setError(null);
    const preview = files[0]?.type.startsWith('image/') ? URL.createObjectURL(files[0]) : null;
    setState({ s: 'reading', preview });
    try {
      const { ids } = await apiUpload<{ ids: string[] }>(`/files?purpose=${kind}`, await preparePhotos(files));
      const r = await api<{ id: string; problem: string | null; result?: Found }>('/snap', { body: { kind, fileIds: ids } });
      if (r.problem || !r.result) return setState({ s: 'problem', problem: r.problem ?? 'unreadable' });
      setKeep(Object.fromEntries(Object.entries(r.result).filter(([k, v]) => v && k !== 'confidence').map(([k]) => [k, true])));
      setState({ s: 'review', id: r.id, found: r.result });
    } catch (e) {
      setError((e as ApiError).message);
      setState({ s: 'pick' });
    }
  }
  async function save() {
    if (state.s !== 'review') return;
    const f = state.found;
    try {
      await api(`/snap/${state.id}/details`, { body: Object.fromEntries((['name', 'phone', 'address', 'hours'] as const).filter((k) => keep[k] && f[k]).map((k) => [k, f[k]])) });
      onDone();
    } catch (e) {
      setError((e as ApiError).message);
    }
  }

  return (
    <section className="snap card stack" data-testid="snap-details">
      {state.s === 'pick' && (
        <>
          <h3 style={{ margin: 0 }}>{t('snap.card_title')}</h3>
          <p className="muted small" style={{ margin: 0 }}>{t('snap.card_sub')}</p>
          <PhotoButtons onFiles={(f) => read(f, 'card')} snapLabel={t('snap.card_snap')} uploadLabel={t('snap.upload')} />
          <PhotoButtons onFiles={(f) => read(f, 'hours')} snapLabel={t('snap.hours_snap')} uploadLabel={t('snap.upload')} />
          <button className="link-btn small" onClick={onDone}>{t('common.cancel')}</button>
        </>
      )}
      {state.s === 'reading' && <Scanning preview={state.preview} label={t('snap.reading_details')} />}
      {state.s === 'problem' && (
        <>
          <p role="alert"><b>{t(`snap.problem.${state.problem}`)}</b></p>
          <p className="small muted">{t('snap.tips')}</p>
          <button className="btn" onClick={() => setState({ s: 'pick' })}>{t('snap.retake')}</button>
        </>
      )}
      {state.s === 'review' && (
        <>
          <h3 style={{ margin: 0 }}>{t('snap.details_found')}</h3>
          {(['name', 'phone', 'address'] as const).filter((k) => state.found[k]).map((k) => (
            <label key={k} className="check-line">
              <input type="checkbox" checked={!!keep[k]} onChange={(e) => setKeep({ ...keep, [k]: e.target.checked })} />
              <span><small className="muted">{t(`snap.field.${k}`)}</small><br />{state.found[k]}</span>
            </label>
          ))}
          {state.found.hours && (
            <label className="check-line">
              <input type="checkbox" checked={!!keep.hours} onChange={(e) => setKeep({ ...keep, hours: e.target.checked })} />
              <span>
                <small className="muted">{t('snap.field.hours')}</small>
                {WEEKDAYS.map((d) => <span key={d} className="small" style={{ display: 'block' }}>{t(`weekday.${d}`)}: {state.found.hours![d].open ? state.found.hours![d].ranges.map((r) => `${r.from}–${r.to}`).join(', ') : t('common.closed')}</span>)}
              </span>
            </label>
          )}
          <div className="snap-actions">
            <button className="btn primary" onClick={save} disabled={!Object.values(keep).some(Boolean)}>{t('snap.save_details')}</button>
            <button className="btn" onClick={onDone}>{t('common.cancel')}</button>
          </div>
        </>
      )}
      {error && <p className="error small">{error}</p>}
    </section>
  );
}
