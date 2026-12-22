import { createHash } from 'node:crypto';
import { Injectable, Module, OnModuleInit } from '@nestjs/common';
import { DbService, type Tx } from '../db/db.service';
import { JobsService } from '../jobs/jobs.service';
import { logger } from '../logger';
import * as google from './google';
import { PowersModule, PowersService } from './powers.service';

/** Newest rows kept in each tab (plus the heading row). */
const MAX_ROWS = 5000;
const TABS = {
  Customers: ['Name', 'Phone', 'Email', 'Visits', 'Total spent', 'Last visit', 'Added'],
  Bookings: ['Date', 'Time', 'Customer', 'Phone', 'Service', 'With', 'Status', 'Price', 'Booked through'],
  Sales: ['Date', 'Type', 'Number', 'Customer', 'Total', 'Paid', 'Status', 'Note'],
} as const;
type Tab = keyof typeof TABS;
type Row = (string | number)[];
const SPEC = (Object.keys(TABS) as Tab[]).map((title) => ({ title, rows: MAX_ROWS + 1, cols: TABS[title].length }));

/**
 * Google Sheets: Orbit keeps one sheet of its own in the owner's Drive with
 * their customers, bookings and sales. It is a copy: Orbit writes it every few
 * minutes when something changed, and never reads changes back from it.
 */
@Injectable()
export class SheetsService implements OnModuleInit {
  constructor(private readonly db: DbService, private readonly jobs: JobsService, private readonly powers: PowersService) {}

  onModuleInit() {
    this.powers.extend('google_sheets', ({ businessId, access, account }) => this.prepare(businessId, access, account), 'powers.sheets_sync');
    this.jobs.register('powers.sheets_sync', (d) => this.sync(d.businessId));
    this.jobs.register('powers.sheets_poll', () => this.poll());
  }

  /** Reuse this owner's earlier Orbit sheet when it is still there; otherwise make one. */
  private async prepare(businessId: string, access: string, account: string | null) {
    const { name, last } = await this.db.withTenant(businessId, async (tx) => ({
      name: (await tx.one(`SELECT name FROM businesses WHERE id = app_current_business()`))!.name as string,
      last: await tx.one(`SELECT settings FROM power_connections WHERE power_type = 'google_sheets' AND external_account = $1 AND settings ? 'spreadsheetId' ORDER BY created_at DESC LIMIT 1`, [account]),
    }));
    let sheet = last ? await google.sheets.get(access, last.settings.spreadsheetId).catch(goneIsNull) : null;
    sheet ??= (await google.sheets.create(access, `Orbit – ${name}`, SPEC)) as any;
    return { settings: { spreadsheetId: sheet!.spreadsheetId, url: sheet!.spreadsheetUrl } };
  }

  async poll() {
    const ids = await this.db.adminTx((tx) => tx.q<{ business_id: string }>(`SELECT DISTINCT business_id FROM power_connections WHERE power_type = 'google_sheets' AND status = 'connected'`));
    for (const { business_id } of ids) await this.sync(business_id).catch((e) => logger.error(`sheets sync failed: ${e.message}`, e.stack, 'Powers'));
  }

  async sync(businessId: string) {
    await this.db.withTenant(businessId, async (tx) => {
      const conn = await this.powers.connection(tx, 'google_sheets');
      if (!conn) return;
      try {
        const rows = await this.rows(tx);
        const hash = createHash('sha256').update(JSON.stringify(rows)).digest('hex');
        let settings = conn.settings as { spreadsheetId: string; url: string; hash?: string };
        if (settings.hash !== hash) {
          const access = await this.powers.accessToken(tx, conn);
          if (!access) return;
          let sheet = await google.sheets.get(access, settings.spreadsheetId).catch(goneIsNull);
          if (!sheet) {
            // The owner deleted it for good: start a new one.
            const biz = await tx.one(`SELECT name FROM businesses WHERE id = app_current_business()`);
            const made = await google.sheets.create(access, `Orbit – ${biz!.name}`, SPEC);
            settings = { spreadsheetId: made.spreadsheetId, url: made.spreadsheetUrl };
          } else {
            const have = new Set(sheet.sheets.map((s) => s.properties.title));
            const missing = SPEC.filter((t) => !have.has(t.title));
            if (missing.length) await google.sheets.addTabs(access, settings.spreadsheetId, missing);
          }
          const tabs = Object.keys(TABS) as Tab[];
          await google.sheets.write(access, settings.spreadsheetId, tabs.map((t) => ({ range: `${t}!A1`, values: [[...TABS[t]], ...rows[t]] })));
          // Rows left over from a longer copy last time.
          const below = tabs.filter((t) => rows[t].length < MAX_ROWS).map((t) => `${t}!A${rows[t].length + 2}:Z${MAX_ROWS + 1}`);
          if (below.length) await google.sheets.clear(access, settings.spreadsheetId, below);
        }
        await tx.q(`UPDATE power_connections SET last_sync_at = now(), error = NULL, settings = $2 WHERE id = $1`, [conn.id, JSON.stringify({ ...settings, hash })]);
      } catch (e) {
        if (!(e instanceof google.GoogleError)) throw e;
        logger.warn(`sheets sync refused: ${e.message}`, 'Powers');
        await tx.q(`UPDATE power_connections SET error = 'sync_failed' WHERE id = $1`, [conn.id]);
      }
    });
  }

  private async rows(tx: Tx): Promise<Record<Tab, Row[]>> {
    const biz = await tx.one(`SELECT timezone FROM businesses WHERE id = app_current_business()`);
    const tz = biz!.timezone;
    const day = (col: string) => `to_char(${col} AT TIME ZONE $1, 'YYYY-MM-DD')`;
    const customers = await tx.q(
      `SELECT name, phone, email::text, visit_count, lifetime_spend, ${day('last_visit_at')} AS last_visit, ${day('created_at')} AS added
       FROM customers WHERE deleted_at IS NULL ORDER BY created_at DESC, id LIMIT ${MAX_ROWS}`,
      [tz],
    );
    const bookings = await tx.q(
      `SELECT ${day('bk.start_at')} AS date, to_char(bk.start_at AT TIME ZONE $1, 'HH24:MI') AS time, c.name AS customer, c.phone, s.name AS service, st.name AS staff, bk.status, bk.price, bk.source
       FROM bookings bk LEFT JOIN customers c ON c.id = bk.customer_id LEFT JOIN services s ON s.id = bk.service_id LEFT JOIN staff st ON st.id = bk.staff_id
       WHERE bk.deleted_at IS NULL ORDER BY bk.start_at DESC, bk.id LIMIT ${MAX_ROWS}`,
      [tz],
    );
    const sales = await tx.q(
      `SELECT * FROM (
         SELECT ${day('i.issued_at')} AS date, 'Invoice' AS type, i.number, COALESCE(i.customer_snapshot->>'name', c.name) AS customer, i.total, i.amount_paid AS paid, i.status, NULL AS note, i.id
         FROM invoices i LEFT JOIN customers c ON c.id = i.customer_id WHERE i.status <> 'draft' AND i.issued_at IS NOT NULL
         UNION ALL
         SELECT to_char(entry_date, 'YYYY-MM-DD'), initcap(mode) || ' sale', NULL, NULL, amount, amount, 'paid', note, id FROM revenue_entries WHERE deleted_at IS NULL
       ) x ORDER BY date DESC, id LIMIT ${MAX_ROWS}`,
      [tz],
    );
    const t = (v: unknown) => (v === null || v === undefined ? '' : String(v));
    const n = (v: unknown) => (v === null || v === undefined ? '' : Number(v));
    return {
      Customers: customers.map((c) => [t(c.name), t(c.phone), t(c.email), n(c.visit_count), n(c.lifetime_spend), t(c.last_visit), t(c.added)]),
      Bookings: bookings.map((b) => [t(b.date), t(b.time), t(b.customer), t(b.phone), t(b.service), t(b.staff), t(b.status).replace('_', ' '), n(b.price), t(b.source).replace(/[:_]/g, ' ')]),
      Sales: sales.map((s) => [t(s.date), t(s.type), t(s.number), t(s.customer), n(s.total), n(s.paid), t(s.status), t(s.note)]),
    };
  }
}

/** 404: deleted. 403: made under a sign-in Orbit no longer has. Either way it cannot be used again. */
function goneIsNull(e: unknown): null {
  if (e instanceof google.GoogleError && (e.status === 404 || e.status === 403)) return null;
  throw e;
}

@Module({ imports: [PowersModule], providers: [SheetsService] })
export class SheetsModule {}
