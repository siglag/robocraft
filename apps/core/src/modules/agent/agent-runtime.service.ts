import {
  type AnyToolDefinition,
  type LlmMedia,
  type LlmMessage,
  LlmPort,
  type LlmToolCall,
  type LlmToolSpec,
  llmAbortError,
  QueuePort,
  VoiceLlmPort,
} from '@friday/adapter-kit';
import type { ActivityItem, Attachment, MessageDto } from '@friday/contracts';
import { Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import { z } from 'zod';
import { Ports } from '../../platform/adapters.js';
import { type TaskInfo, ToolCatalog } from '../../platform/agent-extensions.js';
import { OutboxService } from '../../platform/outbox.service.js';
import { RealtimeHub } from '../../platform/realtime-hub.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { ApprovalsService } from '../approvals/approvals.service.js';
import { ConversationService } from '../conversation/conversation.service.js';
import { FilesService } from '../files/files.service.js';
import { MemberNotifier } from '../notifications/member-notifier.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { ContextBuilder } from './context-builder.js';
import { MarkupFilter, SPEECH_TAGS, stripSpeechMarkup } from './markup-filter.js';
import { type TaskRecord, TaskRepository } from './task.repository.js';
import { AGENT_TASK_QUEUE, outcomeForModel, ToolPipeline } from './tool-pipeline.js';

const MAX_STEPS = 8;
const HISTORY = 30;
const FALLBACK = "Sorry, I couldn't finish that. Please try again in a moment.";

export interface RunResult {
  readonly text: string;
  readonly waitingApproval: boolean;
}

/** What a chat turn reports while it runs, and how the owner steers or stops it. */
export interface TurnHooks {
  onDelta(text: string): void;
  /** A step started or changed. */
  onActivity?(item: ActivityItem): void;
  /** Messages the owner sent while Friday works; each call takes them (and they're gone). */
  steer?(): readonly MessageDto[];
  signal?: AbortSignal;
}

interface RunHooks {
  onActivity?(item: ActivityItem): void;
  steer?(): readonly MessageDto[];
  /** A tool handed back files to show in chat. */
  onAttach?(files: readonly Attachment[]): void;
}

/** The pictures and PDFs on messages, as files the model can look at. */
function mediaOf(messages: readonly MessageDto[], pathOf: (id: string) => string): LlmMedia[] {
  return messages.flatMap((m) =>
    (m.attachments ?? [])
      .filter((a) => /^image\/(png|jpeg|gif|webp)$|^application\/pdf$/.test(a.mime))
      .map((a) => ({ name: a.name, mime: a.mime, path: pathOf(a.id) })),
  );
}

/** A message's text, with the files it carried named (the model sees the pictures themselves). */
export function withFileNames(m: MessageDto): string {
  const files = (m.attachments ?? []).map((a) => `[attached: ${a.name} (${a.mime})]`);
  return [m.text, ...files].filter((s) => s.trim()).join('\n');
}

/** "web.research" → "Web research". */
export function humanize(toolId: string): string {
  const words = toolId.replace(/[._-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const DETAIL_KEYS = [
  'command',
  'query',
  'question',
  'task',
  'url',
  'to',
  'subject',
  'name',
  'q',
  'text',
  'goal',
  'brief',
];

/** The input worth showing next to a step: the command, query, address… */
export function detailOf(input: unknown): string | null {
  if (!input || typeof input !== 'object') return null;
  const rec = input as Record<string, unknown>;
  for (const k of DETAIL_KEYS) {
    const v = rec[k];
    if (typeof v === 'string' && v.trim()) {
      const one = v.trim().replace(/\s+/g, ' ');
      return one.length > 140 ? `${one.slice(0, 139)}…` : one;
    }
  }
  return null;
}

/** Messages sent mid-turn, as the model sees them. */
export function steerNote(messages: readonly MessageDto[]): string {
  const body = messages.map(withFileNames).join('\n\n');
  return `[The owner sent this while you were working. Take it into account and carry on.]\n${body}`;
}

/**
 * The agent loop (domain.md §3): context → model → tool middleware → model … until it answers.
 * One task per chat message, per call, per scheduled run. Tasks waiting for an approval resume
 * when the ApprovalDecided event arrives.
 */
@Injectable()
export class AgentRuntime implements OnApplicationBootstrap {
  readonly #log = new Logger('AgentRuntime');
  readonly #specs = new WeakMap<AnyToolDefinition, LlmToolSpec>();
  readonly #locks = new Map<string, Promise<unknown>>();

  constructor(
    private readonly ports: Ports,
    private readonly tasks: TaskRepository,
    private readonly pipeline: ToolPipeline,
    private readonly context: ContextBuilder,
    private readonly catalog: ToolCatalog,
    private readonly conversation: ConversationService,
    private readonly approvals: ApprovalsService,
    private readonly notifier: MemberNotifier,
    private readonly tenancy: TenancyService,
    private readonly hub: RealtimeHub,
    private readonly tenant: TenantContext,
    private readonly outbox: OutboxService,
    private readonly files: FilesService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    this.outbox.subscribe('ApprovalDecided', (e) =>
      this.tenant.run({ tenantId: e.tenantId, memberId: null }, () => this.resume(e.approvalId)),
    );
    const queue = await this.ports.optional(QueuePort);
    await queue?.work<{ tenantId: string; taskId: string }>(AGENT_TASK_QUEUE, (job) =>
      this.tenant.run({ tenantId: job.data.tenantId, memberId: null }, () =>
        this.runQueued(job.data.taskId),
      ),
    );
  }

  // ── entry points ─────────────────────────────────────────────────────────

  /** A chat message from a member. Streams deltas, stores both messages, returns Friday's reply. */
  async chat(
    memberId: string,
    threadId: string,
    text: string,
    onDelta: (messageId: string, text: string) => void,
    signal?: AbortSignal,
    onAccepted?: (user: MessageDto) => void,
  ): Promise<{ user: MessageDto; reply: MessageDto }> {
    const user = await this.conversation.repo.add(threadId, 'user', text);
    onAccepted?.(user);
    const replyId = crypto.randomUUID();
    const reply = await this.chatTurn(memberId, threadId, [user], replyId, {
      onDelta: (d) => onDelta(replyId, d),
      ...(signal ? { signal } : {}),
    });
    return { user, reply };
  }

  /**
   * One chat turn over messages already stored: runs until Friday answers, reporting each step,
   * taking in messages sent meanwhile, and keeping what it had if the owner stops it. The reply
   * is stored with id `replyId` and the steps it took.
   */
  async chatTurn(
    memberId: string,
    threadId: string,
    users: readonly MessageDto[],
    replyId: string,
    hooks: TurnHooks,
  ): Promise<MessageDto> {
    const ids = new Set(users.map((u) => u.id));
    const history = (await this.conversation.repo.recent(threadId, HISTORY + users.length)).filter(
      (m) => !ids.has(m.id),
    );
    const goal = users.map(withFileNames).join('\n\n');
    const task = await this.tasks.create({
      memberId,
      threadId,
      origin: 'chat',
      profile: 'chat',
      goal,
    });
    const media = mediaOf(users, (id) => this.files.pathOf(id));
    const transcript: LlmMessage[] = [
      ...toLlmHistory(history),
      { role: 'user', text: goal, ...(media.length ? { media } : {}) },
    ];
    const shown: Attachment[] = [];
    const started = Date.now();
    const activity = new Map<string, ActivityItem>();
    let streamed = '';
    const run: RunHooks = {
      onActivity: (item) => {
        activity.set(item.id, item);
        hooks.onActivity?.(item);
      },
      ...(hooks.steer ? { steer: hooks.steer } : {}),
      onAttach: (files) => {
        shown.push(...files);
      },
    };
    let text: string;
    let stopped = false;
    try {
      const result = await this.#locked(task.taskId, () =>
        this.#run(
          task,
          transcript,
          (d) => {
            streamed += d;
            hooks.onDelta(d);
          },
          hooks.signal,
          undefined,
          run,
        ),
      );
      if (!result.text.trim()) {
        this.#log.warn(
          `task ${task.taskId} finished with empty reply (goal=${JSON.stringify(goal.slice(0, 120))})`,
        );
      }
      text = result.text.trim() ? result.text : FALLBACK;
    } catch (error) {
      if (!hooks.signal?.aborted) throw error;
      stopped = true;
      text = streamed.trim();
      const now = new Date().toISOString();
      for (const item of activity.values())
        if (item.status === 'running') {
          const done = { ...item, status: 'cancelled' as const, endedAt: now };
          activity.set(item.id, done);
          hooks.onActivity?.(done);
        }
    }
    return this.conversation.repo.add(threadId, 'assistant', text, replyId, {
      activity: [...activity.values()],
      durationMs: Date.now() - started,
      ...(stopped ? { stopped: true } : {}),
      ...(shown.length ? { attachments: shown } : {}),
    });
  }

  /** Starts the task that carries a call's conversation. */
  startCall(
    memberId: string,
    threadId: string,
    callSessionId: string,
    goal: string,
  ): Promise<TaskRecord> {
    return this.tasks.create({
      memberId,
      threadId,
      callSessionId,
      origin: 'voice',
      profile: 'voice',
      goal,
    });
  }

  /**
   * One spoken turn. `speech` is what the person said; `update` is a system note instead,
   * used for Friday's opening line ("the person just answered your call").
   */
  async voiceTurn(
    callSessionId: string,
    input: { speech: string; cues?: string } | { update: string },
    onDelta: (text: string) => void,
    signal?: AbortSignal,
    voice: { markup: boolean } = { markup: false },
  ): Promise<string> {
    const text = 'speech' in input ? input.speech : null;
    const cues = 'speech' in input ? input.cues : undefined;
    const task = await this.tasks.findByCall(callSessionId);
    if (!task) throw new Error(`No task for call ${callSessionId}`);
    return this.#locked(task.taskId, async () => {
      const fresh = (await this.tasks.find(task.taskId)) ?? task;
      // A long sentence can arrive in pieces, each a turn that the next one cancels before any
      // reply: the newer piece repeats the older and goes on, so it replaces it.
      const history = text ? supersede(fresh.transcript, text) : fresh.transcript;
      const llmText =
        'speech' in input
          ? cues
            ? `${input.speech}\n[Caller's voice right now: ${cues}]`
            : input.speech
          : `[Update] ${input.update}`;
      const transcript: LlmMessage[] = [...history, { role: 'user', text: llmText }];
      if (text && fresh.threadId) {
        const [last] = await this.conversation.repo.recent(fresh.threadId, 1);
        if (last?.role === 'user' && continues(last.text, text))
          await this.conversation.repo.setText(last.id, text);
        else await this.conversation.repo.add(fresh.threadId, 'user', text);
      }
      // Voice markers reach the voice; the saved conversation gets the words only.
      const result = await this.#run(
        fresh,
        transcript,
        onDelta,
        signal,
        voice.markup ? SPEECH_TAGS : undefined,
      );
      const spoken = stripSpeechMarkup(result.text);
      if (fresh.threadId && spoken)
        await this.conversation.repo.add(fresh.threadId, 'assistant', spoken);
      return spoken;
    });
  }

  /** A task with no one to talk to: a schedule, a trigger, or work deferred from a call. */
  async runBackground(
    origin: 'schedule' | 'trigger',
    memberId: string | null,
    goal: string,
  ): Promise<RunResult> {
    const task = await this.tasks.create({
      memberId,
      threadId: null,
      origin,
      profile: 'background',
      goal,
    });
    return this.#locked(task.taskId, () => this.#background(task));
  }

  async runQueued(taskId: string): Promise<void> {
    const task = await this.tasks.find(taskId);
    if (task?.state !== 'Running' || task.transcript.length > 0) return; // already ran
    await this.#locked(taskId, () => this.#background(task));
  }

  /** Continues a task after its approval was decided. Idempotent: the outbox may deliver twice. */
  async resume(approvalId: string): Promise<void> {
    const approval = await this.approvals.find(approvalId);
    if (!approval || !['Approved', 'Rejected', 'Expired'].includes(approval.state)) return;

    await this.#locked(approval.taskId, async () => {
      const task = await this.tasks.find(approval.taskId);
      if (!task) return;
      const memberId = task.memberId ?? (await this.tenancy.owner(task.tenantId))?.id ?? null;
      return this.tenant.run({ tenantId: task.tenantId, memberId }, async () => {
        const toolCall = await this.tasks.findToolCall(approval.toolCallId);
        if (toolCall?.state !== 'WaitingApproval') return;
        // Atomically claim the tool call before running it so a slow run + outbox lease retry
        // can never execute an approved payment or message a second time.
        if (!(await this.tasks.claimToolCall(toolCall.id))) return;
        let note: string;
        if (approval.state === 'Approved') {
          const outcome = await this.pipeline.runApproved(
            toolCall,
            this.#tool(task, toolCall.toolId),
            task,
          );
          note =
            outcome.kind === 'result'
              ? `[Update] The owner approved "${approval.summary}" and it is done. Result: ${JSON.stringify(outcome.output)}`
              : `[Update] The owner approved "${approval.summary}", but it failed: ${outcome.kind === 'error' ? outcome.message : 'unknown error'}`;
        } else {
          await this.tasks.finishToolCall(toolCall.id, 'Rejected', null, approval.state);
          note =
            approval.state === 'Rejected'
              ? `[Update] The owner said no to "${approval.summary}". Nothing was done.`
              : `[Update] Nobody answered in time about "${approval.summary}", so nothing was done.`;
        }
        // The call may be over; the follow-up goes to the chat.
        const followUp: TaskRecord = {
          ...task,
          profile: task.profile === 'voice' ? 'chat' : task.profile,
        };
        const result = await this.#run(
          followUp,
          [...task.transcript, { role: 'user', text: note }],
          () => {},
        );
        if (memberId && result.text)
          await this.#report(memberId, result.text, task.origin === 'chat' ? task.threadId : null);
      });
    });
  }

  // ── the loop ─────────────────────────────────────────────────────────────

  async #run(
    task: TaskRecord,
    transcript: LlmMessage[],
    onDelta: (text: string) => void,
    signal?: AbortSignal,
    keepTags?: ReadonlySet<string>,
    hooks: RunHooks = {},
  ): Promise<RunResult> {
    const [voiceLlm, primaryLlm, tools, system] = await Promise.all([
      task.profile === 'voice' ? this.ports.optional(VoiceLlmPort, task.tenantId) : null,
      this.ports.get(LlmPort, task.tenantId),
      this.#available(task),
      this.context.system(task),
    ]);
    let llm = voiceLlm ?? primaryLlm;
    const specs = tools.map((t) => this.#spec(t));
    let text = '';
    let waitingApproval = false;

    try {
      for (let step = 0; step < MAX_STEPS; step++) {
        let stepText = '';
        const filter = new MarkupFilter(keepTags);
        const calls: LlmToolCall[] = [];
        const streamStep = async (adapter: LlmPort) => {
          for await (const event of adapter.stream({
            profile: task.profile,
            system,
            messages: transcript,
            tools: specs,
            ...(signal ? { signal } : {}),
          })) {
            if (event.type === 'text-delta') {
              const clean = filter.push(event.text);
              if (!clean) continue;
              if (!stepText && text) onDelta(' ');
              stepText += clean;
              onDelta(clean);
            } else if (event.type === 'tool-call') {
              calls.push({ callId: event.callId, toolId: event.toolId, input: event.input });
            }
          }
        };
        try {
          await streamStep(llm);
        } catch (error) {
          // If the optional fast voice LLM fails before emitting anything (e.g. quota exhausted),
          // seamlessly fall back to the main LlmPort adapter for this and remaining steps.
          if (!signal?.aborted && llm !== primaryLlm && !stepText && calls.length === 0) {
            this.#log.warn(`voice-llm failed, falling back to primary llm: ${String(error)}`);
            llm = primaryLlm;
            await streamStep(llm);
          } else {
            throw error;
          }
        }
        const tail = filter.end();
        if (tail) {
          if (!stepText && text) onDelta(' ');
          stepText += tail;
          onDelta(tail);
        }
        const trimmedStep = stepText.trim();
        const isDuplicateStep = trimmedStep.length > 0 && trimmedStep === text.trim();
        if (stepText || calls.length > 0) {
          transcript.push({
            role: 'assistant',
            text: isDuplicateStep ? '' : stepText,
            ...(calls.length ? { toolCalls: calls } : {}),
          });
        }
        if (stepText && !isDuplicateStep) text = text ? `${text} ${stepText}` : stepText;
        for (const call of calls) {
          if (signal?.aborted) throw llmAbortError();
          const item: ActivityItem = {
            id: call.callId,
            toolId: call.toolId,
            title: humanize(call.toolId),
            detail: detailOf(call.input),
            status: 'running',
            note: null,
            startedAt: new Date().toISOString(),
            endedAt: null,
          };
          hooks.onActivity?.(item);
          const outcome = await this.pipeline.execute(
            task,
            call,
            tools.find((t) => t.id === call.toolId),
            signal,
          );
          if (signal?.aborted) throw llmAbortError();
          if (outcome.kind === 'awaiting_approval') waitingApproval = true;
          hooks.onActivity?.({
            ...item,
            endedAt: new Date().toISOString(),
            ...(outcome.kind === 'result'
              ? { status: 'done' }
              : outcome.kind === 'error'
                ? { status: 'error', note: outcome.message.slice(0, 300) }
                : outcome.kind === 'awaiting_approval'
                  ? { status: 'waiting', note: `Waiting for your OK: ${outcome.summary}` }
                  : { status: 'background', note: 'Carrying on in the background' }),
          });
          let output = outcomeForModel(outcome);
          if (outcome.kind === 'result') {
            const taken = await this.files.fromToolOutput(output);
            output = taken.output;
            if (taken.attachments.length) hooks.onAttach?.(taken.attachments);
          }
          transcript.push({ role: 'tool', callId: call.callId, toolId: call.toolId, output });
        }
        // Messages the owner sent meanwhile: read now, and keep going with them in mind.
        const steered = hooks.steer?.() ?? [];
        if (steered.length) {
          const media = mediaOf(steered, (id) => this.files.pathOf(id));
          transcript.push({
            role: 'user',
            text: steerNote(steered),
            ...(media.length ? { media } : {}),
          });
        } else if (calls.length === 0) break;
      }
    } catch (error) {
      if (signal?.aborted) {
        await this.tasks.save(task.taskId, {
          state: 'Cancelled',
          transcript: dropDanglingCalls(transcript),
        });
        throw error;
      }
      this.#log.error(
        `task ${task.taskId} failed: ${error instanceof Error ? error.stack : String(error)}`,
      );
      await this.tasks.save(task.taskId, {
        state: 'Failed',
        error: String(error),
        transcript: dropDanglingCalls(transcript),
      });
      return { text: text || FALLBACK, waitingApproval };
    } finally {
      this.pipeline.clearTask(task.taskId);
    }

    const open = waitingApproval || (await this.tasks.openApprovalsOf(task.taskId)) > 0;
    await this.tasks.save(task.taskId, {
      state:
        task.origin === 'voice' && task.profile === 'voice'
          ? 'Running'
          : open
            ? 'WaitingApproval'
            : 'Done',
      transcript,
    });
    return { text, waitingApproval: open };
  }

  async #background(task: TaskRecord): Promise<RunResult> {
    const memberId = task.memberId ?? (await this.tenancy.owner(task.tenantId))?.id ?? null;
    return this.tenant.run({ tenantId: task.tenantId, memberId }, async () => {
      const result = await this.#run(task, [{ role: 'user', text: task.goal }], () => {});
      if (memberId && result.text) await this.#report(memberId, result.text, null);
      return result;
    });
  }

  /** Posts Friday's message to the member's chat, and pushes it if they're not looking. */
  async #report(memberId: string, text: string, threadId: string | null): Promise<void> {
    await this.conversation.post(memberId, 'assistant', text, threadId ?? undefined);
    if (!this.hub.isOnline(memberId)) {
      await this.notifier.push(memberId, {
        title: 'Friday',
        body: text.length > 180 ? `${text.slice(0, 177)}…` : text,
      });
    }
  }

  #tools(task: TaskInfo): AnyToolDefinition[] {
    return [...this.ports.registry.tools(), ...this.catalog.for(task)].filter(
      (t) => !t.ownerOnly || ownerStarted(task.origin),
    );
  }

  /** The tools whose required ports are bound for this tenant. */
  async #available(task: TaskInfo): Promise<AnyToolDefinition[]> {
    const all = this.#tools(task);
    const ports = new Map<string, boolean>();
    for (const tool of all)
      for (const port of tool.requires ?? [])
        if (!ports.has(port.id))
          ports.set(
            port.id,
            (await this.ports.optional(port, task.tenantId).catch(() => null)) !== null,
          );
    return all.filter((t) => (t.requires ?? []).every((p) => ports.get(p.id)));
  }

  #tool(task: TaskInfo, id: string): AnyToolDefinition | undefined {
    return this.#tools(task).find((t) => t.id === id);
  }

  #spec(tool: AnyToolDefinition): LlmToolSpec {
    let spec = this.#specs.get(tool);
    if (!spec) {
      spec = {
        id: tool.id,
        description: tool.description,
        inputSchema: z.toJSONSchema(tool.input, { target: 'draft-07', io: 'input' }) as Record<
          string,
          unknown
        >,
      };
      this.#specs.set(tool, spec);
    }
    return spec;
  }

  /** One run per task at a time: a resume and a new turn on the same task must not interleave. */
  async #locked<T>(taskId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.#locks.get(taskId) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(fn);
    this.#locks.set(taskId, next);
    try {
      return await next;
    } finally {
      if (this.#locks.get(taskId) === next) this.#locks.delete(taskId);
    }
  }
}

/** Thread history as model messages: starts with the person, same-role messages merged. */
export function toLlmHistory(messages: readonly MessageDto[]): LlmMessage[] {
  const out: { role: 'user' | 'assistant'; text: string }[] = [];
  for (const m of messages) {
    const role = m.role === 'user' ? 'user' : 'assistant';
    const text = withFileNames(m);
    if (!text.trim()) continue; // a reply stopped before it said anything
    if (out.length === 0 && role === 'assistant') continue;
    const last = out.at(-1);
    if (last && last.role === role) last.text = `${last.text}\n\n${text}`;
    else out.push({ role, text });
  }
  return out;
}

/**
 * An aborted or failed step can leave tool calls without results, which the model API rejects
 * on the next request. Drops unanswered calls, keeping the assistant's text.
 */
/** True when `next` is `earlier` said again and continued (speech-to-text re-sends it whole). */
export function continues(earlier: string, next: string): boolean {
  const a = earlier.trim().toLowerCase();
  return a.length > 0 && next.trim().toLowerCase().startsWith(a);
}

/**
 * The transcript without a trailing, unanswered user turn that `next` continues: the person was
 * still talking, so only the whole sentence should count.
 */
export function supersede(transcript: readonly LlmMessage[], next: string): LlmMessage[] {
  const last = transcript.at(-1);
  return last?.role === 'user' && continues(last.text, next)
    ? transcript.slice(0, -1)
    : [...transcript];
}

export function dropDanglingCalls(transcript: readonly LlmMessage[]): LlmMessage[] {
  const answered = new Set(transcript.flatMap((m) => (m.role === 'tool' ? [m.callId] : [])));
  return transcript.map((m) => {
    if (m.role !== 'assistant' || !m.toolCalls?.length) return m;
    const kept = m.toolCalls.filter((c) => answered.has(c.callId));
    if (kept.length === m.toolCalls.length) return m;
    return kept.length ? { ...m, toolCalls: kept } : { role: 'assistant', text: m.text };
  });
}

/** Tasks the owner started themself; "trigger" tasks come from other people's messages. */
export function ownerStarted(origin: TaskInfo['origin']): boolean {
  return origin !== 'trigger';
}
