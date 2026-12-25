import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { createInterface, type Interface } from 'node:readline';
import {
  AdapterError,
  type LlmMessage,
  type LlmToolSpec,
  promptWithSystem,
  toPrompt,
} from '@friday/adapter-kit';

/**
 * Keeps Antigravity CLI (`agy --input-format stream-json --output-format stream-json`) processes
 * warm across turns.
 *
 * Cold-spawning `agy` pays ~1.8–2.0s of `init` overhead and loses prompt caching on every turn.
 * Two mechanisms eliminate both costs:
 * 1. Pre-warmed standby process: spawned ahead of time so `init` finishes while nobody is waiting.
 * 2. Persistent conversation reuse: when the next step extends the previous conversation with the
 *    same args, tools, and stable system prompt, only the new delta messages are written to stdin
 *    on the already-open process — keeping both the live process and `cache_read_tokens` warm.
 */

export interface SpawnedProcess {
  readonly stdin: {
    write(chunk: string): boolean;
    end(): void;
    on(event: 'error', cb: () => void): unknown;
  };
  readonly stdout: NodeJS.ReadableStream;
  readonly stderr: NodeJS.ReadableStream;
  readonly exitCode: number | null;
  readonly killed: boolean;
  kill(signal?: NodeJS.Signals): boolean;
  on(event: 'error', cb: (err: Error) => void): unknown;
  on(event: 'close', cb: (code: number | null) => void): unknown;
}

export type ProcessSpawner = (
  command: string,
  args: readonly string[],
  cwd: string,
) => Promise<SpawnedProcess> | SpawnedProcess;

export const defaultSpawner: ProcessSpawner = async (command, args, cwd) => {
  await mkdir(cwd, { recursive: true }).catch(() => {});
  return spawn(command, args, {
    cwd,
    env: process.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  }) as ChildProcessWithoutNullStreams;
};

/**
 * Strips the volatile per-minute clock line (`- Current time: ...`) from the system prompt so a
 * minute tick mid-call doesn't invalidate a warm conversation and its cached prompt prefix.
 */
export function stableSystem(system: string): string {
  return system.replace(/^- Current time:.*$/m, '- Current time: <tick>');
}

/** Extracts the `Current time:` value when present, so a persistent session can note time changes. */
function currentTimeLine(system: string): string | null {
  const m = /^- Current time:\s*(.+)$/m.exec(system);
  return m?.[1]?.trim() ?? null;
}

export function contextFingerprint(system: string, tools: readonly LlmToolSpec[]): string {
  return JSON.stringify([stableSystem(system), tools]);
}

function messagesEqual(a: readonly LlmMessage[], b: readonly LlmMessage[]): boolean {
  if (a.length !== b.length) return false;
  return JSON.stringify(a) === JSON.stringify(b);
}

export interface PoolOptions {
  readonly command: string;
  readonly cwd: string;
  readonly idleTtlMs: number;
  readonly maxTurnsPerProcess?: number;
  readonly maxIdleSessions?: number;
  readonly spawner?: ProcessSpawner;
  readonly notFoundHint?: string;
}

interface SessionState {
  contextKey: string;
  lastTime: string | null;
  /** The exact `request.messages` sent up through the last completed turn. */
  lastMessages: readonly LlmMessage[];
  turns: number;
}

/** One long-lived `agy --input-format stream-json --output-format stream-json` child process. */
class WarmSession {
  readonly #argsKey: string;
  readonly #idleTtlMs: number;
  readonly #notFoundHint: string;
  readonly #ready: Promise<SpawnedProcess>;
  #child: SpawnedProcess | null = null;
  #rl: Interface | null = null;
  #iter: AsyncIterator<string> | null = null;
  #stderr = '';
  #exitPromise: Promise<number | null> | null = null;
  #spawnError: Error | null = null;
  #dead = false;
  #busy = false;
  #idleTimer: ReturnType<typeof setTimeout> | null = null;
  state: SessionState | null = null;

  constructor(
    argsKey: string,
    command: string,
    args: readonly string[],
    cwd: string,
    idleTtlMs: number,
    spawner: ProcessSpawner,
    notFoundHint: string,
  ) {
    this.#argsKey = argsKey;
    this.#idleTtlMs = idleTtlMs;
    this.#notFoundHint = notFoundHint;
    this.#ready = Promise.resolve(spawner(command, args, cwd))
      .then((child) => {
        if (this.#dead) {
          if (child.exitCode === null) child.kill('SIGTERM');
          throw new Error('session closed before spawn completed');
        }
        this.#child = child;
        child.stdin.on('error', () => {});
        child.stderr.on('data', (d: Buffer | string) => {
          this.#stderr = (this.#stderr + String(d)).slice(-2000);
        });
        this.#exitPromise = new Promise<number | null>((resolve) => {
          child.on('error', (err) => {
            this.#spawnError = err;
            this.#dead = true;
            resolve(null);
          });
          child.on('close', (code) => {
            this.#dead = true;
            resolve(code);
          });
        });
        this.#rl = createInterface({ input: child.stdout });
        this.#iter = this.#rl[Symbol.asyncIterator]();
        this.#armIdle();
        return child;
      })
      .catch((err) => {
        this.#spawnError = err instanceof Error ? err : new Error(String(err));
        this.#dead = true;
        throw this.#spawnError;
      });
    this.#ready.catch(() => {});
  }

  get argsKey(): string {
    return this.#argsKey;
  }

  get alive(): boolean {
    return !this.#dead && !this.#busy && (this.#child === null || this.#child.exitCode === null);
  }

  /** Streams one turn from stdin to the matching `result` envelope, keeping the child alive. */
  async *runTurn(stdinLine: string, signal: AbortSignal): AsyncIterable<string> {
    if (this.#dead || this.#busy) throw new Error('WarmSession is not available');
    this.#busy = true;
    this.#clearIdle();

    let child: SpawnedProcess;
    try {
      child = await this.#ready;
    } catch (err) {
      this.#busy = false;
      this.destroy();
      throw this.#mapError(err);
    }

    if (signal.aborted || this.#dead) {
      this.#busy = false;
      this.destroy();
      return;
    }

    const onAbort = () => this.destroy();
    signal.addEventListener('abort', onAbort, { once: true });

    let sawResult = false;
    let succeeded = false;
    try {
      child.stdin.write(stdinLine);
      const iter = this.#iter;
      if (!iter) throw new Error('Antigravity CLI stdout closed');

      while (true) {
        const next = await iter.next();
        if (next.done) break;
        const line = next.value;
        yield line;

        let parsed: { event?: string; result?: { status?: string } } | null = null;
        try {
          parsed = JSON.parse(line) as { event?: string; result?: { status?: string } };
        } catch {
          continue;
        }
        if (parsed.event === 'result') {
          sawResult = true;
          succeeded = !parsed.result?.status || parsed.result.status === 'SUCCESS';
          break;
        }
      }

      if (!sawResult && !signal.aborted) {
        const code = this.#exitPromise ? await this.#exitPromise : null;
        if (this.#spawnError) throw this.#mapError(this.#spawnError);
        throw new AdapterError(
          `Antigravity CLI exited with ${code ?? 'unknown'}: ${this.#stderr.trim().slice(-500)}`,
          { retryable: true },
        );
      }
    } catch (error) {
      this.destroy();
      if (this.#spawnError && !(error instanceof AdapterError))
        throw this.#mapError(this.#spawnError);
      throw error;
    } finally {
      signal.removeEventListener('abort', onAbort);
      this.#busy = false;
      if (!sawResult || !succeeded || signal.aborted || this.#dead) {
        this.destroy();
      } else {
        this.#armIdle();
      }
    }
  }

  destroy(): void {
    if (this.#dead && this.#child === null) return;
    this.#dead = true;
    this.#clearIdle();
    try {
      this.#rl?.close();
    } catch {}
    this.#rl = null;
    this.#iter = null;
    const child = this.#child;
    this.#child = null;
    if (child) {
      try {
        child.stdin.end();
      } catch {}
      try {
        (child.stdout as { destroy?: () => void }).destroy?.();
        (child.stderr as { destroy?: () => void }).destroy?.();
      } catch {}
      if (child.exitCode === null && !child.killed) {
        try {
          child.kill('SIGTERM');
        } catch {}
        const killer = setTimeout(() => {
          if (child.exitCode === null) {
            try {
              child.kill('SIGKILL');
            } catch {}
          }
        }, 300);
        killer.unref();
      }
    }
  }

  #armIdle(): void {
    this.#clearIdle();
    this.#idleTimer = setTimeout(() => this.destroy(), this.#idleTtlMs);
    this.#idleTimer.unref();
  }

  #clearIdle(): void {
    if (this.#idleTimer) {
      clearTimeout(this.#idleTimer);
      this.#idleTimer = null;
    }
  }

  #mapError(error: unknown): Error {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return new AdapterError(`Antigravity CLI not found. ${this.#notFoundHint}`, {
        retryable: false,
        cause: error,
      });
    }
    return error instanceof Error ? error : new Error(String(error));
  }
}

export interface TurnPlan {
  readonly session: WarmSession;
  readonly prompt: string;
  readonly reused: boolean;
}

/**
 * Manages a 1-slot pre-warmed standby process (per args key) and a small LRU of idle active
 * conversations so voice turns skip both `agy` startup (~1.8s) and cold prompt evaluation.
 */
export class AgyProcessPool {
  readonly #command: string;
  readonly #cwd: string;
  readonly #idleTtlMs: number;
  readonly #maxTurns: number;
  readonly #maxIdle: number;
  readonly #spawner: ProcessSpawner;
  readonly #notFoundHint: string;
  readonly #standby = new Map<string, WarmSession>();
  readonly #sessions: WarmSession[] = [];
  readonly #active = new Set<WarmSession>();
  readonly #onProcessExit = () => this.dispose();
  #disposed = false;

  constructor(opts: PoolOptions) {
    this.#command = opts.command;
    this.#cwd = opts.cwd;
    this.#idleTtlMs = opts.idleTtlMs;
    this.#maxTurns = opts.maxTurnsPerProcess ?? 24;
    this.#maxIdle = opts.maxIdleSessions ?? 2;
    this.#spawner = opts.spawner ?? defaultSpawner;
    this.#notFoundHint =
      opts.notFoundHint ??
      'Install Antigravity CLI and sign in with `agy login`, or set FRIDAY__LLM__COMMAND.';
    process.once('exit', this.#onProcessExit);
  }

  /** Spawns a standby process ahead of time if one isn't already warm for `args`. */
  prewarm(args: readonly string[]): void {
    if (this.#disposed) return;
    const key = JSON.stringify(args);
    const existing = this.#standby.get(key);
    if (existing?.alive) return;
    existing?.destroy();
    const fresh = new WarmSession(
      key,
      this.#command,
      args,
      this.#cwd,
      this.#idleTtlMs,
      this.#spawner,
      this.#notFoundHint,
    );
    this.#standby.set(key, fresh);
  }

  /**
   * Executes one model step, reusing a matching persistent conversation when possible, otherwise
   * promoting a pre-warmed standby process, otherwise spawning fresh.
   */
  run(
    args: readonly string[],
    system: string,
    tools: readonly LlmToolSpec[],
    messages: readonly LlmMessage[],
    formatMedia: (prompt: string, msgs: readonly LlmMessage[]) => string,
    encodeInput: (prompt: string) => string,
    signal: AbortSignal,
    keepStandby: boolean,
  ): AsyncIterable<string> {
    const argsKey = JSON.stringify(args);
    const ctxKey = contextFingerprint(system, tools);
    const time = currentTimeLine(system);

    const plan = this.#acquire(args, argsKey, ctxKey, time, system, tools, messages, formatMedia);
    this.#active.add(plan.session);
    if (keepStandby && !this.#disposed) this.prewarm(args);

    const self = this;
    return (async function* () {
      let ok = false;
      try {
        for await (const line of plan.session.runTurn(encodeInput(plan.prompt), signal)) {
          yield line;
        }
        ok = !signal.aborted && plan.session.alive;
      } finally {
        self.#active.delete(plan.session);
        if (ok && !self.#disposed) {
          const prevTurns = plan.session.state?.turns ?? 0;
          if (prevTurns + 1 >= self.#maxTurns) {
            plan.session.destroy();
          } else {
            plan.session.state = {
              contextKey: ctxKey,
              lastTime: time,
              lastMessages: messages.slice(),
              turns: prevTurns + 1,
            };
            self.#returnSession(plan.session);
          }
        } else {
          plan.session.destroy();
        }
        if (keepStandby && !self.#disposed) self.prewarm(args);
      }
    })();
  }

  dispose(): void {
    this.#disposed = true;
    process.off('exit', this.#onProcessExit);
    for (const s of this.#active) s.destroy();
    this.#active.clear();
    for (const s of this.#standby.values()) s.destroy();
    this.#standby.clear();
    for (const s of this.#sessions) s.destroy();
    this.#sessions.length = 0;
  }

  #acquire(
    args: readonly string[],
    argsKey: string,
    ctxKey: string,
    time: string | null,
    system: string,
    tools: readonly LlmToolSpec[],
    messages: readonly LlmMessage[],
    formatMedia: (prompt: string, msgs: readonly LlmMessage[]) => string,
  ): TurnPlan {
    // Prune dead idle sessions first.
    for (let i = this.#sessions.length - 1; i >= 0; i--) {
      if (!this.#sessions[i]?.alive) this.#sessions.splice(i, 1);
    }

    // 1. Try to continue an existing live conversation whose prefix matches.
    for (let i = this.#sessions.length - 1; i >= 0; i--) {
      const candidate = this.#sessions[i];
      const st = candidate?.state;
      if (!candidate || !st || candidate.argsKey !== argsKey || st.contextKey !== ctxKey) continue;
      const prevLen = st.lastMessages.length;
      // The previous turn sent `lastMessages` and produced one assistant reply at index `prevLen`.
      // Continuation must have at least one new user/tool message after that assistant reply.
      if (
        messages.length > prevLen + 1 &&
        messages[prevLen]?.role === 'assistant' &&
        messagesEqual(messages.slice(0, prevLen), st.lastMessages)
      ) {
        this.#sessions.splice(i, 1);
        const delta = messages.slice(prevLen + 1);
        const timeNote =
          time && st.lastTime && time !== st.lastTime ? `[Current time: ${time}]\n\n` : '';
        const prompt = formatMedia(`${timeNote}${toPrompt(delta)}`, delta);
        return { session: candidate, prompt, reused: true };
      }
    }

    // 2. Otherwise promote a pre-warmed standby process (init already done!).
    const standby = this.#standby.get(argsKey);
    let session: WarmSession;
    if (standby?.alive) {
      this.#standby.delete(argsKey);
      session = standby;
    } else {
      standby?.destroy();
      this.#standby.delete(argsKey);
      session = new WarmSession(
        argsKey,
        this.#command,
        args,
        this.#cwd,
        this.#idleTtlMs,
        this.#spawner,
        this.#notFoundHint,
      );
    }

    const prompt = formatMedia(promptWithSystem(system, tools, messages), messages);
    return { session, prompt, reused: false };
  }

  #returnSession(session: WarmSession): void {
    this.#sessions.push(session);
    while (this.#sessions.length > this.#maxIdle) {
      const evicted = this.#sessions.shift();
      evicted?.destroy();
    }
  }
}
