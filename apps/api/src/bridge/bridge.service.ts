import { Injectable } from '@nestjs/common';
import { computePulse, localParts, type Sentence, type Weekday } from '@orbit/shared';
import { DbService, Tx } from '../db/db.service';
import { logger } from '../logger';
import { badRequest, notFound } from '../common/errors';
import { postFeed } from '../common/feed';
import { liveToBusiness } from '../realtime/live';
import { ConversationsService } from '../inbox/conversations.service';
import { UsageService } from '../billing/usage.service';
import { groupFeed, type FeedItem } from './feed-group';
import { HoldService } from '../trust/hold.service';
import { KhataService } from '../khata/khata.service';
import { TeachService } from '../teach/teach.service';
import { JobsService } from '../jobs/jobs.service';
import { ExperienceService } from '../experience/experience.service';

const num = (v: unknown) => Number(v ?? 0);

export type DayPart = 'morning' | 'afternoon' | 'evening';
/** Morning before 12, evening from 6 pm (spec 5.10). */
export const dayPart = (hour: number): DayPart => (hour < 12 ? 'morning' : hour >= 18 ? 'evening' : 'afternoon');

@Injectable()
export class BridgeService {
  constructor(private readonly db: DbService, private readonly conversations: ConversationsService, private readonly usage: UsageService, private readonly hold: HoldService, private readonly khata: KhataService, private readonly teach: TeachService, private readonly experience: ExperienceService, private readonly jobs: JobsService) {}

  /** Everything The Bridge needs in one round trip (fast on 4G). `force` pins the briefing type (used by the briefing job). */
  async home(businessId: string, now = new Date(), force?: 'morning' | 'evening', userId?: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const biz = await tx.one(`SELECT id, name, slug, timezone, currency, status, created_at FROM businesses WHERE id = $1`, [businessId]);
      if (!biz) throw notFound();
      const tz: string = biz.timezone;
      const lp = localParts(now, tz);
      const part = dayPart(lp.hour);
      const briefingType = force ?? (part === 'evening' ? 'evening' : 'morning');
      const weekday = lp.weekday as Weekday;

      await this.expireCards(tx);
      const agents = await tx.q<{ agent_key: string; display_name: string; enabled: boolean }>(`SELECT agent_key, display_name, enabled FROM agents ORDER BY created_at`);
      const names = Object.fromEntries(agents.map((a) => [a.agent_key, a.display_name]));
      const owner = userId ? await tx.one(`SELECT name FROM users WHERE id = $1`, [userId]) : null;

      const s = await tx.one(
        `WITH b AS (SELECT (date_trunc('day', $1::timestamptz AT TIME ZONE $2) AT TIME ZONE $2) AS start)
         SELECT
           (SELECT count(*) FROM bookings, b WHERE start_at >= b.start AND start_at < b.start + interval '1 day' AND status <> 'cancelled' AND deleted_at IS NULL) AS bookings_today,
           (SELECT count(*) FROM bookings, b WHERE start_at < b.start AND deleted_at IS NULL) AS bookings_before,
           (SELECT count(*) / 4.0 FROM bookings, b, generate_series(1, 4) k
              WHERE start_at >= b.start - make_interval(days => 7 * k) AND start_at < b.start - make_interval(days => 7 * k) + interval '1 day'
                AND status <> 'cancelled' AND deleted_at IS NULL) AS usual_bookings,
           -- Money in: payments Orbit recorded plus cash sales logged with Khata (each counted once).
           (SELECT COALESCE(sum(amount), 0) FROM payments, b WHERE status = 'paid' AND paid_at >= b.start AND paid_at < b.start + interval '1 day')
             + (SELECT COALESCE(sum(amount), 0) FROM revenue_entries WHERE deleted_at IS NULL AND entry_date = ($1::timestamptz AT TIME ZONE $2)::date) AS money_today,
           (SELECT COALESCE(sum(amount), 0) FROM payments, b WHERE status = 'paid' AND paid_at >= b.start - interval '1 day' AND paid_at < b.start)
             + (SELECT COALESCE(sum(amount), 0) FROM revenue_entries WHERE deleted_at IS NULL AND entry_date = ($1::timestamptz AT TIME ZONE $2)::date - 1) AS money_yesterday,
           (SELECT COALESCE(sum(total), 0) FROM expenses WHERE status = 'confirmed' AND (created_at AT TIME ZONE $2)::date = ($1::timestamptz AT TIME ZONE $2)::date) AS spent_today,
           (SELECT COALESCE(sum(total), 0) FROM expenses WHERE status = 'confirmed' AND (created_at AT TIME ZONE $2)::date = ($1::timestamptz AT TIME ZONE $2)::date - 1) AS spent_yesterday,
           (SELECT COALESCE(sum(amount), 0) / 4.0 FROM payments, b, generate_series(1, 4) k
              WHERE status = 'paid' AND paid_at >= b.start - make_interval(days => 7 * k) AND paid_at < b.start - make_interval(days => 7 * k) + interval '1 day') AS usual_money,
           (SELECT count(*) FROM conversations WHERE status = 'waiting_staff') AS people_waiting,
           (SELECT count(*) FROM approval_cards WHERE status = 'pending') AS pending_cards,
           (SELECT count(*) FROM reviews WHERE rating <= 2 AND replied_at IS NULL AND COALESCE(posted_at, created_at) > now() - interval '30 days') AS bad_reviews,
           (SELECT count(*) FROM tasks WHERE status = 'failed' AND updated_at > $1::timestamptz - interval '1 day') AS failed_tasks,
           (SELECT count(*) FROM leads, b WHERE created_at >= b.start AND created_at < b.start + interval '1 day') AS leads_today,
           (SELECT count(*) FROM leads, b WHERE created_at >= b.start - interval '1 day' AND created_at < b.start) AS leads_yesterday,
           (SELECT count(*) FROM bookings, b WHERE start_at >= b.start AND start_at < b.start + interval '1 day' AND status = 'completed') AS completed_today,
           (SELECT count(*) FROM bookings, b WHERE start_at >= b.start AND start_at < b.start + interval '1 day' AND status = 'no_show') AS no_shows_today,
           (SELECT count(*) FROM invoices WHERE status IN ('sent', 'overdue')) AS unpaid_invoices,
           (SELECT COALESCE(sum(total), 0) FROM invoices WHERE status IN ('sent', 'overdue')) AS unpaid_amount,
           (SELECT count(*) FROM feed_events WHERE event_type NOT IN ('business_created', 'business_live')) AS crew_events,
           (SELECT min(start_at) FROM bookings, b WHERE start_at >= GREATEST(b.start, $1::timestamptz) AND start_at < b.start + interval '1 day' AND status IN ('pending', 'confirmed') AND deleted_at IS NULL) AS next_booking_at`,
        [now.toISOString(), tz],
      );

      const hasHistory = num(s.bookings_before) > 0;
      const pulse = computePulse({
        weekday,
        bookingsToday: num(s.bookings_today),
        usualBookings: hasHistory ? num(s.usual_bookings) : null,
        moneyToday: num(s.money_today),
        usualMoney: hasHistory ? num(s.usual_money) : null,
        peopleWaiting: num(s.people_waiting),
        pendingCards: num(s.pending_cards),
        badReviewsOpen: num(s.bad_reviews),
        failedTasks: num(s.failed_tasks),
      });
      // Orbit paused by the plan's allowance: say so plainly, and that customers are waiting in the inbox.
      const paused = await this.usage.paused(tx, now);
      if (paused) pulse.sentence = { key: paused.scope === 'day' ? 'pulse.ai_paused_day' : 'pulse.ai_paused_month', params: { count: paused.waiting } };
      await this.snapshotPulse(tx, pulse.score, pulse.sentence, s);

      const cards = await this.cards(tx, names);
      const feedRows = await tx.q(`SELECT id, agent_key, event_type, sentence, at, entity_type, entity_id, value_amount, channel, trace_id FROM feed_events ORDER BY at DESC LIMIT 40`);
      const feedItems: (FeedItem & { channel: string | null })[] = feedRows.map((r) => ({
        id: r.id,
        agent: r.agent_key,
        type: r.event_type,
        sentence: withAgent(r.sentence, names[r.agent_key]),
        at: new Date(r.at).toISOString(),
        entityType: r.entity_type,
        entityId: r.entity_id,
        valueAmount: num(r.value_amount),
        channel: r.channel,
        traceId: r.trace_id,
      }));

      // What the Crew is doing right now (drives agent pings and the live ticker).
      const running = await tx.q(
        `SELECT id, agent_key, activity, started_at FROM tasks WHERE status = 'running' AND activity IS NOT NULL AND started_at > $1::timestamptz - interval '10 minutes' ORDER BY started_at DESC LIMIT 6`,
        [now.toISOString()],
      );
      const working = new Set(running.map((r) => r.agent_key));
      const ticker = paused
        ? [{ agent: 'orbit', name: names.orbit ?? 'Orbit', sentence: { key: paused.scope === 'day' ? 'ticker.ai_paused_day' : 'ticker.ai_paused_month', params: { count: paused.waiting } }, live: false }]
        : running.length
        ? running.map((r) => ({ agent: r.agent_key, name: names[r.agent_key] ?? r.agent_key, sentence: withAgent(r.activity, names[r.agent_key]), live: true }))
        : feedItems.slice(0, 1).map((f) => ({ agent: f.agent, name: names[f.agent] ?? f.agent, sentence: f.sentence, live: false }));

      const earningsRows = await tx.q(
        `SELECT agent_key, COALESCE(sum(value_amount), 0) AS value, COALESCE(sum(minutes_saved), 0) AS minutes
         FROM feed_events WHERE at >= (date_trunc('month', $1::timestamptz AT TIME ZONE $2) AT TIME ZONE $2) GROUP BY agent_key`,
        [now.toISOString(), tz],
      );
      const byAgent = earningsRows
        .filter((r) => r.agent_key !== 'orbit')
        .map((r) => ({ agent: r.agent_key, name: names[r.agent_key] ?? r.agent_key, value: num(r.value), minutes: num(r.minutes) }))
        .filter((r) => r.value > 0 || r.minutes > 0)
        .sort((a, b) => b.value - a.value);

      // The next few bookings still to come today (Today's "Up next").
      const upNext = (
        await tx.q(
          `SELECT bk.id, bk.start_at AS "startAt", c.name AS customer, sv.name AS service, st.name AS staff
           FROM bookings bk LEFT JOIN customers c ON c.id = bk.customer_id LEFT JOIN services sv ON sv.id = bk.service_id LEFT JOIN staff st ON st.id = bk.staff_id
           WHERE bk.deleted_at IS NULL AND bk.status IN ('pending', 'confirmed') AND bk.start_at > $1::timestamptz
             AND (bk.start_at AT TIME ZONE $2)::date = ($1::timestamptz AT TIME ZONE $2)::date
           ORDER BY bk.start_at LIMIT 3`,
          [now.toISOString(), tz],
        )
      ).map((r) => ({ id: r.id, startAt: new Date(r.startAt).toISOString(), customer: r.customer ?? null, service: r.service ?? null, staff: r.staff ?? null }));

      const cur = biz.currency;
      const money = (n: number) => `~m:${cur}:${n}`;
      const briefing: Sentence[] =
        briefingType === 'morning'
          ? [
              { key: 'brief.bookings_today', params: { count: num(s.bookings_today) } },
              ...(s.next_booking_at ? [{ key: 'brief.next_booking', params: { time: `~t:${new Date(s.next_booking_at).toISOString()}` } }] : []),
              { key: 'brief.money_yesterday', params: { amount: money(num(s.money_yesterday)) } },
              ...(num(s.spent_yesterday) > 0 ? [{ key: 'brief.spent_yesterday', params: { amount: money(num(s.spent_yesterday)) } }] : []),
              { key: 'brief.leads_yesterday', params: { count: num(s.leads_yesterday) } },
              ...(num(s.unpaid_invoices) > 0 ? [{ key: 'brief.unpaid', params: { count: num(s.unpaid_invoices), amount: money(num(s.unpaid_amount)) } }] : []),
            ]
          : [
              { key: 'brief.completed_today', params: { count: num(s.completed_today) } },
              { key: 'brief.money_today', params: { amount: money(num(s.money_today)) } },
              ...(num(s.spent_today) > 0 ? [{ key: 'brief.spent_today', params: { amount: money(num(s.spent_today)) } }] : []),
              { key: 'brief.leads_today', params: { count: num(s.leads_today) } },
              ...(num(s.no_shows_today) > 0 ? [{ key: 'brief.no_shows', params: { count: num(s.no_shows_today) } }] : []),
            ];

      const experience = await this.experience.forBridge(tx, businessId, now, tz, cur, {
        moneyToday: num(s.money_today),
        moneyYesterday: num(s.money_yesterday),
        spentYesterday: num(s.spent_yesterday),
        bookingsToday: num(s.bookings_today),
        nextBookingAt: s.next_booking_at ? new Date(s.next_booking_at).toISOString() : null,
        unpaidInvoices: num(s.unpaid_invoices),
        unpaidAmount: num(s.unpaid_amount),
        businessCreatedAt: new Date(biz.created_at).toISOString(),
      });

      return {
        business: { id: biz.id, name: biz.name, slug: biz.slug, timezone: tz, currency: cur, status: biz.status },
        owner: { firstName: (owner?.name ?? '').split(' ')[0] || null },
        now: now.toISOString(),
        dayPart: part,
        mode: briefingType,
        isNew: num(s.crew_events) === 0 && !hasHistory && num(s.bookings_today) === 0,
        paused,
        pulse: { ...pulse, numbers: { moneyToday: num(s.money_today), bookingsToday: num(s.bookings_today), needYou: cards.length, peopleWaiting: num(s.people_waiting) } },
        briefing,
        needsYou: cards,
        upNext,
        feed: groupFeed(feedItems, names).map((g) => ({ ...g, channel: (g.items[0] as any).channel ?? null, traceId: g.items.length === 1 ? (g.items[0].traceId ?? null) : null })),
        held: await this.hold.list(tx),
        ticker,
        earnings: { total: byAgent.reduce((a, r) => a + r.value, 0), minutesSaved: byAgent.reduce((a, r) => a + r.minutes, 0), byAgent },
        crew: agents.map((a) => ({ agent: a.agent_key, name: a.display_name, enabled: a.enabled, working: working.has(a.agent_key) })),
        suggestions: part === 'morning' ? ['suggest.today_look', 'suggest.who_unpaid_week', 'suggest.call_tomorrow'] : part === 'evening' ? ['suggest.how_today', 'suggest.tomorrow_bookings', 'suggest.who_unpaid_week'] : ['suggest.today_look', 'suggest.fill_slots', 'suggest.who_unpaid_week'],
        experience,
      };
    });
  }

  /** Needs You cards that expired get their safe default (usually "don't send"). */
  private async expireCards(tx: Tx) {
    const expired = await tx.q(
      `UPDATE approval_cards SET status = 'expired', decision = default_option, decided_at = now()
       WHERE status = 'pending' AND expires_at IS NOT NULL AND expires_at < now() RETURNING id, agent_key, task_id, type, context`,
    );
    for (const c of expired) {
      // Limit cards end on their own (reset, or the owner did not choose): no feed line; waiting chats stay with the team.
      if (c.type === 'limit_resume') await tx.q(`UPDATE conversations SET parked_for_limit_at = NULL WHERE id = ANY($1::uuid[])`, [c.context?.conversationIds ?? []]);
      if (c.type === 'limit_waiting' || c.type === 'limit_resume') continue;
      if (c.task_id) await tx.q(`UPDATE tasks SET status = 'cancelled', result = '{"reason":"card_expired"}' WHERE id = $1 AND status = 'waiting_approval'`, [c.task_id]);
      await postFeed(tx, 'orbit', 'card_expired', { key: c.type === 'handover' ? 'feed.orbit.handover_expired' : 'feed.orbit.card_expired' }, { entityType: 'approval_card', entityId: c.id });
    }
  }

  private async cards(tx: Tx, names: Record<string, string>) {
    const rows = await tx.q(
      `SELECT id, agent_key, type, title, context, suggested_action, options, expires_at, created_at, trace_id
       FROM approval_cards WHERE status = 'pending' ORDER BY created_at DESC LIMIT 20`,
    );
    return rows.map((r) => ({
      id: r.id,
      agent: r.agent_key,
      agentName: names[r.agent_key] ?? r.agent_key,
      type: r.type,
      channel: r.context?.channel ?? (Array.isArray(r.context?.channels) ? r.context.channels[0] : null),
      title: withAgent(r.title, names[r.agent_key]),
      context: r.context,
      suggestedAction: r.suggested_action,
      options: r.options,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
      traceId: r.trace_id,
    }));
  }

  private async snapshotPulse(tx: Tx, score: number, explanation: Sentence, inputs: unknown) {
    const recent = await tx.one(`SELECT 1 FROM pulse_snapshots WHERE at > now() - interval '15 minutes'`);
    if (!recent) await tx.q(`INSERT INTO pulse_snapshots (score, explanation, inputs) VALUES ($1, $2, $3)`, [score, JSON.stringify(explanation), JSON.stringify(inputs)]);
  }

  async decideCard(businessId: string, userId: string, cardId: string, optionKey: string, value?: string) {
    return this.db.withTenant(businessId, async (tx) => {
      const card = await tx.one(`SELECT * FROM approval_cards WHERE id = $1 FOR UPDATE`, [cardId]);
      if (!card) throw notFound('That card is no longer here.');
      if (card.status !== 'pending') throw badRequest('already_decided', 'This was already decided.');
      const option = (card.options as { key: string; outcome: 'approved' | 'rejected' | 'edited' }[]).find((o) => o.key === optionKey);
      if (!option) throw badRequest('invalid_option', 'That choice is not available for this card.');
      await tx.q(`UPDATE approval_cards SET status = $2, decision = $3, decided_by = $4, decided_at = now() WHERE id = $1`, [cardId, option.outcome, optionKey, userId]);
      let open: string | null = null;
      if (card.type === 'handover' && card.context?.conversationId) {
        // "Reply myself" takes the chat over; "Let Aria handle it" hands it back.
        if (option.outcome === 'edited') {
          await this.conversations.takeover(tx, card.context.conversationId, userId);
          open = `/inbox/${card.context.conversationId}`;
        } else await this.conversations.handback(tx, card.context.conversationId, userId);
      } else if (card.type === 'limit_waiting') {
        open = optionKey === 'upgrade' ? '/bridge?view=plan' : '/inbox';
      } else if (card.type === 'limit_resume') {
        await this.usage.decideResume(tx, card.context?.conversationIds ?? [], option.outcome === 'approved');
      } else if (card.type === 'discount' && option.outcome === 'edited' && card.context?.conversationId) {
        open = `/inbox/${card.context.conversationId}`;
      } else if (card.type === 'cash_checkin' && option.outcome === 'approved') {
        // "How much did you take in cash today?" — the answer is that day's cash sale.
        if (!value) throw badRequest('amount', 'Please enter the amount, e.g. 8,500.');
        await this.khata.logSale(tx, { amount: value, mode: 'cash', date: card.context?.date, via: 'checkin' }, userId);
      } else if (card.type === 'teach_approval') {
        // A staff member taught a price or rule change: it is saved only if the owner approves.
        await this.teach.decideCard(tx, card, option.outcome === 'approved', userId);
      } else if (card.type === 'correction' && option.outcome === 'approved') {
        // The correction goes through the same Undo window.
        await this.hold.sendCorrection(tx, card, userId);
      } else if (card.type === 'review_reply' && card.context?.reviewId && option.outcome === 'approved') {
        // The owner's OK (with their edits) is what puts a public reply on Google; the job posts it.
        const reply = value || card.context.suggestedReply;
        if (!reply) throw badRequest('reply', 'Please write a reply first.');
        tx.afterCommit(() => this.jobs.enqueue('powers.review_reply', { businessId, reviewId: card.context.reviewId, reply }).catch((e) => logger.error(`review reply not queued: ${e.message}`, e.stack, 'Bridge')));
      } else if (card.type === 'muse_posts') {
        if (option.outcome === 'approved') open = '/muse/review';
      } else if (card.type === 'reply_review' && card.context?.conversationId) {
        // "Review before sending": Aria's draft goes out only when the owner says so.
        if (option.outcome === 'approved') await this.conversations.addMessage(tx, card.context.conversationId, { direction: 'out', sender: card.agent_key, body: card.context.draft });
        else if (option.outcome === 'edited') open = `/inbox/${card.context.conversationId}`;
      }
      if (card.task_id) {
        const next = option.outcome === 'approved' ? 'queued' : 'cancelled';
        await tx.q(
          `UPDATE tasks SET status = $2, result = CASE WHEN $2 = 'cancelled' THEN jsonb_build_object('reason', $3::text) ELSE result END WHERE id = $1 AND status = 'waiting_approval'`,
          [card.task_id, next, `owner_${option.outcome}`],
        );
      }
      const agent = await tx.one(`SELECT display_name FROM agents WHERE agent_key = $1`, [card.agent_key]);
      if (!String(card.type).startsWith('limit_') && card.type !== 'cash_checkin' && card.type !== 'muse_posts') await postFeed(tx, 'orbit', `card_${option.outcome}`, { key: `feed.orbit.card_${option.outcome}`, params: { agent: agent?.display_name ?? card.agent_key } }, { entityType: 'approval_card', entityId: cardId });
      liveToBusiness(tx, { type: 'card.decided', data: { id: cardId } });
      return { ok: true, status: option.outcome, open };
    }, userId);
  }

  /**
   * Command Bar. Records the owner's request as an Orbit task; full understanding
   * and planning across the Crew (spec section 16) arrives in Phase 5.
   * Only the signed-in owner/staff can reach this route — never customer content.
   */
}

/** Inject the agent's (possibly renamed) display name so sentences say "Aria" or the owner's chosen name. */
function withAgent(s: Sentence, name?: string): Sentence {
  return name ? { ...s, params: { agent: name, ...(s.params ?? {}) } } : s;
}
