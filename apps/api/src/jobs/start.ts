import type { INestApplicationContext } from '@nestjs/common';
import { JobsService } from './jobs.service';

/** Everything Orbit does on a timer. */
export async function startJobs(app: INestApplicationContext) {
  if (process.env.JOBS_ENABLED !== 'false') {
    await app.get(JobsService).start([{ name: 'briefing.sweep', everyMs: 15 * 60_000 }, { name: 'channels.webhooks', everyMs: 15 * 60_000 }, { name: 'channels.instagram', everyMs: 60_000 }, { name: 'dex.sweep', everyMs: 60_000 }, { name: 'powers.gmail_poll', everyMs: 5 * 60_000 }, { name: 'powers.outlook_poll', everyMs: 5 * 60_000 }, { name: 'powers.sheets_poll', everyMs: 10 * 60_000 }, { name: 'powers.reviews_poll', everyMs: 15 * 60_000 }, { name: 'ledger.reminders', everyMs: 60 * 60_000 }, { name: 'ledger.sync_links', everyMs: 30 * 60_000 }, { name: 'ledger.deposit_expiry', everyMs: 10 * 60_000 }, { name: 'nudge.renewals', everyMs: 6 * 60 * 60_000 }, { name: 'usage.resume', everyMs: 10 * 60_000 }, { name: 'messages.deliver', everyMs: 60_000 }, { name: 'messages.broadcasts', everyMs: 60_000 }, { name: 'billing.sweep', everyMs: 60 * 60_000 }, { name: 'admin.hourly', everyMs: 60 * 60_000 }, { name: 'admin.watch', everyMs: 15 * 60_000 }, { name: 'hold.sweep', everyMs: 60_000 }, { name: 'khata.daily', everyMs: 15 * 60_000 }, { name: 'teach.hours', everyMs: 30 * 60_000 }, { name: 'bookings.noshow', everyMs: 5 * 60_000 }, { name: 'push.send', everyMs: 20_000 }, { name: 'referrals.check', everyMs: 60 * 60_000 }, { name: 'muse.due', everyMs: 60_000 }, { name: 'muse.week', everyMs: 60 * 60_000 }, { name: 'muse.insights', everyMs: 6 * 60 * 60_000 }, { name: 'account.logins', everyMs: 60 * 60_000 }]);
  }
}
