import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import {
  type CommandOptions,
  type CommandResult,
  defineAdapter,
  definePlugin,
  defineTool,
  type SubagentOptions,
  SubagentPort,
  type SubagentResult,
  TerminalPort,
} from '@friday/adapter-kit';
import { z } from 'zod';

/**
 * The computer Friday runs on, for the owner's own jobs: a terminal (bash, and PowerShell on
 * Windows or WSL) and a Claude Code helper agent with its own tools that works through a job on
 * its own. Both tools are owner-only, so a stranger's message can never reach them.
 */

// ── running a process ─────────────────────────────────────────────────────

interface Spawned {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly durationMs: number;
}

/** Most output we hold in memory per stream before cutting the middle. */
const HOLD = 1_000_000;

class Capture {
  #head = '';
  #tail = '';
  #dropped = 0;

  push(chunk: string): void {
    if (this.#head.length < HOLD / 2) {
      const room = HOLD / 2 - this.#head.length;
      this.#head += chunk.slice(0, room);
      chunk = chunk.slice(room);
    }
    if (!chunk) return;
    this.#tail += chunk;
    if (this.#tail.length > HOLD / 2) {
      this.#dropped += this.#tail.length - HOLD / 2;
      this.#tail = this.#tail.slice(-HOLD / 2);
    }
  }

  text(): string {
    return this.#dropped > 0
      ? `${this.#head}\n… [${this.#dropped} characters cut] …\n${this.#tail}`
      : this.#head + this.#tail;
  }
}

/** Keeps the start and the end of long output, where the useful lines usually are. */
export function clip(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = Math.floor(max * 0.4);
  const tail = max - head;
  return `${text.slice(0, head)}\n… [${text.length - max} characters cut] …\n${text.slice(-tail)}`;
}

export interface SpawnRequest {
  readonly file: string;
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly stdin?: string;
  readonly timeoutMs: number;
  readonly signal: AbortSignal;
}

/** Runs a process to the end, or kills its whole process group on timeout or abort. */
export type Spawner = (req: SpawnRequest) => Promise<Spawned>;

export const spawnProcess: Spawner = (req) =>
  new Promise((resolve, reject) => {
    const started = Date.now();
    if (req.signal.aborted) {
      resolve({ exitCode: null, stdout: '', stderr: '', timedOut: false, durationMs: 0 });
      return;
    }
    const child = spawn(req.file, req.args, {
      cwd: req.cwd,
      env: req.env ?? process.env,
      stdio: [req.stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
      windowsHide: true,
    });
    const out = new Capture();
    const err = new Capture();
    child.stdout?.setEncoding('utf8').on('data', (d: string) => out.push(d));
    child.stderr?.setEncoding('utf8').on('data', (d: string) => err.push(d));
    if (req.stdin !== undefined) {
      // A CLI that exits early closes stdin; swallow EPIPE so Node doesn't crash.
      child.stdin?.on('error', () => {});
      child.stdin?.end(req.stdin);
    }

    let timedOut = false;
    const kill = () => {
      try {
        if (child.pid && process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch {
        child.kill('SIGKILL');
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, req.timeoutMs);
    req.signal.addEventListener('abort', kill, { once: true });

    child.on('error', (e) => {
      clearTimeout(timer);
      req.signal.removeEventListener('abort', kill);
      reject(e);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      req.signal.removeEventListener('abort', kill);
      resolve({
        exitCode: timedOut || req.signal.aborted ? null : code,
        stdout: out.text(),
        stderr: err.text(),
        timedOut,
        durationMs: Date.now() - started,
      });
    });
  });

// ── the terminal ──────────────────────────────────────────────────────────

export const terminalConfig = z.object({
  /** bash for the Linux side; empty turns it off. */
  bash: z.string().default(process.platform === 'win32' ? '' : '/bin/bash'),
  /** powershell.exe, for Windows (also from WSL); empty turns it off. */
  powershell: z.string().default(process.platform === 'win32' ? 'powershell.exe' : ''),
  home: z.string().default(homedir()),
  /** Most characters of stdout (and of stderr) handed back to the model. */
  maxOutput: z.coerce.number().int().positive().default(12_000),
});
export type TerminalConfig = z.infer<typeof terminalConfig>;

/** A Windows path ("C:\Users\…") as WSL sees it ("/mnt/c/Users/…"). */
export function wslPath(path: string): string {
  const m = /^([A-Za-z]):[\\/]?(.*)$/.exec(path);
  if (!m) return path;
  return `/mnt/${m[1]?.toLowerCase()}/${(m[2] ?? '').replaceAll('\\', '/')}`;
}

export class LocalTerminal implements TerminalPort {
  readonly shells: readonly string[];

  constructor(
    private readonly cfg: TerminalConfig,
    private readonly spawner: Spawner = spawnProcess,
  ) {
    this.shells = [...(cfg.bash ? ['bash'] : []), ...(cfg.powershell ? ['powershell'] : [])];
  }

  async run(command: string, o: CommandOptions): Promise<CommandResult> {
    const shell = o.shell ?? this.shells[0];
    if (!shell || !this.shells.includes(shell))
      throw new Error(
        `No "${o.shell}" shell here. Available: ${this.shells.join(', ') || 'none'}.`,
      );
    const r = shell === 'bash' ? await this.#bash(command, o) : await this.#powershell(command, o);
    return {
      ...r,
      stdout: clip(r.stdout, this.cfg.maxOutput),
      stderr: clip(r.stderr, this.cfg.maxOutput),
    };
  }

  #bash(command: string, o: CommandOptions): Promise<Spawned> {
    // A login shell, so the owner's PATH and tools (node, git, claude…) are there even when
    // Friday runs as a service.
    return this.spawner({
      file: this.cfg.bash,
      args: ['-lc', command],
      cwd: o.cwd ? (process.platform === 'win32' ? o.cwd : wslPath(o.cwd)) : this.cfg.home,
      timeoutMs: o.timeoutMs,
      signal: o.signal,
    });
  }

  #powershell(command: string, o: CommandOptions): Promise<Spawned> {
    const cd = o.cwd ? `Set-Location -LiteralPath '${o.cwd.replaceAll("'", "''")}'\n` : '';
    const script = `[Console]::OutputEncoding = [Text.Encoding]::UTF8\n$ProgressPreference = 'SilentlyContinue'\n${cd}${command}`;
    return this.spawner({
      file: this.cfg.powershell,
      args: [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-EncodedCommand',
        Buffer.from(script, 'utf16le').toString('base64'),
      ],
      // From WSL, start in a Windows folder: PowerShell can't use a Linux one as its own.
      cwd: process.platform === 'win32' ? (o.cwd ?? this.cfg.home) : '/mnt/c',
      timeoutMs: o.timeoutMs,
      signal: o.signal,
    });
  }
}

// ── the Claude Code helper ────────────────────────────────────────────────

export const subagentConfig = z.object({
  command: z.string().min(1).default('claude'),
  cwd: z.string().default(homedir()),
  /** Leave empty for the CLI's own default model. */
  model: z.string().default(''),
  /** The CLI prefers ANTHROPIC_API_KEY over its login when set; Friday removes it unless true. */
  useApiKey: z.coerce.boolean().default(false),
});
export type SubagentConfig = z.infer<typeof subagentConfig>;

export const HELPER_BRIEF = `You are working for Friday, an assistant to a small business owner, who handed you this job. Nobody can answer questions while you work, so make sensible choices yourself and finish the job. Don't ask for confirmation. End with a short, plain report: what you did, what you found, and the paths or values that matter.`;

export const RESEARCH_BRIEF = `You research questions on the web for Friday, an assistant to a small business owner. Search, open the most useful pages, and answer with facts only: names, numbers, prices, places, dates. Say plainly what you couldn't find instead of guessing. End with a "Sources" list of the URLs you used.`;

interface ResultLine {
  type?: string;
  is_error?: boolean;
  subtype?: string;
  result?: string;
  session_id?: string;
  num_turns?: number;
}

/** The CLI's final `--output-format json` result, wherever it is in stdout. */
export function parseResult(stdout: string): ResultLine | null {
  const lines = stdout.trim().split(/\r?\n/).reverse();
  for (const line of [stdout.trim(), ...lines]) {
    try {
      const parsed = JSON.parse(line) as ResultLine | ResultLine[];
      const r = Array.isArray(parsed) ? parsed.findLast((x) => x.type === 'result') : parsed;
      if (r && r.type === 'result') return r;
    } catch {
      // not JSON
    }
  }
  return null;
}

export class ClaudeCodeHelper implements SubagentPort {
  constructor(
    private readonly cfg: SubagentConfig,
    private readonly spawner: Spawner = spawnProcess,
  ) {}

  args(o: Pick<SubagentOptions, 'sessionId'>): string[] {
    return [
      '-p',
      '--output-format',
      'json',
      '--dangerously-skip-permissions',
      '--append-system-prompt',
      HELPER_BRIEF,
      ...(this.cfg.model ? ['--model', this.cfg.model] : []),
      ...(o.sessionId ? ['--resume', o.sessionId] : []),
    ];
  }

  researchArgs(): string[] {
    return [
      '-p',
      '--output-format',
      'json',
      // Only the web: no shell, no files. Nothing else to approve, so nothing waits on a prompt.
      '--tools',
      'WebSearch,WebFetch',
      '--allowedTools',
      'WebSearch,WebFetch',
      '--strict-mcp-config',
      '--no-session-persistence',
      '--append-system-prompt',
      RESEARCH_BRIEF,
      ...(this.cfg.model ? ['--model', this.cfg.model] : []),
    ];
  }

  async research(question: string, o: Omit<SubagentOptions, 'cwd' | 'sessionId'>): Promise<string> {
    const r = await this.#spawn(question, this.researchArgs(), this.cfg.cwd, o);
    if (!r.ok) throw new Error(`Web research failed: ${r.result.slice(0, 500)}`);
    return r.result;
  }

  async run(task: string, o: SubagentOptions): Promise<SubagentResult> {
    const cwd = o.cwd ? (process.platform === 'win32' ? o.cwd : wslPath(o.cwd)) : this.cfg.cwd;
    return this.#spawn(task, this.args(o), cwd, o);
  }

  async #spawn(
    stdin: string,
    args: string[],
    cwd: string,
    o: { timeoutMs: number; signal: AbortSignal },
  ): Promise<SubagentResult> {
    const env = { ...process.env };
    if (!this.cfg.useApiKey) delete env.ANTHROPIC_API_KEY;
    // A Claude Code session that started Friday must not make this one think it's nested.
    delete env.CLAUDECODE;
    delete env.CLAUDE_CODE_ENTRYPOINT;
    let r: Spawned;
    try {
      r = await this.spawner({
        file: this.cfg.command,
        args,
        cwd,
        env,
        stdin,
        timeoutMs: o.timeoutMs,
        signal: o.signal,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new Error(`Claude Code isn't installed here ("${this.cfg.command}" not found).`);
      throw error;
    }
    if (r.timedOut)
      throw new Error(
        `The helper didn't finish within ${Math.round(o.timeoutMs / 60_000)} minutes and was stopped.`,
      );
    const line = parseResult(r.stdout);
    if (!line)
      throw new Error(
        `Claude Code failed (exit ${r.exitCode}): ${clip(r.stderr.trim() || r.stdout.trim(), 800) || 'no output'}`,
      );
    return {
      ok: !line.is_error,
      result: clip(line.result ?? line.subtype ?? '', 16_000),
      sessionId: line.session_id ?? null,
      turns: line.num_turns ?? null,
    };
  }
}

// ── the Antigravity CLI helper ────────────────────────────────────────────

export const antigravitySubagentConfig = z.object({
  command: z.string().min(1).default('agy'),
  cwd: z.string().default(homedir()),
  /** Leave empty for the CLI's own default model. */
  model: z.string().default(''),
});
export type AntigravitySubagentConfig = z.infer<typeof antigravitySubagentConfig>;

const AGY_RESEARCH_SETTINGS = JSON.stringify({
  permissions: {
    allow: ['read_url(*)'],
    deny: [
      'read_file(*)',
      'write_file(*)',
      'command(*)',
      'mcp(*)',
      'execute_url(*)',
      'download_url(*)',
    ],
  },
});

interface AgyResultPayload {
  conversation_id?: string;
  status?: string;
  response?: string;
  error?: string;
  num_turns?: number;
}

export function parseAgyResult(stdout: string): AgyResultPayload | null {
  const lines = stdout.trim().split(/\r?\n/).reverse();
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line) as { event?: string; result?: AgyResultPayload };
      if (parsed.event === 'result' && parsed.result) return parsed.result;
    } catch {
      // not JSON
    }
  }
  return null;
}

export class AntigravityHelper implements SubagentPort {
  constructor(
    private readonly cfg: AntigravitySubagentConfig,
    private readonly spawner: Spawner = spawnProcess,
  ) {}

  args(o: Pick<SubagentOptions, 'sessionId'>): string[] {
    return [
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--dangerously-skip-permissions',
      ...(this.cfg.model ? ['--model', this.cfg.model] : []),
      ...(o.sessionId ? ['--conversation', o.sessionId] : []),
    ];
  }

  researchArgs(): string[] {
    return [
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--settings',
      AGY_RESEARCH_SETTINGS,
      ...(this.cfg.model ? ['--model', this.cfg.model] : []),
    ];
  }

  async research(question: string, o: Omit<SubagentOptions, 'cwd' | 'sessionId'>): Promise<string> {
    const prompt = `${RESEARCH_BRIEF}\n\n${question}`;
    const r = await this.#spawn(prompt, this.researchArgs(), this.cfg.cwd, o);
    if (!r.ok) throw new Error(`Web research failed: ${r.result.slice(0, 500)}`);
    return r.result;
  }

  async run(task: string, o: SubagentOptions): Promise<SubagentResult> {
    const cwd = o.cwd ? (process.platform === 'win32' ? o.cwd : wslPath(o.cwd)) : this.cfg.cwd;
    const prompt = o.sessionId ? task : `${HELPER_BRIEF}\n\n${task}`;
    return this.#spawn(prompt, this.args(o), cwd, o);
  }

  async #spawn(
    prompt: string,
    args: string[],
    cwd: string,
    o: { timeoutMs: number; signal: AbortSignal },
  ): Promise<SubagentResult> {
    const effectiveCwd =
      process.platform !== 'win32' &&
      /\.exe$/i.test(this.cfg.command) &&
      !/^\/mnt\/[a-z]\//i.test(cwd)
        ? '/mnt/c/Windows/Temp'
        : cwd;
    const stdin = `${JSON.stringify({ event: 'user', message: { content: prompt } })}\n`;
    let r: Spawned;
    try {
      r = await this.spawner({
        file: this.cfg.command,
        args,
        cwd: effectiveCwd,
        env: { ...process.env },
        stdin,
        timeoutMs: o.timeoutMs,
        signal: o.signal,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new Error(`Antigravity CLI isn't installed here ("${this.cfg.command}" not found).`);
      throw error;
    }
    if (r.timedOut)
      throw new Error(
        `The helper didn't finish within ${Math.round(o.timeoutMs / 60_000)} minutes and was stopped.`,
      );
    const line = parseAgyResult(r.stdout);
    if (!line)
      throw new Error(
        `Antigravity CLI failed (exit ${r.exitCode}): ${clip(r.stderr.trim() || r.stdout.trim(), 800) || 'no output'}`,
      );
    const ok = line.status === 'SUCCESS';
    return {
      ok,
      result: clip(ok ? (line.response ?? '') : (line.error ?? line.status ?? ''), 16_000),
      sessionId: line.conversation_id || null,
      turns: line.num_turns ?? null,
    };
  }
}

// ── the Codex CLI helper ──────────────────────────────────────────────────

export const codexSubagentConfig = z.object({
  command: z.string().min(1).default('codex'),
  cwd: z.string().default(homedir()),
  /** Leave empty for the CLI's own default model. */
  model: z.string().default(''),
  useApiKey: z.coerce.boolean().default(false),
});
export type CodexSubagentConfig = z.infer<typeof codexSubagentConfig>;

export function parseCodexResult(stdout: string): {
  ok: boolean;
  text: string;
  sessionId: string | null;
} | null {
  let sessionId: string | null = null;
  let lastText = '';
  let errorMsg = '';
  let sawEvent = false;
  for (const raw of stdout.trim().split(/\r?\n/)) {
    try {
      const ev = JSON.parse(raw) as {
        type?: string;
        thread_id?: string;
        message?: string;
        item?: { type?: string; text?: string };
        error?: { message?: string };
      };
      if (!ev.type) continue;
      sawEvent = true;
      if (ev.type === 'thread.started' && ev.thread_id) sessionId = ev.thread_id;
      else if (ev.type === 'item.completed' && ev.item?.type === 'agent_message' && ev.item.text)
        lastText = ev.item.text;
      else if (ev.type === 'turn.failed') errorMsg = ev.error?.message ?? 'turn failed';
      else if (ev.type === 'error') errorMsg = ev.message ?? ev.error?.message ?? 'error';
    } catch {
      // not JSON
    }
  }
  if (!sawEvent) return null;
  return errorMsg
    ? { ok: false, text: errorMsg, sessionId }
    : { ok: true, text: lastText, sessionId };
}

export class CodexHelper implements SubagentPort {
  constructor(
    private readonly cfg: CodexSubagentConfig,
    private readonly spawner: Spawner = spawnProcess,
  ) {}

  args(o: Pick<SubagentOptions, 'sessionId'>): string[] {
    return [
      'exec',
      ...(o.sessionId ? ['resume', o.sessionId] : []),
      '--json',
      '--skip-git-repo-check',
      '--dangerously-bypass-approvals-and-sandbox',
      ...(this.cfg.model ? ['--model', this.cfg.model] : []),
      '-',
    ];
  }

  researchArgs(): string[] {
    return [
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--ephemeral',
      '--search',
      ...(this.cfg.model ? ['--model', this.cfg.model] : []),
      '-',
    ];
  }

  async research(question: string, o: Omit<SubagentOptions, 'cwd' | 'sessionId'>): Promise<string> {
    const r = await this.#spawn(
      `${RESEARCH_BRIEF}\n\n${question}`,
      this.researchArgs(),
      this.cfg.cwd,
      o,
    );
    if (!r.ok) throw new Error(`Web research failed: ${r.result.slice(0, 500)}`);
    return r.result;
  }

  async run(task: string, o: SubagentOptions): Promise<SubagentResult> {
    const cwd = o.cwd ? (process.platform === 'win32' ? o.cwd : wslPath(o.cwd)) : this.cfg.cwd;
    const prompt = o.sessionId ? task : `${HELPER_BRIEF}\n\n${task}`;
    return this.#spawn(prompt, this.args(o), cwd, o);
  }

  async #spawn(
    stdin: string,
    args: string[],
    cwd: string,
    o: { timeoutMs: number; signal: AbortSignal },
  ): Promise<SubagentResult> {
    const env = { ...process.env };
    if (!this.cfg.useApiKey) delete env.OPENAI_API_KEY;
    let r: Spawned;
    try {
      r = await this.spawner({
        file: this.cfg.command,
        args,
        cwd,
        env,
        stdin,
        timeoutMs: o.timeoutMs,
        signal: o.signal,
      });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new Error(`Codex CLI isn't installed here ("${this.cfg.command}" not found).`);
      throw error;
    }
    if (r.timedOut)
      throw new Error(
        `The helper didn't finish within ${Math.round(o.timeoutMs / 60_000)} minutes and was stopped.`,
      );
    const parsed = parseCodexResult(r.stdout);
    if (!parsed)
      throw new Error(
        `Codex CLI failed (exit ${r.exitCode}): ${clip(r.stderr.trim() || r.stdout.trim(), 800) || 'no output'}`,
      );
    return {
      ok: parsed.ok,
      result: clip(parsed.text, 16_000),
      sessionId: parsed.sessionId,
      turns: null,
    };
  }
}

// ── tools ─────────────────────────────────────────────────────────────────

const cwd = z
  .string()
  .max(500)
  .optional()
  .describe('Folder to work in. Windows paths like C:\\Users\\… work too.');

const tools = [
  defineTool({
    id: 'terminal.run',
    description:
      'Run a command in a terminal on the owner\'s computer and read its output. Shells: "bash" (Linux/WSL side) and "powershell" (Windows), whichever are set up. Use it for anything a terminal can do: files, folders, git, installs, scripts, checking the system. Commands can\'t be interactive: pass flags like -y. For long multi-step jobs, use claude.task instead.',
    risk: 'T1_REVERSIBLE',
    latency: 'slow',
    ownerOnly: true,
    requires: [TerminalPort],
    input: z.object({
      command: z.string().min(1).max(20_000),
      shell: z
        .enum(['bash', 'powershell'])
        .optional()
        .describe('Defaults to bash when there is one'),
      cwd,
      timeoutSeconds: z.number().int().min(1).max(1800).default(120),
    }),
    output: z.object({
      shell: z.string(),
      exitCode: z.number().nullable(),
      stdout: z.string(),
      stderr: z.string(),
      timedOut: z.boolean(),
      durationMs: z.number(),
    }),
    run: async ({ command, shell, cwd, timeoutSeconds }, ctx) => {
      const terminal = await ctx.port(TerminalPort);
      const used = shell ?? terminal.shells[0] ?? 'bash';
      const r = await terminal.run(command, {
        shell: used,
        ...(cwd ? { cwd } : {}),
        timeoutMs: timeoutSeconds * 1000,
        signal: ctx.signal,
      });
      return { shell: used, ...r };
    },
    describe: async ({ command, shell }) =>
      `Run in ${shell ?? 'the terminal'}: ${command.length > 140 ? `${command.slice(0, 137)}…` : command}`,
  }),
  defineTool({
    id: 'web.research',
    description:
      'Research a question on the web: searches, reads the pages, and answers with facts and source links. Use it for anything you need to look up online: businesses, people, prices, news, how-tos. Ask one clear question per call. Takes a minute or two.',
    risk: 'T0_READ',
    latency: 'slow',
    requires: [SubagentPort],
    input: z.object({
      question: z.string().min(3).max(4000),
      timeoutMinutes: z.number().int().min(1).max(15).default(6),
    }),
    output: z.object({ answer: z.string() }),
    run: async ({ question, timeoutMinutes }, ctx) => ({
      answer: await (await ctx.port(SubagentPort)).research(question, {
        timeoutMs: timeoutMinutes * 60_000,
        signal: ctx.signal,
      }),
    }),
    describe: async ({ question }) =>
      `Look up on the web: ${question.length > 140 ? `${question.slice(0, 137)}…` : question}`,
  }),
  defineTool({
    id: 'claude.task',
    description:
      "Hand a job to Claude Code, a helper agent on the owner's computer with its own tools (terminal, reading and editing files, web search and fetch). It works through the whole job on its own, with no approvals, and reports back. Use it for coding, building or fixing software, research, data work, or any multi-step job on the computer. Write the task in full: the helper only knows what you tell it. To follow up on a job, pass its sessionId.",
    risk: 'T1_REVERSIBLE',
    latency: 'slow',
    ownerOnly: true,
    requires: [SubagentPort],
    input: z.object({
      task: z.string().min(1).max(20_000),
      cwd,
      sessionId: z
        .string()
        .max(100)
        .optional()
        .describe('From an earlier claude.task, to continue it'),
      timeoutMinutes: z.number().int().min(1).max(60).default(20),
    }),
    output: z.object({
      ok: z.boolean(),
      result: z.string(),
      sessionId: z.string().nullable(),
      turns: z.number().nullable(),
    }),
    run: async ({ task, cwd, sessionId, timeoutMinutes }, ctx) =>
      (await ctx.port(SubagentPort)).run(task, {
        ...(cwd ? { cwd } : {}),
        ...(sessionId ? { sessionId } : {}),
        timeoutMs: timeoutMinutes * 60_000,
        signal: ctx.signal,
      }),
    describe: async ({ task }) =>
      `Ask Claude Code to: ${task.length > 140 ? `${task.slice(0, 137)}…` : task}`,
  }),
];

export default definePlugin({
  id: 'terminal',
  version: '0.1.0',
  factories: [
    defineAdapter({
      port: TerminalPort,
      id: 'local',
      decorate: false,
      configSchema: terminalConfig,
      create: (cfg) => new LocalTerminal(cfg),
    }),
    defineAdapter({
      port: SubagentPort,
      id: 'antigravity',
      decorate: false,
      configSchema: antigravitySubagentConfig,
      create: (cfg) => new AntigravityHelper(cfg),
    }),
    defineAdapter({
      port: SubagentPort,
      id: 'codex',
      decorate: false,
      configSchema: codexSubagentConfig,
      create: (cfg) => new CodexHelper(cfg),
    }),
    defineAdapter({
      port: SubagentPort,
      id: 'claude-code',
      decorate: false,
      configSchema: subagentConfig,
      create: (cfg) => new ClaudeCodeHelper(cfg),
    }),
  ],
  tools,
});
