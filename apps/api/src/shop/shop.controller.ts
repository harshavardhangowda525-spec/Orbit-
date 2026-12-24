import { Body, Controller, Delete, Get, Module, Param, ParseUUIDPipe, Patch, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { isValidWeeklyHours, toE164, type WeeklyHours } from '@orbit/shared';
import { DbService, type Tx } from '../db/db.service';
import { CurrentTenant, Roles, TenantGuard } from '../auth/guards';
import type { Tenant } from '../auth/types';
import { ZodPipe } from '../common/zod.pipe';
import { badRequest, notFound } from '../common/errors';
import { config } from '../config';
import { liveToBusiness } from '../realtime/live';
import { recordVersion, snapshot } from '../trust/versions';

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((d) => !Number.isNaN(Date.parse(`${d}T00:00:00Z`)) && new Date(`${d}T00:00:00Z`).toISOString().startsWith(d), 'not a real date');
const Info = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  address: z.string().trim().max(300).nullable().optional(),
  description: z.string().trim().max(600).nullable().optional(),
  hours: z.unknown().optional(),
});
const Holiday = z.object({ date: day, reason: z.string().trim().max(120).nullable().optional() });
const NewService = z.object({
  name: z.string().trim().min(1).max(120),
  price: z.number().nonnegative().max(10_000_000).nullable(),
  durationMin: z.number().int().min(5).max(600),
});
const EditService = NewService.partial();

/** Older rows keep holidays as plain dates; Teach keeps { date, reason }. */
const closures = (raw: unknown) =>
  (Array.isArray(raw) ? raw : []).map((h: any) => (typeof h === 'string' ? { date: h, reason: null } : { date: h.date as string, reason: (h.reason ?? null) as string | null }));

/** Business info, edited directly: name, phone, address, opening hours, holidays and the price list. */
@UseGuards(TenantGuard)
@Controller('shop')
export class ShopController {
  constructor(private readonly db: DbService) {}

  @Get()
  get(@CurrentTenant() t: Tenant) {
    return this.db.withTenant(t.businessId, (tx) => this.read(tx));
  }

  @Roles('owner', 'manager')
  @Patch()
  update(@CurrentTenant() t: Tenant, @Body(new ZodPipe(Info)) b: z.infer<typeof Info>) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const biz = await tx.one(`SELECT id, country FROM businesses WHERE id = app_current_business()`);
      let phone: string | null | undefined = b.phone;
      if (b.phone) {
        phone = toE164(b.phone, biz.country);
        if (!phone) throw badRequest('invalid_phone', 'The business phone number does not look right. Please check it.');
      }
      if (b.hours !== undefined && !isValidWeeklyHours(b.hours as WeeklyHours)) throw badRequest('hours', 'Please check the opening hours.');
      if (b.name) await tx.q(`UPDATE businesses SET name = $1 WHERE id = app_current_business()`, [b.name]);
      await this.change(tx, t, b.hours !== undefined ? 'change.hours' : 'change.shop_info', async () => {
        await tx.q(
          `UPDATE business_profiles SET
             phone = CASE WHEN $1 THEN $2 ELSE phone END, address = CASE WHEN $3 THEN $4 ELSE address END,
             description = CASE WHEN $5 THEN $6 ELSE description END, hours = COALESCE($7::jsonb, hours)
           WHERE business_id = app_current_business()`,
          [b.phone !== undefined, phone || null, b.address !== undefined, b.address || null, b.description !== undefined, b.description || null, b.hours === undefined ? null : JSON.stringify(b.hours)],
        );
      });
      return this.read(tx);
    }, t.userId);
  }

  @Roles('owner', 'manager')
  @Post('holidays')
  addHoliday(@CurrentTenant() t: Tenant, @Body(new ZodPipe(Holiday)) b: z.infer<typeof Holiday>) {
    return this.holidays(t, (list) => [...list.filter((h) => h.date !== b.date), { date: b.date, reason: b.reason || null }]);
  }

  @Roles('owner', 'manager')
  @Delete('holidays/:date')
  removeHoliday(@CurrentTenant() t: Tenant, @Param('date', new ZodPipe(day)) date: string) {
    return this.holidays(t, (list) => list.filter((h) => h.date !== date));
  }

  @Roles('owner', 'manager')
  @Post('services')
  addService(@CurrentTenant() t: Tenant, @Body(new ZodPipe(NewService)) b: z.infer<typeof NewService>) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const s = await tx.one(
        `INSERT INTO services (name, price, duration_min, sort_order, created_by) VALUES ($1, $2, $3, (SELECT COALESCE(max(sort_order), 0) + 1 FROM services), $4) RETURNING id`,
        [b.name, b.price, b.durationMin, t.userId],
      );
      await recordVersion(tx, { entity: 'service', id: s.id, label: { key: 'change.teach_service_added', params: { service: b.name } }, before: null, after: await snapshot(tx, 'service', s.id), by: t.userId });
      liveToBusiness(tx, { type: 'stats.changed' });
      return { id: s.id as string };
    }, t.userId);
  }

  @Roles('owner', 'manager')
  @Patch('services/:id')
  editService(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(EditService)) b: z.infer<typeof EditService>) {
    return this.service(t, id, 'change.teach_service', (tx) =>
      tx.one(
        // A typed price is one exact price, so "from" and "range" prices become fixed.
        `UPDATE services SET name = COALESCE($2, name), duration_min = COALESCE($3, duration_min),
           price = CASE WHEN $4 THEN $5::numeric ELSE price END,
           price_type = CASE WHEN $4 AND $5::numeric IS DISTINCT FROM price THEN 'fixed' ELSE price_type END,
           price_max = CASE WHEN $4 AND $5::numeric IS DISTINCT FROM price THEN NULL ELSE price_max END
         WHERE id = $1 AND deleted_at IS NULL RETURNING name`,
        [id, b.name ?? null, b.durationMin ?? null, b.price !== undefined, b.price ?? null],
      ),
    );
  }

  @Roles('owner', 'manager')
  @Delete('services/:id')
  removeService(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string) {
    return this.service(t, id, 'change.teach_service_removed', (tx) =>
      tx.one(`UPDATE services SET active = false, deleted_at = now() WHERE id = $1 AND deleted_at IS NULL RETURNING name`, [id]),
    );
  }

  private service(t: Tenant, id: string, label: string, run: (tx: Tx) => Promise<any>) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const before = await snapshot(tx, 'service', id);
      const s = await run(tx);
      if (!s) throw notFound();
      await recordVersion(tx, { entity: 'service', id, label: { key: label, params: { service: s.name } }, before, after: await snapshot(tx, 'service', id), by: t.userId });
      liveToBusiness(tx, { type: 'stats.changed' });
      return { ok: true };
    }, t.userId);
  }

  private holidays(t: Tenant, next: (list: { date: string; reason: string | null }[]) => { date: string; reason: string | null }[]) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const p = await tx.one(`SELECT holidays FROM business_profiles WHERE business_id = app_current_business() FOR UPDATE`);
      const list = next(closures(p?.holidays)).sort((a, b) => (a.date < b.date ? -1 : 1));
      await this.change(tx, t, 'change.holidays', () => tx.q(`UPDATE business_profiles SET holidays = $1 WHERE business_id = app_current_business()`, [JSON.stringify(list)]));
      return this.read(tx);
    }, t.userId);
  }

  private async change(tx: Tx, t: Tenant, key: string, run: () => Promise<unknown>) {
    const before = await snapshot(tx, 'business_info', t.businessId);
    await run();
    await recordVersion(tx, { entity: 'business_info', id: t.businessId, label: { key, params: {} }, before, after: await snapshot(tx, 'business_info', t.businessId), by: t.userId });
    liveToBusiness(tx, { type: 'stats.changed' });
  }

  private async read(tx: Tx) {
    const r = await tx.one(
      `SELECT b.name, b.slug, b.timezone, p.phone, p.address, p.description, p.hours, p.holidays
       FROM businesses b JOIN business_profiles p ON p.business_id = b.id WHERE b.id = app_current_business()`,
    );
    if (!r) throw notFound();
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: r.timezone }).format(new Date());
    return { ...r, holidays: closures(r.holidays).filter((h) => h.date >= today), publicUrl: `${config.publicBaseUrl}/${r.slug}` };
  }
}

@Module({ controllers: [ShopController] })
export class ShopModule {}
