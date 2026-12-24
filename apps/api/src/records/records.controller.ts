import { Body, Controller, Get, Module, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { toE164 } from '@orbit/shared';
import { DbService } from '../db/db.service';
import { CurrentTenant, TenantGuard } from '../auth/guards';
import type { Tenant } from '../auth/types';
import { ZodPipe } from '../common/zod.pipe';
import { AppError, badRequest, notFound } from '../common/errors';

const NewCustomer = z.object({ name: z.string().trim().min(1).max(80), phone: z.string().trim().min(6).max(20), email: z.string().trim().email().max(200).optional() });
const EditCustomer = z.object({ name: z.string().trim().min(1).max(80).optional(), marketing: z.boolean().optional() });

/**
 * Business records (customers, bookings, conversations). Every query runs inside
 * withTenant, so RLS limits results to the caller's business.
 */
@UseGuards(TenantGuard)
@Controller()
export class RecordsController {
  constructor(private readonly db: DbService) {}

  @Get('customers')
  customers(@CurrentTenant() t: Tenant, @Query('q') q?: string) {
    return this.db.withTenant(t.businessId, (tx) =>
      tx.q(
        `SELECT id, name, phone, email, tags, lifetime_spend::float AS "lifetimeSpend", visit_count AS "visitCount", last_visit_at AS "lastVisitAt"
         FROM customers WHERE deleted_at IS NULL AND ($1::text IS NULL OR name ILIKE '%' || $1 || '%' OR phone LIKE '%' || $1 || '%')
         ORDER BY last_visit_at DESC NULLS LAST LIMIT 100`,
        [q?.slice(0, 60) || null],
      ),
    );
  }

  @Get('customers/:id')
  async customer(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string) {
    const c = await this.db.withTenant(t.businessId, async (tx) => {
      const row = await tx.one(`SELECT * FROM customers WHERE id = $1 AND deleted_at IS NULL`, [id]);
      if (!row) return null;
      const visits = await tx.q(
        `SELECT bk.id, bk.start_at AS "startAt", bk.status, s.name AS service, s.price::float AS price, st.name AS staff
         FROM bookings bk LEFT JOIN services s ON s.id = bk.service_id LEFT JOIN staff st ON st.id = bk.staff_id
         WHERE bk.customer_id = $1 AND bk.deleted_at IS NULL ORDER BY bk.start_at DESC LIMIT 20`,
        [id],
      );
      const conv = await tx.one(`SELECT id, channel FROM conversations WHERE customer_id = $1 ORDER BY last_message_at DESC NULLS LAST LIMIT 1`, [id]);
      return { ...row, visits, conversation: conv ?? null };
    });
    if (!c) throw notFound();
    return c;
  }

  /** Add someone by hand. Saying yes to offers stays off until the customer agrees. */
  @Post('customers')
  addCustomer(@CurrentTenant() t: Tenant, @Body(new ZodPipe(NewCustomer)) b: z.infer<typeof NewCustomer>) {
    return this.db.withTenant(t.businessId, async (tx) => {
      const biz = await tx.one(`SELECT country FROM businesses WHERE id = app_current_business()`);
      const phone = toE164(b.phone, biz.country);
      if (!phone) throw badRequest('invalid_phone', 'That phone number does not look right. Please check it.');
      const there = await tx.one(`SELECT name FROM customers WHERE phone = $1 AND deleted_at IS NULL`, [phone]);
      if (there) throw new AppError(409, 'customer_exists', 'That number is already saved in your customers.');
      return tx.one(
        `INSERT INTO customers (name, phone, email, source, consent, created_by) VALUES ($1, $2, $3, 'manual', $4, $5) RETURNING id`,
        [b.name, phone, b.email ?? null, JSON.stringify({ whatsapp: true, sms: true, email: !!b.email, calls: true, marketing: false }), t.userId],
      );
    }, t.userId);
  }

  @Patch('customers/:id')
  async editCustomer(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(EditCustomer)) b: z.infer<typeof EditCustomer>) {
    const c = await this.db.withTenant(t.businessId, (tx) =>
      tx.one(
        `UPDATE customers SET name = COALESCE($2, name), consent = CASE WHEN $3::boolean IS NULL THEN consent ELSE consent || jsonb_build_object('marketing', $3::boolean) END
         WHERE id = $1 AND deleted_at IS NULL RETURNING id, name, consent`,
        [id, b.name ?? null, b.marketing ?? null],
      ), t.userId);
    if (!c) throw notFound();
    return c;
  }

  @Get('bookings')
  bookings(@CurrentTenant() t: Tenant) {
    return this.db.withTenant(t.businessId, (tx) =>
      tx.q(
        `SELECT bk.id, bk.start_at AS "startAt", bk.end_at AS "endAt", bk.status, bk.source, c.name AS customer, s.name AS service, st.name AS staff
         FROM bookings bk LEFT JOIN customers c ON c.id = bk.customer_id LEFT JOIN services s ON s.id = bk.service_id LEFT JOIN staff st ON st.id = bk.staff_id
         WHERE bk.deleted_at IS NULL AND bk.start_at > now() - interval '30 days' ORDER BY bk.start_at LIMIT 200`,
      ),
    );
  }

  @Get('conversations')
  conversations(@CurrentTenant() t: Tenant) {
    return this.db.withTenant(t.businessId, (tx) =>
      tx.q(
        `SELECT cv.id, cv.channel, cv.status, cv.handled_by AS "handledBy", cv.last_message_at AS "lastMessageAt", c.name AS customer
         FROM conversations cv LEFT JOIN customers c ON c.id = cv.customer_id ORDER BY cv.last_message_at DESC NULLS LAST LIMIT 100`,
      ),
    );
  }

  @Get('conversations/:id/messages')
  messages(@CurrentTenant() t: Tenant, @Param('id', ParseUUIDPipe) id: string) {
    return this.db.withTenant(t.businessId, (tx) =>
      tx.q(`SELECT id, direction, sender, body, created_at AS "at" FROM messages WHERE conversation_id = $1 ORDER BY created_at`, [id]),
    );
  }

  @Get('tasks')
  tasks(@CurrentTenant() t: Tenant) {
    return this.db.withTenant(t.businessId, (tx) =>
      tx.q(`SELECT id, agent_key AS agent, goal, status, created_by_kind AS "createdBy", created_at AS "createdAt" FROM tasks ORDER BY created_at DESC LIMIT 100`),
    );
  }

  @Get('crew')
  crew(@CurrentTenant() t: Tenant) {
    return this.db.withTenant(t.businessId, (tx) =>
      tx.q(`SELECT agent_key AS agent, display_name AS name, personality, enabled, auto_approval_rules AS "autoApprovalRules" FROM agents ORDER BY created_at`),
    );
  }
}

@Module({ controllers: [RecordsController] })
export class RecordsModule {}
