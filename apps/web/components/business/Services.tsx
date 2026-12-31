'use client';

import { useCallback, useRef, useState } from 'react';
import { Reorder, useDragControls, useMotionValue, useTransform, useVelocity } from 'motion/react';
import { haptic, useToast } from '@/components/motion/Kit';
import { api, ApiError } from '@/lib/api';
import { useI18n } from '@/lib/i18n';
import { Btn, Card, Field, List, Row, Sheet, Tile, Val } from '@/components/ui/Ui';

export interface Service { id: string; name: string; nameEn: string | null; price: number | null; priceType: string; priceMax: number | null; durationMin: number }

function usePrice() {
  const { t, money } = useI18n();
  return (s: Service) => (s.price == null ? t('snap.on_request') : s.priceType === 'range' && s.priceMax ? `${money(s.price)} – ${money(s.priceMax)}` : s.priceType === 'from' ? `${t('snap.from')}${money(s.price).replace(/^₹/, '')}` : s.priceType === 'per_hour' ? `${money(s.price)} ${t('snap.per_hour')}` : money(s.price));
}

/** The price list: tap one to change it, or change the order (Aria quotes prices in this order). */
export function ServicesList({ list, setList, onOpen, onPhoto }: { list: Service[] | null; setList: (l: Service[]) => void; onOpen: (s: Service) => void; onPhoto: () => void }) {
  const { t } = useI18n();
  const toast = useToast();
  const price = usePrice();
  const [order, setOrder] = useState(false);
  const saved = useRef('');
  const save = useCallback(async (l: Service[]) => {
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
  const move = (i: number, d: number) => {
    if (!list || i + d < 0 || i + d >= list.length) return;
    const l = [...list];
    [l[i], l[i + d]] = [l[i + d]!, l[i]!];
    setList(l);
    void save(l);
  };
  if (!list) return <div className="u-sk" style={{ height: 280 }} aria-busy="true" />;
  return (
    <div className="u-stack" data-testid="services-card">
      {!list.length ? <Card><div className="u-empty">{t('snap.no_services')}</div></Card> : order ? (
        <Reorder.Group as="ol" axis="y" values={list} onReorder={setList} className="u-list sv-order" aria-label={t('snap.services')}>
          {list.map((s, i) => <Movable key={s.id} s={s} price={price(s)} onSettle={() => save(list)} onMove={(d) => move(i, d)} />)}
        </Reorder.Group>
      ) : (
        <List>{list.map((s) => <Row key={s.id} t={s.name} sub={[t('snap.minutes_n', { count: s.durationMin }), s.nameEn].filter(Boolean).join(', ')} end={<Val>{price(s)}</Val>} onClick={() => onOpen(s)} data-testid="service-row" />)}</List>
      )}
      <List>
        <Row lead={<Tile n="cam" />} t={t('biz.photo')} sub={t('biz.photo_sub')} onClick={onPhoto} data-testid="details-snap" />
        {list.length > 1 && <Row lead={<Tile n="doc" />} t={t(order ? 'biz.order_done' : 'biz.order')} sub={t('biz.order_sub')} go={false} onClick={() => { saved.current = list.map((x) => x.id).join(); setOrder(!order); }} data-testid="services-order" />}
      </List>
    </div>
  );
}

/** One row while changing the order. Hold the grip to lift it (it rises, tilts with your speed and casts a deeper shadow); arrow keys work too. */
function Movable({ s, price, onSettle, onMove }: { s: Service; price: string; onSettle: () => void; onMove: (d: number) => void }) {
  const { t } = useI18n();
  const controls = useDragControls();
  const y = useMotionValue(0);
  const rotate = useTransform(useVelocity(y), [-1600, 0, 1600], [-2.5, 0, 2.5], { clamp: true });
  return (
    <Reorder.Item value={s} as="li" dragListener={false} dragControls={controls} className="mk-lift" style={{ y, rotate }}
      whileDrag={{ scale: 1.035, zIndex: 5, borderRadius: 16, backgroundColor: 'var(--u-card)', boxShadow: '0 28px 48px -18px rgba(20,40,90,.45), 0 8px 16px -8px rgba(20,40,90,.2)' }}
      transition={{ type: 'spring', stiffness: 520, damping: 38 }} onDragStart={() => haptic(6)} onDragEnd={onSettle}>
      <Row t={s.name} sub={price} end={
        <button type="button" className="mk-grip" aria-label={t('motion.drag_hint', { name: s.name })} onPointerDown={(e) => controls.start(e)}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
            e.preventDefault();
            onMove(e.key === 'ArrowUp' ? -1 : 1);
            requestAnimationFrame(() => (document.activeElement as HTMLElement | null)?.focus());
          }}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden>{[3, 8, 13].map((cy) => <g key={cy}><circle cx="5" cy={cy} r="1.4" /><circle cx="11" cy={cy} r="1.4" /></g>)}</svg>
        </button>
      } />
    </Reorder.Item>
  );
}

/** Add or change one service. */
export function ServiceSheet({ service, onClose, onDone }: { service: Service | 'new'; onClose: () => void; onDone: () => void }) {
  const { t } = useI18n();
  const old = service === 'new' ? null : service;
  const [name, setName] = useState(old?.name ?? '');
  const [price, setPrice] = useState(old?.price != null ? String(old.price) : '');
  const [mins, setMins] = useState(String(old?.durationMin ?? 30));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      onDone();
    } catch (e) {
      setError((e as ApiError).message);
      setBusy(false);
    }
  };
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const body = { name: name.trim(), price: price.trim() === '' ? null : Number(price), durationMin: Number(mins) };
    void run(() => (old ? api(`/shop/services/${old.id}`, { method: 'PATCH', body }) : api('/shop/services', { body })));
  };
  return (
    <Sheet title={old ? old.name : t('biz.add_service')} onClose={onClose} testId="service-form">
      <form className="u-stack" onSubmit={save}>
        <Field label={t('snap.name')}><input className="u-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required autoFocus={!old} /></Field>
        <div className="u-two">
          <Field label={t('biz.price')}><input className="u-input" type="number" inputMode="decimal" min={0} max={10000000} step="any" value={price} onChange={(e) => setPrice(e.target.value)} placeholder={t('snap.on_request')} /></Field>
          <Field label={t('snap.minutes')}><input className="u-input" type="number" inputMode="numeric" min={5} max={600} step={1} value={mins} onChange={(e) => setMins(e.target.value)} required /></Field>
        </div>
        {error && <p className="u-err">{error}</p>}
        <Btn type="submit" disabled={busy || !name.trim()}>{busy ? t('common.wait') : t('common.save')}</Btn>
        {old && <Btn kind="bad" disabled={busy} onClick={() => run(() => api(`/shop/services/${old.id}`, { method: 'DELETE' }))}>{t('common.remove')}</Btn>}
      </form>
    </Sheet>
  );
}
