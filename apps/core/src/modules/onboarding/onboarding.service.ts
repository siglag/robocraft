import { defineTool, QueuePort } from '@friday/adapter-kit';
import {
  CHAPTERS,
  copyFor,
  OnboardingProgressDto,
  OnboardingState,
  questionById,
} from '@friday/contracts';
import {
  BadRequestException,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleInit,
} from '@nestjs/common';
import { z } from 'zod';
import { Ports } from '../../platform/adapters.js';
import {
  ContextContributors,
  OwnAddresses,
  SlotListeners,
  type TaskInfo,
  ToolCatalog,
} from '../../platform/agent-extensions.js';
import { Clock } from '../../platform/clock.js';
import { PrismaService } from '../../platform/prisma.service.js';
import { RealtimeHub } from '../../platform/realtime-hub.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { TaskRepository } from '../agent/task.repository.js';
import { AGENT_TASK_QUEUE } from '../agent/tool-pipeline.js';
import { AuditService } from '../audit/audit.service.js';
import { MemberNotifier } from '../notifications/member-notifier.js';
import { ruleSentence } from '../policy/policy.domain.js';
import { PolicyService } from '../policy/policy.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { humorOf, inQuietHours, nudgeDelayDays, progress, resumed } from './onboarding.domain.js';
import { OnboardingRepository } from './onboarding.repository.js';

export const NUDGE_QUEUE = 'onboarding.nudge';
export const STOCK_QUESTION = 'tour.stock';
export const STOCK_SETUP_GOAL =
  'Set up the stock list. The owner just told you, during the First Day interview, what they keep in stock. Add each item they named with inventory.upsertItems: its name in their words, and a unit if they gave one or it is obvious (kg, bag, box, bunch, piece). Add only what they named. Do not invent quantities, prices, reorder levels or suppliers. Then report in one or two short sentences what you added, and that they can set counts, reorder levels and suppliers on the Stock screen or just tell you.';
type Channel = 'card' | 'chat' | 'voice';

/**
 * "Friday's First Day" (docs/architecture/onboarding.md). Answers arrive as cards (app/web)
 * or through the agent's tools (chat/call); both land here.
 */
@Injectable()
export class OnboardingService implements OnModuleInit, OnApplicationBootstrap {
  readonly #log = new Logger('Onboarding');

  constructor(
    private readonly repo: OnboardingRepository,
    private readonly policy: PolicyService,
    private readonly tenancy: TenancyService,
    private readonly audit: AuditService,
    private readonly hub: RealtimeHub,
    private readonly notifier: MemberNotifier,
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContext,
    private readonly clock: Clock,
    private readonly ports: Ports,
    private readonly tools: ToolCatalog,
    private readonly contributors: ContextContributors,
    private readonly tasks: TaskRepository,
    private readonly own: OwnAddresses,
    private readonly slotListeners: SlotListeners,
  ) {}

  onModuleInit(): void {
    this.#registerTools();
    this.contributors.register(10, (task) => this.#businessProfile(task));
    this.contributors.register(50, (task) => this.#brief(task));
    this.own.register(async (tenantId) => {
      const owner = await this.tenancy.owner(tenantId);
      const slots = await this.repo.slots(owner?.id ?? null);
      return slots
        .filter(
          (s) => OWN_ADDRESS_SLOTS.includes(s.key) && (!s.memberId || s.memberId === owner?.id),
        )
        .map((s) => String(s.value));
    });
  }

  async onApplicationBootstrap(): Promise<void> {
    const queue = await this.ports.optional(QueuePort);
    await queue?.work<{ tenantId: string; memberId: string }>(NUDGE_QUEUE, (job) =>
      this.tenant.run({ tenantId: job.data.tenantId, memberId: job.data.memberId }, () =>
        this.nudge(job.data.memberId),
      ),
    );
  }

  // ── reads ────────────────────────────────────────────────────────────────

  async dto(memberId: string): Promise<OnboardingProgressDto> {
    const { record, p } = await this.#compute(memberId);
    const rules = (await this.policy.rules()).filter((r) => r.state === 'Proposed');
    return {
      state: p.state,
      humorLevel: record.humorLevel,
      trustPercent: p.trustPercent,
      chapters: p.chapters,
      next: p.next.map((q) => q.id),
      proposedRules: rules.map((r) => ({
        id: r.id,
        riskTier: r.riskTier,
        mode: r.mode,
        spendLimit: r.spendLimit,
        currency: r.currency,
        sentence: ruleSentence(r),
      })),
    };
  }

  // ── writes ───────────────────────────────────────────────────────────────

  async answer(
    memberId: string,
    questionId: string,
    value: unknown,
    channel: Channel,
  ): Promise<OnboardingProgressDto> {
    const q = questionById(questionId);
    if (!q) throw new BadRequestException(`Unknown question ${questionId}`);
    const parsed = q.value.safeParse(value);
    if (!parsed.success) throw new BadRequestException(z.prettifyError(parsed.error));
    const tenant = await this.tenancy.tenant(this.tenant.tenantId);

    await this.prisma.transaction(async () => {
      await this.repo.setSlot(memberId, q.slot, parsed.data, channel);
      await this.repo.log(memberId, q.id, channel, 'answered');
      const record = await this.repo.progress(memberId);
      const humor = q.slot === 'member.humor' ? humorOf(parsed.data) : record.humorLevel;
      await this.repo.saveProgress(memberId, {
        state: resumed(record.state),
        humorLevel: humor,
        trustXp: record.trustXp + (q.importance === 'high' ? 15 : 10),
        ignoredNudges: 0,
      });
      if (q.slot === 'member.name')
        await this.tenancy.updateMember(tenant.id, memberId, { displayName: String(parsed.data) });
      if (q.slot === 'member.language')
        await this.tenancy.updateMember(tenant.id, memberId, { locale: String(parsed.data) });
      const rule = q.proposes?.(parsed.data, { currency: tenant.currency });
      if (rule) {
        await this.policy.propose(
          {
            riskTier: rule.riskTier,
            mode: rule.mode,
            spendLimit: rule.spendLimit ?? null,
            currency: rule.currency ?? null,
          },
          'onboarding',
        );
      }
      await this.audit.record('onboarding.answered', { questionId, channel });
    });
    if (q.id === STOCK_QUESTION) await this.#setUpStock(memberId, String(parsed.data));
    await this.slotListeners.changed(q.slot, parsed.data);
    return this.#publish(memberId);
  }

  /**
   * The owner listed what they keep in stock: Friday turns it into the stock list in the
   * background, then tells them in chat. Only what they said, no invented numbers.
   */
  async #setUpStock(memberId: string, answer: string): Promise<void> {
    const queue = await this.ports.optional(QueuePort);
    if (!queue) return;
    const task = await this.tasks.create({
      memberId,
      threadId: null,
      origin: 'trigger',
      profile: 'background',
      goal: `${STOCK_SETUP_GOAL}\n\nWhat the owner said: "${answer.replaceAll('"', "'")}"`,
    });
    await queue.send(AGENT_TASK_QUEUE, { tenantId: this.tenant.tenantId, taskId: task.taskId });
  }

  async skip(memberId: string, questionId: string, mode: 'later' | 'never', channel: Channel) {
    if (!questionById(questionId)) throw new BadRequestException(`Unknown question ${questionId}`);
    await this.repo.log(memberId, questionId, channel, mode === 'never' ? 'skipped' : 'deferred');
    const record = await this.repo.progress(memberId);
    await this.repo.saveProgress(memberId, { state: resumed(record.state) });
    return this.#publish(memberId);
  }

  /** "Not now": Friday stops the interview and comes back later through nudges (§4). */
  async pause(memberId: string, deferred = false) {
    const record = await this.repo.progress(memberId);
    if (record.state !== 'Completed') {
      await this.repo.saveProgress(memberId, {
        state: deferred ? 'Deferred' : 'Paused',
        pausedAt: this.clock.now(),
      });
      await this.#scheduleNudge(memberId, record.ignoredNudges);
    }
    return this.#publish(memberId);
  }

  async resume(memberId: string) {
    const record = await this.repo.progress(memberId);
    await this.repo.saveProgress(memberId, { state: resumed(record.state), pausedAt: null });
    return this.#publish(memberId);
  }

  /** Marks the interview as started, e.g. on the first call. */
  async start(memberId: string): Promise<OnboardingState> {
    const record = await this.repo.progress(memberId);
    if (record.state === 'NotStarted')
      await this.repo.saveProgress(memberId, { state: 'InProgress' });
    return resumed(record.state);
  }

  /** A nudge job fired: a push like "Got 30 seconds?", within the rules of §4. */
  async nudge(memberId: string): Promise<void> {
    const { record, p } = await this.#compute(memberId);
    if (p.state === 'Completed' || p.next.length === 0) return;
    const tenant = await this.tenancy.tenant(this.tenant.tenantId);
    const slots = await this.repo.slots(memberId);
    const quiet = slots.find((s) => s.key === 'member.quietHours')?.value;
    const local = new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
      timeZone: tenant.timezone,
    }).formatToParts(this.clock.now());
    const hour = Number(local.find((x) => x.type === 'hour')?.value ?? 12);
    const minute = Number(local.find((x) => x.type === 'minute')?.value ?? 0);
    if (inQuietHours(typeof quiet === 'string' ? quiet : null, hour, minute)) {
      await this.#scheduleNudge(memberId, record.ignoredNudges, 3);
      return;
    }
    const member = await this.tenancy.member(tenant.id, memberId);
    const lang = member.locale === 'ar' ? 'ar' : 'en';
    await this.notifier.push(memberId, {
      title: lang === 'ar' ? 'جمعة' : 'Friday',
      body:
        lang === 'ar'
          ? 'عندك ٣٠ ثانية؟ عندي ٣ أسئلة سريعة.'
          : 'Got 30 seconds? I have 3 quick questions so I can do more for you.',
      data: { type: 'onboarding.nudge' },
    });
    this.hub.send(memberId, { type: 'onboarding.updated', progress: await this.dto(memberId) });
    await this.repo.saveProgress(memberId, { ignoredNudges: record.ignoredNudges + 1 });
    await this.#scheduleNudge(memberId, record.ignoredNudges + 1);
  }

  /**
   * Whether the member is in their quiet hours right now, and what they said to do about
   * urgent things then (onboarding "When can I bother you?").
   */
  async reachability(memberId: string): Promise<{
    quiet: boolean;
    quietHours: string | null;
    urgent: 'ring' | 'push' | 'wait' | null;
  }> {
    const tenant = await this.tenancy.tenant(this.tenant.tenantId);
    const slots = await this.repo.slots(memberId);
    const mine = (key: string) =>
      slots.find((s) => s.key === key && (s.memberId === memberId || s.memberId === null))?.value;
    const quietHours =
      typeof mine('member.quietHours') === 'string' ? String(mine('member.quietHours')) : null;
    const urgent = mine('member.urgentChannel');
    const local = new Intl.DateTimeFormat('en-GB', {
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
      timeZone: tenant.timezone,
    }).formatToParts(this.clock.now());
    const hour = Number(local.find((x) => x.type === 'hour')?.value ?? 12);
    const minute = Number(local.find((x) => x.type === 'minute')?.value ?? 0);
    return {
      quiet: inQuietHours(quietHours, hour, minute),
      quietHours,
      urgent: urgent === 'ring' || urgent === 'push' || urgent === 'wait' ? urgent : null,
    };
  }

  // ── agent integration ────────────────────────────────────────────────────

  #registerTools(): void {
    const forPeople = (t: TaskInfo) => t.memberId !== null && t.profile !== 'background';
    this.tools.register(
      defineTool({
        id: 'profile.record',
        description:
          'Save the answer to an onboarding question (the "First Day" interview). Use the exact question id from your brief. Values: text answers as strings, numbers as numbers, choices as one of the listed option values.',
        risk: 'T0_READ',
        latency: 'fast',
        input: z.object({
          questionId: z.string(),
          value: z.union([z.string(), z.number(), z.boolean()]),
        }),
        output: z.object({
          saved: z.boolean(),
          nextQuestions: z.array(z.string()),
          trustPercent: z.number(),
        }),
        run: async ({ questionId, value }, ctx) => {
          if (!ctx.memberId) throw new Error('No member');
          const q = questionById(questionId);
          // Models often send numbers as strings ("300"); accept them for numeric questions.
          const coerced =
            typeof value === 'string' &&
            q &&
            q.value.safeParse(Number(value)).success &&
            !q.value.safeParse(value).success
              ? Number(value)
              : value;
          const dto = await this.answer(ctx.memberId, questionId, coerced, 'chat');
          return {
            saved: true,
            nextQuestions: dto.next.slice(0, 3),
            trustPercent: dto.trustPercent,
          };
        },
      }),
      forPeople,
    );
    this.tools.register(
      defineTool({
        id: 'onboarding.skip',
        description:
          'The person does not want to answer an onboarding question. mode "later" asks again in a few days, "never" stops asking it.',
        risk: 'T0_READ',
        latency: 'fast',
        input: z.object({
          questionId: z.string(),
          mode: z.enum(['later', 'never']).default('later'),
        }),
        output: z.object({ skipped: z.boolean() }),
        run: async ({ questionId, mode }, ctx) => {
          if (!ctx.memberId) throw new Error('No member');
          await this.skip(ctx.memberId, questionId, mode, 'chat');
          return { skipped: true };
        },
      }),
      forPeople,
    );
    this.tools.register(
      defineTool({
        id: 'onboarding.pause',
        description:
          'The person wants to stop the onboarding interview for now. Friday will continue it another time.',
        risk: 'T0_READ',
        latency: 'fast',
        input: z.object({}),
        output: z.object({ paused: z.boolean() }),
        run: async (_input, ctx) => {
          if (!ctx.memberId) throw new Error('No member');
          await this.pause(ctx.memberId);
          return { paused: true };
        },
      }),
      forPeople,
    );
  }

  /**
   * What the owner told Friday (memory module, kept here for the MVP): the business, then this
   * person. Missing essentials are called out, so the model asks instead of guessing.
   */
  async #businessProfile(task: TaskInfo) {
    // Background work has no one on the other end; it works for the owner.
    const who = task.memberId ?? (await this.tenancy.owner(task.tenantId))?.id ?? null;
    const slots = await this.repo.slots(who);
    const value = (key: string) => slots.find((s) => s.key === key)?.value;
    const business = slots.filter((s) => !s.key.startsWith('policy.') && !isPersonal(s.key));
    const lines = business.map((s) => `${labelOf(s.key)}: ${show(s.key, s.value)}`);
    if (value('business.description') === undefined) {
      lines.unshift(
        'You do not know yet what this business does. Do not guess from its name. If it matters for what they ask, ask them first (it is the First Day question boss.business).',
      );
    }
    const personal = who
      ? slots
          .filter((s) => isPersonal(s.key) && s.memberId === who)
          .map((s) => `${labelOf(s.key)}: ${show(s.key, s.value)}`)
      : [];
    return {
      title: 'What the owner told you',
      lines: [
        ...lines,
        ...(personal.length
          ? [task.memberId ? 'About the person you are talking to:' : 'About the owner:']
          : []),
        ...personal,
      ],
    };
  }

  /** The interview brief (onboarding.md §2): next questions, humor, and how hard to push. */
  async #brief(task: TaskInfo) {
    if (!task.memberId || task.profile === 'background') return null;
    const { record, p } = await this.#compute(task.memberId);
    if (p.state === 'Completed' || p.next.length === 0) return null;
    const member = await this.tenancy.member(task.tenantId, task.memberId);
    const lang = member.locale === 'ar' ? 'ar' : 'en';
    const questions = p.next.slice(0, 3).map((q) => {
      const options = q.options
        ? ` Options: ${q.options.map((o) => `${o.value} (${o.label[lang]})`).join(', ')}.`
        : '';
      return `[${q.id}] ${copyFor(q, lang, record.humorLevel)}${options}`;
    });
    const active = p.state === 'NotStarted' || p.state === 'InProgress' || p.state === 'Essentials';
    const lines = [
      `Interview state: ${p.state}. Trust meter: ${p.trustPercent}%. Humor level: ${record.humorLevel ?? 'not set yet (ask it first)'}.`,
      `Chapters: ${p.chapters.map((c) => `${CHAPTERS.find((x) => x.id === c.id)?.title.en} ${c.answered}/${c.total}`).join('; ')}.`,
      'Next questions (ask in this order, one at a time):',
      ...questions,
      'Save each answer with profile.record straight away. If they skip a question, use onboarding.skip. If they want to stop, use onboarding.pause and say you will continue another time, with no guilt-trip.',
      'Match the humor level: off = no jokes, light = warm and plain, full = playful (the question wording above already fits).',
    ];
    if (task.profile === 'voice' && active) {
      lines.unshift(
        'This is the "First Day" interview: you are the new hire, interviewing your new boss. Keep it light and quick, about 1-2 minutes per chapter. When a chapter is done, say so and ask if they want to keep going.',
      );
    } else if (active && p.state !== 'Essentials') {
      lines.unshift(
        "You are still getting to know this person. Help with whatever they ask first. Now and then, when the conversation is calm and you haven't asked one recently, ask one of the next questions after your answer. Never ask in two replies in a row, never ask one they skipped or ignored again in the same conversation, and never when they are busy with a task.",
      );
    } else {
      lines.unshift(
        'The interview is paused or optional now. Do not run it. Only ask one of these questions if the answer is needed for what you are doing right now (for example, a spending limit before an order).',
      );
    }
    return { title: 'Getting to know the boss (onboarding)', lines };
  }

  // ── helpers ──────────────────────────────────────────────────────────────

  async #compute(memberId: string) {
    const record = await this.repo.progress(memberId);
    const slots = await this.repo.slots(memberId);
    const answeredSlots = new Set(
      slots.filter((s) => s.memberId === null || s.memberId === memberId).map((s) => s.key),
    );
    const p = progress({
      answeredSlots,
      skips: await this.repo.skips(memberId),
      state: record.state,
      now: this.clock.now(),
    });
    if (p.state !== record.state) await this.repo.saveProgress(memberId, { state: p.state });
    return { record, p };
  }

  async #publish(memberId: string): Promise<OnboardingProgressDto> {
    const dto = await this.dto(memberId);
    this.hub.send(memberId, { type: 'onboarding.updated', progress: dto });
    return dto;
  }

  async #scheduleNudge(memberId: string, ignored: number, overrideHours?: number): Promise<void> {
    const queue = await this.ports.optional(QueuePort);
    if (!queue) return;
    const seconds = overrideHours ? overrideHours * 3600 : nudgeDelayDays(ignored) * 86_400;
    await this.repo.saveProgress(memberId, {
      nextNudgeAt: new Date(this.clock.now().getTime() + seconds * 1000),
    });
    await queue.send(
      NUDGE_QUEUE,
      { tenantId: this.tenant.tenantId, memberId },
      { delaySeconds: seconds, singletonKey: `nudge:${memberId}` },
    );
    this.#log.debug(`nudge for ${memberId} in ${seconds}s`);
  }
}

/** Where the owner can be reached themself: messages there are notes to them, not in their name. */
const OWN_ADDRESS_SLOTS = ['member.whatsapp', 'member.discord', 'tools.email'];

const LABELS: Record<string, string> = {
  'business.description': 'What the business does',
  'business.products': 'Main products or services',
  'business.city': 'City',
  'business.branches': 'Branches',
  'business.hours': 'Opening hours',
  'business.teamSize': 'People working there',
  'business.painPoints': 'Biggest headache right now',
  'business.goals': 'Goal for the next three months',
  'money.suppliers': 'Main suppliers',
  'money.monthlySpend': 'Monthly spend on supplies',
  'preferences.supplierPriceIncrease': 'If a supplier raises prices',
  'tools.where': 'Where they keep track of the business',
  'tools.email': 'Work email',
  'tools.webmail': 'Reads email in (pass this as the email service)',
  'member.whatsapp': 'Their own WhatsApp number',
  'member.discord': 'Their own Discord (channel or username)',
  'tools.watch':
    'How often to check WhatsApp, email and Discord for new messages (minutes, or off)',
  'tools.watchRules': 'What to do with new messages',
  'member.name': 'Their name (use it rarely)',
  'member.language': 'Language',
  'member.humor': 'Humor',
  'member.quietHours': 'Do not contact them',
  'member.urgentChannel': 'If something is urgent at night',
};

const VALUES: Record<string, Record<string, string>> = {
  'preferences.supplierPriceIncrease': {
    pay: 'just pay it',
    haggle: 'haggle first',
    ask: 'ask the owner',
    quit: 'look for another supplier',
  },
  'member.humor': {
    off: 'none, strictly business',
    light: 'a little, warm and plain',
    full: 'playful, jokes welcome',
  },
  'member.language': { en: 'English', ar: 'Arabic' },
  'member.urgentChannel': {
    ring: 'call them',
    push: 'send a notification',
    wait: 'let them sleep and handle it',
  },
  'tools.where': {
    spreadsheets: 'spreadsheets',
    whatsapp: 'WhatsApp chats',
    notebook: 'a notebook',
    head: 'in their head',
  },
};

const isPersonal = (key: string) => key.startsWith('member.');

const show = (key: string, value: unknown) =>
  typeof value === 'string'
    ? (VALUES[key]?.[value] ?? value)
    : typeof value === 'number'
      ? String(value)
      : JSON.stringify(value);

/** "business.teamSize" → "Business team size", for slots without a label. */
const labelOf = (key: string) => {
  if (LABELS[key]) return LABELS[key];
  const words = key
    .replace(/\./g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
