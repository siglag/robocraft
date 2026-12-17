import type { RiskTier } from '@friday/contracts';
import type { z } from 'zod';
import type { Logger } from './logger.js';
import type { PortToken } from './port.js';

export interface Money {
  readonly amount: number;
  /** ISO 4217, e.g. "JOD". */
  readonly currency: string;
}

export interface ToolContext {
  readonly tenantId: string;
  /** The member the task acts for, if any (scheduled tasks have none). */
  readonly memberId: string | null;
  readonly taskId: string;
  readonly logger: Logger;
  readonly signal: AbortSignal;
  /** Resolves a port for this tenant. */
  port<T extends object>(token: PortToken<T>): Promise<T>;
}

/** An action the agent can take. Every call passes the policy gate first (domain.md §3). */
export interface ToolDefinition<I = unknown, O = unknown> {
  readonly id: string;
  /** Shown to the LLM. Say what the tool does and when to use it. */
  readonly description: string;
  readonly risk: RiskTier;
  /**
   * "slow" tools never run inside a spoken turn: they become a background task
   * and Friday calls back with the result (domain.md §3, voice rule).
   */
  readonly latency: 'fast' | 'slow';
  /**
   * Ports the tool needs. The agent only offers the tool when all of them are bound for the
   * tenant, so a business without a browser or WhatsApp set up never sees those tools.
   */
  readonly requires?: readonly PortToken<object>[];
  /**
   * Offered only in tasks the owner started (chat, calls, their routines), never in tasks that
   * someone else's message started (inbox triggers). For tools that reach the whole computer, so
   * text in a stranger's email or WhatsApp can't make Friday run commands.
   */
  readonly ownerOnly?: boolean;
  readonly input: z.ZodType<I>;
  readonly output: z.ZodType<O>;
  run(input: I, ctx: ToolContext): Promise<O>;
  /**
   * How much this call would spend. Used by ASK_ABOVE_LIMIT rules.
   * A financial tool without it is always asked about, since the amount is unknown.
   */
  spend?(input: I, ctx: ToolContext): Promise<Money | null>;
  /** One plain sentence for approval screens and calls: "Order 20 boxes from Acme Supplies for 640 JOD". */
  describe?(input: I, ctx: ToolContext): Promise<string>;
}

// biome-ignore lint/suspicious/noExplicitAny: registry stores tools of every input/output type
export type AnyToolDefinition = ToolDefinition<any, any>;

export function defineTool<I, O>(tool: ToolDefinition<I, O>): ToolDefinition<I, O> {
  if (!/^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)+$/.test(tool.id)) {
    throw new Error(`Tool id "${tool.id}" must look like "namespace.action"`);
  }
  return Object.freeze(tool);
}
