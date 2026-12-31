import { Injectable } from '@nestjs/common';
import { planAllowsPower, translate, type BusinessType, type PlanFeatures } from '@orbit/shared';
import { DbService, type Tx } from '../db/db.service';
import { agentName, fact, firstName, recordTrace } from '../trust/trace';
import { TemplatesService } from '../templates/templates.service';
import { KnowledgeService } from '../knowledge/knowledge.service';
import { BookingsService } from '../bookings/bookings.service';
import { BookingChangesService } from '../bookings/booking-changes.service';
import { NudgeService } from '../nudge/nudge.service';
import { ConversationsService } from '../inbox/conversations.service';
import { UsageService } from '../billing/usage.service';
import { finishActivity, startActivity } from '../common/feed';
import { liveToBusiness } from '../realtime/live';
import { logger } from '../logger';
import { AiService } from './ai.service';
import { LOW_CONFIDENCE } from '../voice/transcribe.service';
import { ariaSystemPrompt, amountsIn, detectLanguage, percentsIn, wantsHuman, plainText } from './prompts';
import { runTool, todayLabel, toolsFor, type ToolContext } from './tools';
import type { AiBlock, AiMessage } from './provider';

const MAX_STEPS = 6;
const HISTORY = 24;

export interface AriaResult {
  replied: boolean;
  text?: string;
  handover?: boolean;
  reason?: string;
}

/** Aria's replies to one chat in 24 hours; far more than any real booking needs. */
const MAX_REPLIES_A_DAY = 60;
/** Read-only tools while Aria checks what an unclear voice note said. */
const CLARIFY_TOOLS = ['search_knowledge', 'send_service_info', 'get_customer', 'check_availability', 'handover_to_human'];

/**
 * Aria — front desk. Runs one turn of the agent loop for a conversation:
 * build context from THIS business only, call the model with Aria's tools,
 * execute tool calls inside the business's RLS context, apply guardrails,
 * then save and push the reply.
 */
@Injectable()
export class AriaService {
  constructor(
    private readonly db: DbService,
    private readonly ai: AiService,
    private readonly templates: TemplatesService,
    private readonly knowledge: KnowledgeService,
    private readonly bookings: BookingsService,
    private readonly nudge: NudgeService,
    private readonly conversations: ConversationsService,
    private readonly usage: UsageService,
    private readonly changes: BookingChangesService,
  ) {}

  async reply(businessId: string, conversationId: string, now = new Date()): Promise<AriaResult> {
    const prep = await this.db.withTenant(businessId, async (tx) => {
      const conv = await tx.one(`SELECT * FROM conversations WHERE id = $1`, [conversationId]);
      if (!conv) return null;
      const biz = await tx.one(`SELECT b.*, p.address, p.phone, p.hours, p.description, p.policies, p.holidays, p.hours_changes, p.guardrails FROM businesses b JOIN business_profiles p ON p.business_id = b.id WHERE b.id = $1`, [businessId]);
      // Phone calls are answered by Vox with the same knowledge and tools.
      const agentKey: 'aria' | 'vox' = conv.channel === 'phone' ? 'vox' : 'aria';
      const agent = await tx.one(`SELECT display_name, personality, enabled FROM agents WHERE agent_key = $1`, [agentKey]);
      const services = await tx.q(`SELECT id, name, duration_min, price::float AS price, description FROM services WHERE active AND deleted_at IS NULL ORDER BY sort_order`);
      const staff = await tx.q(`SELECT id, name FROM staff WHERE active AND deleted_at IS NULL ORDER BY created_at`);
      const history = await tx.q(`SELECT direction, sender, body, meta FROM messages WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT $2`, [conversationId, HISTORY]);
      const customer = conv.customer_id ? await tx.one(`SELECT name FROM customers WHERE id = $1`, [conv.customer_id]) : null;
      // Plan allowance (daily / monthly, with grace for chats already under way). Customers never hear about it.
      const allowance = conv.handled_by === 'aria' ? await this.usage.check(tx, conversationId, now) : { allowed: true };
      const overLimit = !allowance.allowed ? (allowance.scope ?? 'day') : null;
      // A channel that came with a paid plan stays connected after the plan ends, but the team answers it.
      const plan = await tx.one<{ features: PlanFeatures }>(`SELECT p.features FROM businesses b JOIN plans p ON p.id = b.plan_id WHERE b.id = app_current_business()`);
      const offPlan = !['website_chat', 'chat_link', 'phone'].includes(conv.channel) && !planAllowsPower(plan!.features, conv.channel);
      // One chat counts once against the plan however long it runs, so one person writing without end is stopped here.
      const today = await tx.one<{ n: number }>(`SELECT count(*)::int AS n FROM messages WHERE conversation_id = $1 AND direction = 'out' AND sender IN ('aria', 'vox') AND created_at > now() - interval '24 hours'`, [conversationId]);
      const endless = conv.channel !== 'phone' && today!.n >= MAX_REPLIES_A_DAY;
      return { conv, biz, agent, agentKey, services, staff, history: history.reverse(), customer, overLimit, offPlan, endless };
    });
    if (!prep) return { replied: false };
    const { conv, biz, agent, history, agentKey } = prep;
    if (conv.handled_by !== 'aria') return { replied: false, reason: 'human_handling' };
    const lastIn = [...history].reverse().find((m) => m.direction === 'in');
    if (!lastIn) return { replied: false };
    const language = detectLanguage(lastIn.body, conv.language ?? biz.default_language);
    if (language !== conv.language) await this.db.withTenant(businessId, (tx) => tx.q(`UPDATE conversations SET language = $2 WHERE id = $1`, [conversationId, language]));
    const say = (key: string) => translate(['en', 'hi', 'kn'].includes(language) ? language : 'en', key, { business: biz.name });

    // Guardrails that never wait for the AI.
    if (!agent?.enabled || biz.status === 'paused') return this.finish(businessId, conversationId, agentKey, say('aria.auto.team_will_reply'), { handover: 'Aria is switched off' });
    if (prep.endless) return this.finish(businessId, conversationId, agentKey, say('aria.auto.team_will_reply'), { handover: 'A very long chat today. Please have a look' });
    if (prep.offPlan) return this.finish(businessId, conversationId, agentKey, say('aria.auto.team_will_reply'), { handover: 'This channel is not on your plan now. Upgrade and Aria answers here again' });
    if (prep.overLimit) {
      // Orbit is paused for this business: one polite note to the customer, the chat waits for the team.
      await this.db.withTenant(businessId, (tx) => this.usage.park(tx, conversationId, prep.overLimit!, language, now));
      return { replied: false, handover: true, reason: 'limit' };
    }
    // A voice note Orbit could not hear at all: ask them to send it again or type it.
    const voice = lastIn.meta?.voice;
    if (voice && !voice.heard) return this.finish(businessId, conversationId, agentKey, say('aria.auto.voice_unclear'), {});
    const unsure = !!voice && voice.confidence != null && voice.confidence < LOW_CONFIDENCE;
    if (wantsHuman(lastIn.body)) return this.finish(businessId, conversationId, agentKey, say('aria.auto.handover'), { handover: 'Customer asked for a person' });

    const template = await this.templates.get(biz.type as BusinessType);
    const system = ariaSystemPrompt({
      agentName: agent.display_name,
      personality: agent.personality,
      business: { name: biz.name, type: biz.type, currency: biz.currency, timezone: biz.timezone, languages: biz.supported_languages, defaultLanguage: biz.default_language },
      profile: { address: biz.address, phone: biz.phone, hours: biz.hours, description: biz.description, policies: biz.policies, holidays: biz.holidays, hoursChanges: biz.hours_changes, guardrails: biz.guardrails },
      services: prep.services,
      staff: prep.staff,
      template,
    }) + (conv.channel === 'phone' ? PHONE_RULES : '');
    const messages: AiMessage[] = toMessages(history);
    // Volatile facts go after the cached prefix as a mid-conversation system note.
    messages.push({
      role: 'system' as any,
      content: `Now: ${todayLabel(now, biz.timezone)} local time. Customer language: ${language}.${prep.customer?.name ? ` Customer: ${prep.customer.name}.` : ' Customer not identified yet.'} Channel: ${conv.channel}.`,
    } as any);
    // Not sure what was said in the voice note: look things up, but change nothing until the customer confirms.
    const tools = unsure ? toolsFor(agentKey).filter((t) => CLARIFY_TOOLS.includes(t.name)) : toolsFor(agentKey);
    if (unsure) {
      messages.push({
        role: 'system' as any,
        content: `The customer sent a voice note and the transcript may be wrong (heard: "${lastIn.body.slice(0, 300)}"). Do not book, move or cancel anything yet. Reply with one short question that repeats what you understood and asks them to confirm, in their language.`,
      } as any);
    }
    const effects: ToolContext['effects'] = { quotedAmounts: prep.services.filter((s) => s.price !== null).map((s) => Number(s.price)) };
    const who = prep.customer?.name?.split(' ')[0] ?? null;
    const taskId = await this.db.withTenant(businessId, (tx) =>
      startActivity(tx, agentKey, `Reply on ${conv.channel}`, { key: who ? 'activity.aria.replying' : 'activity.aria.replying_visitor', params: { customer: who ?? '', channel: `@channel.${conv.channel}` } }, { conversationId }),
    );

    let finalText = '';
    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        const res = await this.ai.complete(businessId, agentKey, { system, messages, tools, maxTokens: 2000 }, { conversationId, taskId });
        if (res.stopReason === 'refusal') {
          await this.db.withTenant(businessId, (tx) => finishActivity(tx, taskId, 'done', { refusal: true }));
          return this.finish(businessId, conversationId, agentKey, say('aria.auto.handover'), { handover: 'Aria could not help with this request' });
        }
        messages.push({ role: 'assistant', content: res.content as any });
        const calls = res.content.filter((b): b is Extract<AiBlock, { type: 'tool_use' }> => b.type === 'tool_use');
        if (!calls.length) {
          finalText = res.content.filter((b) => b.type === 'text').map((b: any) => b.text).join('\n').trim();
          break;
        }
        const results: any[] = [];
        for (const call of calls) {
          const out = await this.db.withTenant(businessId, (tx) =>
            runTool({ tx, agent: agentKey, conversationId, channel: conv.channel, language, now, services: { knowledge: this.knowledge, bookings: this.bookings, nudge: this.nudge, changes: this.changes }, effects }, call.name, call.input),
          ).catch((e) => {
            logger.error(`tool ${call.name} failed: ${e.message}`, e.stack, 'Aria');
            return { content: JSON.stringify({ error: 'That did not work. Offer to have the team follow up.' }), isError: true };
          });
          results.push({ type: 'tool_result', tool_use_id: call.id, content: out.content, is_error: out.isError || undefined });
        }
        messages.push({ role: 'user', content: results });
      }
    } catch (e) {
      logger.error(`Aria failed: ${(e as Error).message}`, (e as Error).stack, 'Aria');
      await this.db.withTenant(businessId, (tx) => finishActivity(tx, taskId, 'failed', null, (e as Error).message));
      return this.finish(businessId, conversationId, agentKey, say('aria.auto.trouble'), { handover: 'Orbit could not reach its AI service', failure: true });
    }

    // Never send a price that did not come from the business's own data.
    const invented = amountsIn(finalText).filter((a) => !effects.quotedAmounts.includes(a));
    if (invented.length) {
      logger.warn(`blocked reply with unverified amounts ${invented.join(',')}`, 'Aria');
      finalText = say('aria.auto.check_price');
      effects.handover ??= { reason: 'Customer asked about a price Orbit could not confirm' };
    }
    // The owner's discount limit (taught: "never give more than 10% off") is checked here, not just asked for.
    const maxDiscount = Number(biz.guardrails?.maxDiscountPct ?? 0);
    const tooBig = percentsIn(finalText).filter((p) => p > maxDiscount);
    if (tooBig.length && /\boff\b|discount|छूट|डिस्काउंट|ರಿಯಾಯಿತಿ|ಡಿಸ್ಕೌಂಟ್/i.test(finalText)) {
      logger.warn(`blocked reply offering ${tooBig.join(',')}% (limit ${maxDiscount}%)`, 'Aria');
      finalText = say('aria.auto.discount_check');
      effects.handover ??= { reason: maxDiscount ? `Customer wants more than the ${maxDiscount}% discount limit` : 'Customer asked for a discount' };
    }
    finalText = plainText(finalText);
    if (!finalText) finalText = say(effects.handover ? 'aria.auto.handover' : 'aria.auto.trouble');
    await this.db.withTenant(businessId, (tx) => finishActivity(tx, taskId, 'done', { handover: !!effects.handover }));
    return this.finish(businessId, conversationId, agentKey, finalText, { handover: effects.handover?.reason });
  }

  private async finish(businessId: string, conversationId: string, agentKey: string, text: string, o: { handover?: string; failure?: boolean }): Promise<AriaResult> {
    const held = await this.db.withTenant(businessId, async (tx) => {
      // "Review before sending" (Crew → Safety): the owner approves Aria's reply on this channel first.
      if (!o.handover && !o.failure && agentKey === 'aria' && (await this.reviewFirst(tx, conversationId, text))) return true;
      await this.conversations.addMessage(tx, conversationId, { direction: 'out', sender: agentKey, body: text });
      if (o.failure) await tx.q(`UPDATE conversations SET ai_failures = ai_failures + 1 WHERE id = $1`, [conversationId]);
      if (o.handover) await this.conversations.handover(tx, conversationId, o.handover);
      else await tx.q(`UPDATE conversations SET ai_failures = 0 WHERE id = $1`, [conversationId]);
      return false;
    });
    if (held) return { replied: false, reason: 'review_before_send' };
    return { replied: true, text, handover: !!o.handover, reason: o.handover };
  }

  /** If the owner reviews replies on this channel, Aria's draft becomes a Needs You card instead of a message. */
  private async reviewFirst(tx: Tx, conversationId: string, draft: string) {
    const r = await tx.one(
      `SELECT cv.channel, cv.customer_id, p.review_before_send AS review FROM conversations cv JOIN business_profiles p ON p.business_id = cv.business_id WHERE cv.id = $1`,
      [conversationId],
    );
    if (!r || r.channel === 'phone' || r.review?.[r.channel] !== true) return false;
    const c = r.customer_id ? await tx.one(`SELECT name, phone FROM customers WHERE id = $1`, [r.customer_id]) : null;
    const who = firstName(c);
    const traceId = await recordTrace(tx, {
      agent: 'aria', customerId: r.customer_id ?? null,
      action: { key: 'why.action.aria.drafted', params: { agent: await agentName(tx, 'aria'), customer: who } },
      trigger: { kind: 'inbound_message', ref: { type: 'conversation', id: conversationId } }, approver: { kind: 'owner' },
      rule: { code: 'safety.review_before_send', label: { key: 'why.rule.safety.review_before_send' }, setting: '/bridge?view=crew&section=safety' },
      facts: [fact('channel', 'why.fact.review_on', { channel: `@channel.${r.channel}` })],
    });
    await tx.q(
      `INSERT INTO approval_cards (agent_key, type, title, context, suggested_action, options, default_option, expires_at, trace_id)
       VALUES ('aria', 'reply_review', $1, $2, $3, $4, 'no', now() + interval '12 hours', $5)`,
      [
        JSON.stringify({ key: 'card.reply_review', params: { customer: who } }),
        JSON.stringify({ conversationId, draft, channel: r.channel }),
        JSON.stringify({ text: draft }),
        JSON.stringify([
          { key: 'send', label: 'card.option.send', style: 'primary', outcome: 'approved' },
          { key: 'edit', label: 'card.option.reply_myself', style: 'secondary', outcome: 'edited' },
          { key: 'no', label: 'card.option.dont_send', style: 'ghost', outcome: 'rejected' },
        ]),
        traceId,
      ],
    );
    liveToBusiness(tx, { type: 'card.new' });
    return true;
  }
}

/** Added to the system prompt on phone calls (Vox). */
const PHONE_RULES = `

ON A PHONE CALL
- You are speaking on the phone, not texting. Your words are read aloud: one or two short sentences per turn, then let the caller talk.
- Never read out links, emojis, ids or lists of more than three items. Say times naturally ("Tuesday at 4 in the afternoon").
- Write amounts as ₹500 (they are spoken correctly); still only prices from the service list or tools.
- The caller's number is known: use it as their mobile number when booking, after confirming their name. Say a confirmation message will follow; do not mention links.
- If you did not catch something, ask them to repeat it briefly. If the caller wants a person, or you cannot help, say you are connecting them to the team and call handover_to_human.`;

/** DB messages -> model turns. Customer = user; Aria and staff = assistant. */
function toMessages(rows: { direction: string; sender: string; body: string }[]): AiMessage[] {
  const out: AiMessage[] = [];
  for (const r of rows) {
    const role = r.direction === 'in' ? 'user' : 'assistant';
    const text = r.direction === 'out' && r.sender.startsWith('user:') ? `[A team member replied] ${r.body}` : r.body;
    const last = out[out.length - 1];
    if (last && last.role === role) last.content = `${last.content as string}\n${text}`;
    else out.push({ role, content: text });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}
