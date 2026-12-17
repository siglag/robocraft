import { definePort } from '../port.js';

export interface CommandResult {
  /** null when the command was stopped (timeout or abort). */
  readonly exitCode: number | null;
  /** Long output keeps its start and end, with the middle cut. */
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly durationMs: number;
}

export interface CommandOptions {
  /** One of `shells`; the first one when left out. */
  readonly shell?: string;
  /** Where the command runs; the shell's home folder when left out. */
  readonly cwd?: string;
  readonly timeoutMs: number;
  readonly signal: AbortSignal;
}

/** A terminal on the computer Friday runs on: run a shell command and read what it printed. */
export interface TerminalPort {
  /** The shells this computer offers, e.g. ["bash", "powershell"]. */
  readonly shells: readonly string[];
  run(command: string, options: CommandOptions): Promise<CommandResult>;
}
export const TerminalPort = definePort<TerminalPort>('terminal');

export interface SubagentResult {
  readonly ok: boolean;
  /** The helper's final report. */
  readonly result: string;
  /** Pass back to continue the same job with its memory of what it did. */
  readonly sessionId: string | null;
  readonly turns: number | null;
}

export interface SubagentOptions {
  readonly cwd?: string;
  /** Continue an earlier job instead of starting fresh. */
  readonly sessionId?: string;
  readonly timeoutMs: number;
  readonly signal: AbortSignal;
}

/**
 * A helper agent with its own tools (files, shell, web) that works through a job on its own and
 * reports back: for coding, research and multi-step computer work.
 */
export interface SubagentPort {
  run(task: string, options: SubagentOptions): Promise<SubagentResult>;
  /**
   * Answers a question from the web only: search and read pages, no files, no commands. Safe to
   * offer where a full helper isn't. Returns the answer with its sources.
   */
  research(question: string, options: Omit<SubagentOptions, 'cwd' | 'sessionId'>): Promise<string>;
}
export const SubagentPort = definePort<SubagentPort>('subagent');
