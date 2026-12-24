import {
  type AnyToolDefinition,
  type LlmToolCall,
  type Money,
  QueuePort,
  type ToolContext,
} from '@friday/adapter-kit';
import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { Ports } from '../../platform/adapters.js';
import { OwnAddresses, ToolEvents } from '../../platform/agent-extensions.js';
import { PrismaService } from '../../platform/prisma.service.js';
import { ApprovalsService } from '../approvals/approvals.service.js';
import { AuditService } from '../audit/audit.service.js';
import { ConversationService } from '../conversation/conversation.service.js';
import { PolicyService } from '../policy/policy.service.js';
import { type TaskRecord, TaskRepository, type ToolCallRecord } from './task.repository.js';

export type ToolOutcome =
  | { readonly kind: 'result'; readonly output: unknown }
  | { readonly kind: 'error'; readonly message: string }
  | { readonly kind: 'awaiting_approval'; readonly approvalId: string; readonly summary: string }
  | { readonly kind: 'deferred'; readonly taskId: string };

/** What the model sees as the tool's result. */
export function outcomeForModel(o: ToolOutcome): unknown {
  switch (o.kind) {
    case 'result':
      return o.output;
    case 'error':
      return { error: o.message };
    case 'awaiting_approval':
      return {
        status: 'awaiting_approval',
        summary: o.summary,
        note: 'The owner is being asked to approve this. Do not call this tool again for it.',
      };
    case 'deferred':
      return {
        status: 'running_in_background',
        note: 'This takes a while, so it runs in the background. Tell the person you are on it and will get back to them.',
      };
  }
}

export const AGENT_TASK_QUEUE = 'agent.task';
const MAX_TOOL_CALLS_PER_TASK = 25;

/**
 * Every tool call passes this chain (domain.md §3): validate → voice latency rule → budget →
 * policy gate → audit → run. The gate is the only way into a tool.
 */
@Injectable()
export class ToolPipeline {
  readonly #log = new Logger('ToolPipeline');
  readonly #calls = new Map<string, number>();

  constructor(
    private readonly tasks: TaskRepository,
    private readonly policy: PolicyService,
    private readonly approvals: ApprovalsService,
    private readonly audit: AuditService,
    private readonly conversation: ConversationService,
    private readonly prisma: PrismaService,
    private readonly ports: Ports,
    private readonly own: OwnAddresses,
    private readonly events: ToolEvents,
  ) {}

  /** Drops per-task rate-limit counter once a task finishes. */
  clearTask(taskId: string): void {
    this.#calls.delete(taskId);
  }

  /** A message to the owner's own WhatsApp, email or Discord is a note to them, not one in their name. */
  async #tier(task: TaskRecord, tool: AnyToolDefinition, input: unknown) {
    if (tool.risk !== 'T1_MESSAGE') return tool.risk;
    const rec = input as { to?: unknown; cc?: unknown; bcc?: unknown } | null;
    const to = recipientsOf(rec?.to);
    if (to.length === 0) return tool.risk;
    const all = [...to, ...recipientsOf(rec?.cc), ...recipientsOf(rec?.bcc)];
    for (const addr of all) {
      const covered = await this.#safe(() => this.own.covers(task.tenantId, addr), false);
      if (!covered) return tool.risk;
    }
    return 'T1_REVERSIBLE' as const;
  }

  async execute(
    task: TaskRecord,
    call: LlmToolCall,
    tool: AnyToolDefinition | undefined,
    signal?: AbortSignal,
  ) {
    if (!tool)
      return {
        kind: 'error',
        message: `There is no tool called ${call.toolId}.`,
      } satisfies ToolOutcome;

    const parsed = tool.input.safeParse(call.input);
    if (!parsed.success) {
      return {
        kind: 'error',
        message: `Invalid input: ${z.prettifyError(parsed.error)}`,
      } satisfies ToolOutcome;
    }
    const input: unknown = parsed.data;

    if (task.profile === 'voice' && tool.latency === 'slow') return this.#defer(task, tool, input);

    const used = (this.#calls.get(task.taskId) ?? 0) + 1;
    this.#calls.set(task.taskId, used);
    if (used > MAX_TOOL_CALLS_PER_TASK) {
      return {
        kind: 'error',
        message: 'Too many actions in one task. Stop and report what you have.',
      } satisfies ToolOutcome;
    }

    const ctx = this.context(task, signal);
    const spend = await this.#safe(() => tool.spend?.(input, ctx) ?? Promise.resolve(null), null);
    const summary = await this.#safe(
      () => tool.describe?.(input, ctx) ?? Promise.resolve(`${tool.id} ${JSON.stringify(input)}`),
      `${tool.id} ${JSON.stringify(input)}`,
    );
    const decision = await this.policy.decide(await this.#tier(task, tool, input), spend);

    if (decision.outcome === 'ask') {
      const approval = await this.prisma.transaction(async () => {
        const tc = await this.tasks.createToolCall({
          taskId: task.taskId,
          callId: call.callId,
          toolId: tool.id,
          riskTier: tool.risk,
          input,
          state: 'WaitingApproval',
        });
        await this.audit.record(
          'tool.suspended',
          { toolId: tool.id, summary, reason: decision.reason },
          'friday',
        );
        return this.approvals.request({
          toolCallId: tc.id,
          taskId: task.taskId,
          riskTier: tool.risk,
          summary,
          amount: spend?.amount ?? null,
          currency: spend?.currency ?? null,
        });
      });
      return { kind: 'awaiting_approval', approvalId: approval.id, summary } satisfies ToolOutcome;
    }

    const tc = await this.tasks.createToolCall({
      taskId: task.taskId,
      callId: call.callId,
      toolId: tool.id,
      riskTier: tool.risk,
      input,
      state: 'Running',
    });
    const outcome = await this.#run(tool, tc, input, ctx, decision.reason);
    if (
      decision.outcome === 'allow_notify' &&
      outcome.kind === 'result' &&
      task.memberId &&
      task.profile === 'background'
    ) {
      await this.conversation.post(task.memberId, 'notice', `Done: ${summary}`);
    }
    return outcome;
  }

  /** Runs a tool call that was approved, after the approval came back. */
  async runApproved(
    toolCall: ToolCallRecord,
    tool: AnyToolDefinition | undefined,
    task: TaskRecord,
  ): Promise<ToolOutcome> {
    if (!tool) {
      await this.tasks.finishToolCall(toolCall.id, 'Failed', null, 'tool no longer installed');
      return { kind: 'error', message: `The tool ${toolCall.toolId} is no longer available.` };
    }
    return this.#run(tool, toolCall, toolCall.input, this.context(task), 'approved by the owner');
  }

  context(task: TaskRecord, signal?: AbortSignal): ToolContext {
    const tenantId = task.tenantId;
    return {
      tenantId,
      memberId: task.memberId,
      taskId: task.taskId,
      signal: signal ?? new AbortController().signal,
      logger: {
        debug: (m) => this.#log.debug(m),
        info: (m) => this.#log.log(m),
        warn: (m) => this.#log.warn(m),
        error: (m) => this.#log.error(m),
      },
      port: (token) => this.ports.get(token, tenantId),
    };
  }

  async #run(
    tool: AnyToolDefinition,
    tc: ToolCallRecord,
    input: unknown,
    ctx: ToolContext,
    reason: string,
  ): Promise<ToolOutcome> {
    await this.audit.record(
      'tool.run',
      { toolId: tool.id, toolCallId: tc.id, input, reason },
      'friday',
    );
    try {
      const raw = await tool.run(input, ctx);
      const checked = tool.output.safeParse(raw);
      const output = checked.success ? checked.data : raw;
      if (!checked.success)
        this.#log.warn(`${tool.id} returned output that doesn't match its schema`);
      await this.tasks.finishToolCall(tc.id, 'Succeeded', output);
      await this.audit.record('tool.succeeded', { toolId: tool.id, toolCallId: tc.id }, 'friday');
      const summary = await this.#safe(
        () => tool.describe?.(input, ctx) ?? Promise.resolve(tool.id),
        tool.id,
      );
      await this.events.done({
        tenantId: ctx.tenantId,
        memberId: ctx.memberId,
        toolId: tool.id,
        risk: tool.risk,
        input,
        output,
        summary,
      });
      return { kind: 'result', output };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await this.tasks.finishToolCall(tc.id, 'Failed', null, message);
      await this.audit.record(
        'tool.failed',
        { toolId: tool.id, toolCallId: tc.id, error: message },
        'friday',
      );
      if (ctx.signal.aborted) throw error;
      return { kind: 'error', message };
    }
  }

  /** Voice rule: a spoken turn never waits on a slow tool (domain.md §3). */
  async #defer(task: TaskRecord, tool: AnyToolDefinition, input: unknown): Promise<ToolOutcome> {
    const background = await this.tasks.create({
      memberId: task.memberId,
      threadId: null,
      origin: 'deferred',
      profile: 'background',
      goal: `During a call, the person asked for something that takes a while. Use the ${tool.id} tool with this input: ${JSON.stringify(input)}. Then report the result to them in a short message.`,
    });
    const queue = await this.ports.get(QueuePort);
    await queue.send(AGENT_TASK_QUEUE, { tenantId: task.tenantId, taskId: background.taskId });
    return { kind: 'deferred', taskId: background.taskId };
  }

  async #safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      this.#log.warn(`tool helper failed: ${String(error)}`);
      return fallback;
    }
  }
}

export type { Money };

function recipientsOf(value: unknown): string[] {
  if (typeof value === 'string')
    return value
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean);
  if (Array.isArray(value))
    return value.flatMap((v) => (typeof v === 'string' ? recipientsOf(v) : []));
  return [];
}
