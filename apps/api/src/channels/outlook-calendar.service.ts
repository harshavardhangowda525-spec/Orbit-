import { Injectable, Module, OnModuleInit } from '@nestjs/common';
import { DbService, type Tx } from '../db/db.service';
import { JobsService } from '../jobs/jobs.service';
import { BookingsService } from '../bookings/bookings.service';
import { logger } from '../logger';
import { EmailSmsModule, EmailSmsService } from './email-sms.service';
import * as ms from './microsoft';

type Busy = { id: string; start: Date; end: Date };

/**
 * Outlook Calendar: Orbit books only into free time there, and every booking
 * is added, moved and removed on the owner's Outlook calendar.
 */
@Injectable()
export class OutlookCalendarService implements OnModuleInit {
  private cache = new Map<string, { at: number; events: Busy[] }>();

  constructor(
    private readonly db: DbService,
    private readonly jobs: JobsService,
    private readonly bookings: BookingsService,
    private readonly microsoft: EmailSmsService,
  ) {}

  onModuleInit() {
    this.bookings.addBusyProvider({
      busy: (tx, from, to) => this.busy(tx, from, to),
      onBookingChanged: (tx, bookingId, change) => {
        const businessId = tx.businessId!;
        tx.afterCommit(() => this.jobs.enqueue('powers.outlook_calendar_sync', { businessId, bookingId, change }).catch(() => undefined));
      },
    });
    this.jobs.register('powers.outlook_calendar_sync', (d) => this.sync(d.businessId, d.bookingId, d.change));
  }

  private connection(tx: Tx) {
    return tx.one(`SELECT * FROM power_connections WHERE power_type = 'outlook_calendar' AND status = 'connected' ORDER BY created_at DESC LIMIT 1`);
  }

  private async busy(tx: Tx, from: Date, to: Date) {
    const conn = await this.connection(tx);
    if (!conn) return null;
    const key = `${conn.id}:${from.toISOString()}:${to.toISOString()}`;
    let events = this.cache.get(key);
    if (!events || Date.now() - events.at > 60_000) {
      try {
        const access = await this.microsoft.access(tx, conn);
        if (!access) return null;
        events = { at: Date.now(), events: await ms.calendar.busy(access, from, to) };
        if (this.cache.size > 500) this.cache.clear();
        this.cache.set(key, events);
      } catch (e) {
        // Bookings go on with Orbit's own calendar; the Power shows that the last sync did not work.
        logger.warn(`outlook calendar busy failed: ${(e as Error).message}`, 'Powers');
        await tx.q(`UPDATE power_connections SET error = 'sync_failed' WHERE id = $1`, [conn.id]);
        return null;
      }
    }
    // Orbit's own bookings are already counted (with their real staff member), so their copies here must not block everyone.
    const own = new Set((await tx.q<{ id: string }>(`SELECT outlook_event_id AS id FROM bookings WHERE outlook_event_id = ANY($1)`, [events.events.map((e) => e.id)])).map((r) => r.id));
    return { staffId: null, intervals: events.events.filter((e) => !own.has(e.id)).map(({ start, end }) => ({ start, end })) };
  }

  async sync(businessId: string, bookingId: string, change: 'created' | 'moved' | 'cancelled') {
    await this.db.withTenant(businessId, async (tx) => {
      const conn = await this.connection(tx);
      if (!conn) return;
      const access = await this.microsoft.access(tx, conn);
      if (!access) return;
      const bk = await tx.one(
        `SELECT bk.*, s.name AS service, c.name AS customer, c.phone, st.name AS staff FROM bookings bk JOIN services s ON s.id = bk.service_id
         LEFT JOIN customers c ON c.id = bk.customer_id LEFT JOIN staff st ON st.id = bk.staff_id WHERE bk.id = $1 FOR UPDATE OF bk`,
        [bookingId],
      );
      if (!bk) return;
      const gone = (e: unknown) => e instanceof ms.MsError && (e.status === 404 || e.status === 410);
      if (change === 'cancelled' || bk.status === 'cancelled') {
        if (bk.outlook_event_id) {
          await ms.calendar.remove(access, bk.outlook_event_id).catch((e) => {
            if (!gone(e)) throw e;
          });
          await tx.q(`UPDATE bookings SET outlook_event_id = NULL WHERE id = $1`, [bk.id]);
        }
      } else {
        const at = (d: string | Date) => ({ dateTime: new Date(d).toISOString().slice(0, 19), timeZone: 'UTC' });
        const event = {
          subject: `${bk.service} — ${bk.customer ?? 'Customer'}`,
          body: { contentType: 'text', content: `Booked by Orbit${bk.staff ? ` with ${bk.staff}` : ''}. ${bk.phone ?? ''}`.trim() },
          start: at(bk.start_at),
          end: at(bk.end_at),
          showAs: 'busy',
        };
        let id: string | null = bk.outlook_event_id;
        // The owner may have deleted it in Outlook, or connected another account since: add it again.
        if (id) await ms.calendar.patch(access, id, event).catch((e) => {
          if (!gone(e)) throw e;
          id = null;
        });
        if (!id) await tx.q(`UPDATE bookings SET outlook_event_id = $2 WHERE id = $1`, [bk.id, (await ms.calendar.insert(access, event)).id]);
      }
      this.cache.clear();
      await tx.q(`UPDATE power_connections SET last_sync_at = now(), error = NULL WHERE id = $1`, [conn.id]);
    });
  }
}

@Module({ imports: [EmailSmsModule], providers: [OutlookCalendarService] })
export class OutlookCalendarModule {}
