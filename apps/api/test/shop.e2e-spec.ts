/** Business info and customers edited directly (no photo, no chat). */
import type { NestExpressApplication } from '@nestjs/platform-express';
import { bootApp, onboard } from './helpers';

type Biz = Awaited<ReturnType<typeof onboard>>;

describe('Shop: business info, hours, holidays, services and customers', () => {
  let app: NestExpressApplication;
  let A: Biz;
  let B: Biz;
  beforeAll(async () => {
    app = await bootApp();
    A = await onboard(app, 'other', 'Shop Edit A');
    B = await onboard(app, 'other', 'Shop Edit B');
  });
  afterAll(() => app.close());
  const undo = async () => {
    const c = (await A.api.get('/trust/changes').expect(200)).body;
    const list = Array.isArray(c) ? c : c.changes ?? c.items;
    await A.api.post(`/trust/changes/${list[0].id}/undo`).expect(201);
  };

  it('saves details, checks the phone, and can be undone', async () => {
    const before = (await A.api.get('/shop').expect(200)).body;
    const r = (await A.api.patch('/shop', { phone: '98450 12345', address: '12 MG Road, Bengaluru' }).expect(200)).body;
    expect(r).toMatchObject({ phone: '+919845012345', address: '12 MG Road, Bengaluru', name: before.name });
    expect((await A.api.patch('/shop', { phone: '12' }).expect(400)).body.error?.code ?? 'invalid_phone').toBe('invalid_phone');
    await undo();
    expect((await A.api.get('/shop')).body.address).toBe(before.address);
    expect((await B.api.get('/shop')).body.address).not.toBe('12 MG Road, Bengaluru');
  });

  it('saves opening hours and refuses impossible ones', async () => {
    const { hours } = (await A.api.get('/shop')).body;
    const next = { ...hours, sun: { open: false, ranges: [] }, mon: { open: true, ranges: [{ from: '10:00', to: '18:00' }] } };
    expect((await A.api.patch('/shop', { hours: next }).expect(200)).body.hours.mon.ranges).toEqual([{ from: '10:00', to: '18:00' }]);
    await A.api.patch('/shop', { hours: { ...next, mon: { open: true, ranges: [{ from: '18:00', to: '10:00' }] } } }).expect(400);
  });

  it('adds and removes a holiday', async () => {
    const r = (await A.api.post('/shop/holidays', { date: '2099-01-14', reason: 'Sankranti' }).expect(201)).body;
    expect(r.holidays).toEqual([{ date: '2099-01-14', reason: 'Sankranti' }]);
    await A.api.post('/shop/holidays', { date: '2099-02-31' }).expect(400);
    expect((await A.api.delete('/shop/holidays/2099-01-14').expect(200)).body.holidays).toEqual([]);
  });

  it('adds, edits, removes and undoes a service, only in its own shop', async () => {
    const { id } = (await A.api.post('/shop/services', { name: 'Tuition', price: 500, durationMin: 60 }).expect(201)).body;
    await A.api.patch(`/shop/services/${id}`, { price: 650 }).expect(200);
    await B.api.patch(`/shop/services/${id}`, { price: 1 }).expect(404);
    await B.api.delete(`/shop/services/${id}`).expect(404);
    const find = async () => (await A.api.get('/snap/services')).body.find((s: any) => s.id === id);
    expect(await find()).toMatchObject({ name: 'Tuition', price: 650, durationMin: 60 });
    await A.api.delete(`/shop/services/${id}`).expect(200);
    expect(await find()).toBeUndefined();
    await undo();
    expect(await find()).toMatchObject({ price: 650 });
  });

  it('adds a customer once, with offers off until they agree', async () => {
    const { id } = (await A.api.post('/customers', { name: 'Kavya', phone: '9845099887' }).expect(201)).body;
    await A.api.post('/customers', { name: 'Kavya again', phone: '+91 98450 99887' }).expect(409);
    let c = (await A.api.get(`/customers/${id}`).expect(200)).body;
    expect(c).toMatchObject({ name: 'Kavya', visits: [], conversation: null });
    expect(c.consent).toMatchObject({ whatsapp: true, marketing: false });
    await A.api.patch(`/customers/${id}`, { marketing: true }).expect(200);
    c = (await A.api.get(`/customers/${id}`)).body;
    expect(c.consent).toMatchObject({ whatsapp: true, marketing: true });
    await B.api.get(`/customers/${id}`).expect(404);
    await B.api.patch(`/customers/${id}`, { marketing: false }).expect(404);
  });
});
