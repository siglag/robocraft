import { defineTool, MediaPort, QueuePort, RingPort } from '@friday/adapter-kit';
import { CallJoinDto } from '@friday/contracts';
import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnApplicationBootstrap,
  type OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import { Ports } from '../../platform/adapters.js';
import {
  ContextContributors,
  type TaskInfo,
  ToolCatalog,
} from '../../platform/agent-extensions.js';
import { APP_CONFIG, AppConfig } from '../../platform/config.js';
import { OutboxService } from '../../platform/outbox.service.js';
import { PrismaService } from '../../platform/prisma.service.js';
import { RealtimeHub } from '../../platform/realtime-hub.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { AgentRuntime } from '../agent/agent-runtime.service.js';
import { TaskRepository } from '../agent/task.repository.js';
import { OPEN } from '../approvals/approval.domain.js';
import { ApprovalsService } from '../approvals/approvals.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ConversationRepository } from '../conversation/conversation.repository.js';
import { MemberNotifier } from '../notifications/member-notifier.js';
import { OnboardingService } from '../onboarding/onboarding.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { type CallRecord, CallsRepository } from './calls.repository.js';
import { VoiceSettingsService } from './voice-settings.service.js';

export const RING_TIMEOUT_QUEUE = 'call.ring-timeout';

interface PreparedGreeting {
  readonly parts: string[];
  readonly controller: AbortController;
  done: boolean;
  wake: (() => void) | null;
}

/** What Friday is told when a call connects, so it opens the conversation. */
export function greetingNote(direction: 'inbound' | 'outbound', name: string): string {
  return direction === 'outbound'
    ? `${name} just answered your call. Say a quick, relaxed hi and why you called.`
    : `${name} just called you. Open with a brief, natural, relaxed greeting (just a few words, like "Hey." or "Hey ${name}, what's up?").`;
}

@Injectable()
export class CallsService implements OnModuleInit, OnApplicationBootstrap {
  readonly #log = new Logger('Calls');

  constructor(
    private readonly repo: CallsRepository,
    private readonly agent: AgentRuntime,
    private readonly tasks: TaskRepository,
    private readonly approvals: ApprovalsService,
    private readonly onboarding: OnboardingService,
    private readonly tenancy: TenancyService,
    private readonly threads: ConversationRepository,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly hub: RealtimeHub,
    private readonly ports: Ports,
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContext,
    private readonly tools: ToolCatalog,
    private readonly contributors: ContextContributors,
    private readonly notifier: MemberNotifier,
    private readonly voice: VoiceSettingsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    this.#registerDecisionTool();
    this.#registerCallOwnerTool();
    this.#registerEndCallTool();
    this.contributors.register(60, (task) => this.#callContext(task));
  }

  async onApplicationBootstrap(): Promise<void> {
    const queue = await this.ports.optional(QueuePort);
    await queue?.work<{ tenantId: string; callSessionId: string }>(RING_TIMEOUT_QUEUE, (job) =>
      this.tenant.run({ tenantId: job.data.tenantId, memberId: null }, () =>
        this.ringTimeout(job.data.callSessionId),
      ),
    );
  }

  find(id: string) {
    return this.repo.find(id);
  }

  findAnyTenant(id: string) {
    return this.repo.findAnyTenant(id);
  }

  /** The member calls Friday (flows.md §2). */
  async startInbound(memberId: string): Promise<CallJoinDto> {
    const onboardingState = await this.onboarding.start(memberId);
    const call = await this.prisma.transaction(async () => {
      const threadId = await this.threads.createThread(memberId, 'call', 'Call with Friday');
      const call = await this.repo.create({
        id: crypto.randomUUID(),
        memberId,
        threadId,
        direction: 'inbound',
        state: 'Connected',
        reason: null,
        approvalId: null,
      });
      await this.agent.startCall(
        memberId,
        threadId,
        call.id,
        `The person called Friday (onboarding: ${onboardingState}).`,
      );
      return call;
    });
    await this.audit.record('call.started', { callSessionId: call.id, direction: 'inbound' });
    this.#prepareGreeting(call.id, memberId, 'inbound');
    return this.#join(call);
  }

  /** Friday calls the member (flows.md §3). Returns the call id. */
  async ring(memberId: string, reason: string, approvalId: string | null): Promise<string> {
    const call = await this.prisma.transaction(async () => {
      const threadId = await this.threads.createThread(memberId, 'call', 'Friday called');
      const call = await this.repo.create({
        id: crypto.randomUUID(),
        memberId,
        threadId,
        direction: 'outbound',
        state: 'Ringing',
        reason,
        approvalId,
      });
      await this.agent.startCall(
        memberId,
        threadId,
        call.id,
        `Friday called the person: ${reason}`,
      );
      return call;
    });
    // Friday words its opening line while the phone rings, so it speaks as soon as they answer.
    this.#prepareGreeting(call.id, memberId, 'outbound');
    // Every open app or web client rings…
    this.hub.send(memberId, { type: 'call.incoming', callSessionId: call.id, reason, approvalId });
    // …and so does the Android phone, even when the app is closed.
    const ringPort = await this.ports.optional(RingPort, this.tenant.tenantId);
    if (ringPort) {
      const deviceTokens = await this.tenancy.deviceTokens(
        this.tenant.tenantId,
        memberId,
        'android',
      );
      const result = await ringPort
        .ring({
          tenantId: this.tenant.tenantId,
          memberId,
          callSessionId: call.id,
          reason,
          deviceTokens,
          ...(approvalId ? { approvalId } : {}),
        })
        .catch((e: unknown) => ({ status: 'unreachable' as const, reason: String(e) }));
      if (result.status === 'unreachable')
        this.#log.warn(`ring ${call.id} unreachable: ${result.reason}`);
    }
    const queue = await this.ports.get(QueuePort);
    await queue.send(
      RING_TIMEOUT_QUEUE,
      { tenantId: this.tenant.tenantId, callSessionId: call.id },
      { delaySeconds: this.config.RING_TIMEOUT_S },
    );
    await this.audit.record(
      'call.ringing',
      { callSessionId: call.id, memberId, approvalId },
      'friday',
    );
    return call.id;
  }

  async answer(callSessionId: string, memberId: string): Promise<CallJoinDto> {
    const call = await this.#own(callSessionId, memberId);
    if (!(await this.repo.transition(call.id, 'Connected'))) {
      throw new BadRequestException(`Call is ${(await this.repo.find(call.id))?.state}`);
    }
    const ringPort = await this.ports.optional(RingPort, call.tenantId);
    await ringPort?.cancel(call.id).catch(() => {});
    if (call.approvalId)
      await this.approvals.mark(call.approvalId, 'Ringing', 2).catch(() => false);
    this.hub.send(memberId, { type: 'call.updated', callSessionId: call.id, state: 'Connected' });
    return this.#join(call);
  }

  async decline(callSessionId: string, memberId: string): Promise<void> {
    const call = await this.#own(callSessionId, memberId);
    if (await this.repo.transition(call.id, 'Declined')) await this.#missed(call, 'Declined');
  }

  async ringTimeout(callSessionId: string): Promise<void> {
    const call = await this.repo.find(callSessionId);
    if (call && (await this.repo.transition(call.id, 'Missed'))) await this.#missed(call, 'Missed');
  }

  /** Member-initiated hang-up: checks that the call belongs to them. */
  async endForMember(callSessionId: string, memberId: string): Promise<void> {
    await this.#own(callSessionId, memberId);
    await this.end(callSessionId);
  }

  /** Hang-up from either side. A spoken "yes" left unconfirmed goes back to the ladder. */
  async end(callSessionId: string): Promise<void> {
    this.#cleanupCall(callSessionId);
    const call = await this.repo.find(callSessionId);
    if (!call || !(await this.repo.transition(call.id, 'Ended'))) return;
    this.hub.send(call.memberId, { type: 'call.updated', callSessionId: call.id, state: 'Ended' });
    const task = await this.tasks.findByCall(call.id);
    if (task)
      await this.tasks.save(task.taskId, {
        state: (await this.tasks.openApprovalsOf(task.taskId)) ? 'WaitingApproval' : 'Done',
      });
    if (call.approvalId) {
      const a = await this.approvals.find(call.approvalId);
      if (a && (a.state === 'Confirming' || a.state === 'Ringing'))
        await this.approvals.mark(call.approvalId, 'Notified', 3);
    }
    const media = await this.ports.optional(MediaPort, call.tenantId);
    await media?.endSession(call.room).catch(() => {});
    await this.audit.record('call.ended', { callSessionId: call.id });
  }

  async #missed(call: CallRecord, state: 'Missed' | 'Declined'): Promise<void> {
    this.#cleanupCall(call.id);
    this.hub.send(call.memberId, { type: 'call.updated', callSessionId: call.id, state });
    const ringPort = await this.ports.optional(RingPort, call.tenantId);
    await ringPort?.cancel(call.id).catch(() => {});
    await this.outbox.publish({
      type: 'CallMissed',
      tenantId: call.tenantId,
      callSessionId: call.id,
      approvalId: call.approvalId,
    });
    await this.audit.record(`call.${state.toLowerCase()}`, { callSessionId: call.id }, 'friday');
  }

  async #own(callSessionId: string, memberId: string): Promise<CallRecord> {
    const call = await this.repo.find(callSessionId);
    if (!call) throw new NotFoundException('No such call');
    if (call.memberId !== memberId) throw new ForbiddenException();
    return call;
  }

  /** LiveKit when a media adapter is bound; otherwise the browser does speech itself. */
  async #join(call: CallRecord): Promise<CallJoinDto> {
    const media = await this.ports.optional(MediaPort, call.tenantId);
    if (!media) return { callSessionId: call.id, mode: 'browser' };
    const member = await this.tenancy.member(call.tenantId, call.memberId);
    let session: Awaited<ReturnType<typeof media.createSession>>;
    try {
      session = await media.createSession({
        room: call.room,
        identity: `member-${member.id}`,
        name: member.displayName,
        metadata: {
          callSessionId: call.id,
          tenantId: call.tenantId,
          memberId: member.id,
          lang: member.locale,
        },
      });
    } catch (error) {
      this.#log.warn(`voice service unreachable for call ${call.id}: ${String(error)}`);
      await this.end(call.id).catch(() => {});
      throw new ServiceUnavailableException(
        "Couldn't reach the voice service. Try calling again in a moment.",
      );
    }
    return { callSessionId: call.id, mode: 'livekit', livekit: session };
  }

  // ── agent integration ────────────────────────────────────────────────────

  #registerDecisionTool(): void {
    this.tools.register(
      defineTool({
        id: 'approvals.decide',
        description:
          "Record the person's spoken decision on a pending approval during this call. Only use it after they clearly said yes or no to that specific action.",
        risk: 'T0_READ',
        latency: 'fast',
        input: z.object({ approvalId: z.string(), decision: z.enum(['approve', 'reject']) }),
        output: z.object({ state: z.string(), instruction: z.string() }),
        run: async ({ approvalId, decision }, ctx) => {
          if (!ctx.memberId) throw new Error('No member on this call');
          const task = await this.tasks.find(ctx.taskId);
          const state = await this.approvals.decideByVoice(
            approvalId,
            decision,
            ctx.memberId,
            task?.callSessionId ?? null,
          );
          const instruction =
            state === 'Confirming'
              ? 'Because this involves money or something that cannot be undone, ask them to tap Confirm on their screen. It shows the details and asks for their fingerprint or PIN. Wait for it.'
              : state === 'Approved'
                ? 'Approved. Tell them you are on it.'
                : 'Rejected. Tell them you will not do it.';
          return { state, instruction };
        },
      }),
      (task) => task.profile === 'voice' && task.callSessionId !== null,
    );
  }

  /** Per call: how its voice can be shaped (the TTS's markup guide, from the voice worker). */
  readonly #markup = new Map<string, string>();
  /** Each voice's markup guide from its last call, so an opening line can be worded early. */
  readonly #markupByVoice = new Map<string, string>();

  setMarkup(callSessionId: string, instructions: string | null, voiceId?: string): void {
    if (instructions) this.#markup.set(callSessionId, instructions);
    else this.#markup.delete(callSessionId);
    if (voiceId) {
      if (instructions) this.#markupByVoice.set(voiceId, instructions);
      else this.#markupByVoice.delete(voiceId);
    }
  }

  /** Opening lines being worded before the voice joins, by call. */
  readonly #greetings = new Map<string, PreparedGreeting>();

  #cleanupCall(callSessionId: string): void {
    this.#markup.delete(callSessionId);
    this.#hangups.delete(callSessionId);
    const greeting = this.#greetings.get(callSessionId);
    if (greeting) {
      greeting.controller.abort();
      this.#greetings.delete(callSessionId);
    }
  }

  /**
   * Starts wording Friday's opening line as soon as the call exists, instead of after the voice
   * joins: the model takes a few seconds, which was dead air after they picked up.
   */
  #prepareGreeting(callSessionId: string, memberId: string, direction: 'inbound' | 'outbound') {
    const controller = new AbortController();
    const greeting: PreparedGreeting = { parts: [], controller, done: false, wake: null };
    this.#greetings.set(callSessionId, greeting);
    const wake = () => {
      const w = greeting.wake;
      greeting.wake = null;
      w?.();
    };
    void (async () => {
      const [member, settings] = await Promise.all([
        this.tenancy.member(this.tenant.tenantId, memberId),
        this.voice.get(),
      ]);
      if (controller.signal.aborted) return;
      const guide = this.#markupByVoice.get(settings.voice);
      if (guide) this.setMarkup(callSessionId, guide);
      await this.agent.voiceTurn(
        callSessionId,
        { update: greetingNote(direction, member.displayName) },
        (text) => {
          greeting.parts.push(text);
          wake();
        },
        controller.signal,
        { markup: guide !== undefined },
      );
    })()
      .catch((e: unknown) => {
        if (!controller.signal.aborted)
          this.#log.warn(`greeting for ${callSessionId}: ${String(e)}`);
      })
      .finally(() => {
        greeting.done = true;
        wake();
        // Never answered: let it go.
        setTimeout(() => this.#greetings.delete(callSessionId), 10 * 60_000).unref();
      });
  }

  /** The opening line worded in advance, as it streams; null when there is none. */
  takeGreeting(callSessionId: string, signal?: AbortSignal): AsyncIterable<string> | null {
    const greeting = this.#greetings.get(callSessionId);
    if (!greeting) return null;
    this.#greetings.delete(callSessionId);
    const onAbort = () => {
      greeting.controller.abort();
      const w = greeting.wake;
      greeting.wake = null;
      w?.();
    };
    if (signal?.aborted) onAbort();
    else signal?.addEventListener('abort', onAbort, { once: true });
    return (async function* () {
      let i = 0;
      try {
        for (;;) {
          if (signal?.aborted) return;
          while (i < greeting.parts.length) {
            if (signal?.aborted) return;
            yield greeting.parts[i++] as string;
          }
          if (greeting.done) return;
          await new Promise<void>((resolve) => {
            greeting.wake = resolve;
          });
        }
      } finally {
        signal?.removeEventListener('abort', onAbort);
      }
    })();
  }

  markupFor(callSessionId: string): string | null {
    return this.#markup.get(callSessionId) ?? null;
  }

  /** Calls Friday has agreed to end: the line closes once its goodbye has been spoken. */
  readonly #hangups = new Set<string>();

  /** True once per call after Friday chose to end it; the brain handler then hangs up. */
  takeHangup(callSessionId: string): boolean {
    return this.#hangups.delete(callSessionId);
  }

  #registerEndCallTool(): void {
    this.tools.register(
      defineTool({
        id: 'call.end',
        description:
          'Hang up and end this phone call. Always call this tool right away when the person asks you to hang up, says goodbye / "talk later" / "see ya", or the conversation is clearly over. Do not speak before calling this tool — call it first, then say one brief warm goodbye like "Talk soon!" after it returns.',
        risk: 'T0_READ',
        latency: 'fast',
        input: z.object({}),
        output: z.object({ instruction: z.string() }),
        run: async (_input, ctx) => {
          const task = await this.tasks.find(ctx.taskId);
          if (!task?.callSessionId) throw new Error('Not on a call');
          this.#hangups.add(task.callSessionId);
          return {
            instruction:
              'The call ends after this reply. If you already said goodbye before calling this tool, reply with nothing; otherwise say one short goodbye sentence, nothing more.',
          };
        },
      }),
      (task) => task.profile === 'voice' && task.callSessionId !== null,
    );
  }

  /**
   * Friday decides when something is worth a call (not only approvals). It respects the
   * person's quiet hours and what they said to do about urgent things at night, unless they
   * asked to be called just now.
   */
  #registerCallOwnerTool(): void {
    this.tools.register(
      defineTool({
        id: 'owner.call',
        description:
          'Call the owner on their phone and talk it through, when something needs them soon: a decision that cannot wait, a problem, a time-sensitive opportunity. Not for routine updates (chat is enough for those). Set urgent only when waiting until morning would cost the business. Set requested when they just asked you to call them: then their quiet hours do not apply.',
        risk: 'T0_READ',
        latency: 'fast',
        input: z.object({
          reason: z.string().min(3).max(300).describe('What the call is about, in one sentence'),
          urgent: z.boolean().default(false),
          requested: z
            .boolean()
            .default(false)
            .describe('They asked you to call them now, in this conversation'),
        }),
        output: z.object({ outcome: z.enum(['ringing', 'pushed', 'not-now']), note: z.string() }),
        run: async ({ reason, urgent, requested }, ctx) => {
          const member = ctx.memberId ?? (await this.tenancy.owner(ctx.tenantId))?.id;
          if (!member) throw new Error('No one to call');
          const reach = await this.onboarding.reachability(member);
          // Only the person in this chat can ask for themselves; quiet hours guard everyone else.
          const asked = requested && ctx.memberId === member;
          if (reach.quiet && !asked && (!urgent || reach.urgent === 'wait')) {
            return {
              outcome: 'not-now',
              note: `It is their quiet time (${reach.quietHours ?? 'night'}), so no call. Put it in your report; they will see it when they are back.`,
            };
          }
          if (reach.quiet && !asked && reach.urgent === 'push') {
            await this.notifier.push(member, { title: 'Friday', body: reason });
            return {
              outcome: 'pushed',
              note: 'They prefer a notification at night, so one was sent.',
            };
          }
          await this.ring(member, reason, null);
          return {
            outcome: 'ringing',
            note: 'Their phone is ringing. If they answer, you continue on the call.',
          };
        },
      }),
      (task) => task.profile !== 'voice',
    );
  }

  async #callContext(task: TaskInfo) {
    if (task.profile !== 'voice' || !task.callSessionId) return null;
    const [call, open, voiceSettings] = await Promise.all([
      this.repo.find(task.callSessionId),
      this.approvals.list(true),
      this.voice.get(),
    ]);
    const lines: string[] = [];
    if (call?.direction === 'outbound' && call.reason)
      lines.push(`You called them. Reason: ${call.reason}`);
    if (call?.direction === 'inbound') lines.push('They called you.');
    if (voiceSettings.senseEmotion) {
      lines.push(
        'Mood sensing is enabled: you may occasionally see "[Caller\'s voice right now: ...]" as a subtle hint about their vocal tone (laughing/giggling, crying/sobbing). Treat it lightly and always trust their actual words first — laugh along when they laugh, soften gently if they are genuinely crying, and never interrogate them or say "I can hear it in your voice".',
      );
    }
    const markup = this.markupFor(task.callSessionId);
    if (markup)
      lines.push(
        'Your voice can be shaped with markers. They are performed, never read out, and never shown. TONE CONSISTENCY IS KEY: speak most sentences in your plain, steady, natural voice with NO prosody wrappers so your timbre stays consistent and never jumps around. Never stack multiple markers in one reply, never ping-pong between soft/loud/laugh-speak in the same turn, and NEVER nest one <expr> tag inside another. Use at most ONE brief sound (<expr type="sound" label="chuckle"/>, <expr type="sound" label="giggle"/>, or <expr type="sound" label="laugh"/>) only when something is genuinely funny or they ask you to laugh, and skip <expr type="break"/> in casual chat. Use only the marker types listed in the guide below. If they ask you to go faster or slower for something, change it with the markers only for that part, then return to your usual delivery; use voice.speed only when they want a lasting change.',
        markup,
      );
    for (const a of open.filter((x) => OPEN.includes(x.state))) {
      lines.push(`Pending approval ${a.id}: ${a.summary} (${a.state})`);
    }
    if (open.length) {
      lines.push(
        'If they decide on one of these, record it with approvals.decide using its id. If several are pending, make sure which one they mean.',
      );
    }
    return { title: 'This call', lines };
  }
}
