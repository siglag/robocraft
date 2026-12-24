import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  type CliLine,
  type CliRunner,
  cliProcessRunner,
  defineAdapter,
  definePlugin,
  type LlmEvent,
  type LlmMedia,
  type LlmMessage,
  LlmPort,
  type LlmProfile,
  type LlmRequest,
  promptWithSystem,
  streamCliStep,
} from '@friday/adapter-kit';
import { z } from 'zod';
import { AgyProcessPool, type ProcessSpawner } from './pool.js';

/**
 * LlmPort on the Google Antigravity CLI (`agy`), using the machine's Antigravity login instead of
 * an API key.
 *
 * The CLI's own file, shell, URL, browser and MCP tools are denied for the session via `--settings`,
 * and Friday's tools are described in the prompt with the shared text protocol. Each call is one
 * model step: the agent runtime runs the tool loop and every call still passes the policy gate.
 */

export type Runner = CliRunner;

const effortSchema = z.enum(['', 'none', 'low', 'medium', 'high', 'xhigh', 'max']);

const profileSchema = z.object({
  /** Empty means let `agy` use the account's default model. */
  model: z.string().default(''),
  effort: effortSchema.default('medium'),
});

export const configSchema = z.object({
  /** The CLI to run (`agy`, `agy.exe`, or an explicit path). */
  command: z.string().min(1).default('agy'),
  /** A neutral empty folder so no workspace rules or skills leak into Friday's prompt. */
  cwd: z.string().default(join(tmpdir(), 'friday-antigravity')),
  timeoutMs: z.coerce.number().int().positive().default(180_000),
  /** Run with an embedded language server instead of attaching to the shared CLI server. */
  noServer: z.coerce.boolean().default(false),
  /** Keep a pre-warmed standby `agy` process ready for voice calls to skip ~1.8s startup delay. */
  prewarmVoice: z.coerce.boolean().default(true),
  /** Close idle warm `agy` processes after this many ms. */
  idleTtlMs: z.coerce.number().int().positive().default(180_000),
  /** Optional flat env-var overrides (FRIDAY__LLM__MODEL, FRIDAY__LLM__VOICE_MODEL, etc.). */
  model: z.string().optional(),
  effort: effortSchema.optional(),
  voiceModel: z.string().optional(),
  chatModel: z.string().optional(),
  backgroundModel: z.string().optional(),
  profiles: z
    .object({
      voice: profileSchema.default({ model: '', effort: 'low' }),
      chat: profileSchema.default({ model: '', effort: 'medium' }),
      background: profileSchema.default({ model: '', effort: 'high' }),
    })
    .prefault({}),
});
export type AntigravityConfig = z.infer<typeof configSchema>;

/** Session-only settings passed via `--settings` so the CLI never runs its own tools. */
export const LOCKED_SETTINGS = JSON.stringify({
  permissions: {
    deny: [
      'read_file(*)',
      'write_file(*)',
      'read_url(*)',
      'execute_url(*)',
      'download_url(*)',
      'command(*)',
      'mcp(*)',
    ],
  },
});

/** One NDJSON user turn for `agy --input-format stream-json`. */
export function toStreamInput(prompt: string): string {
  return `${JSON.stringify({ event: 'user', message: { content: prompt } })}\n`;
}

/**
 * Antigravity's stream-json input accepts text blocks only, so attached files are noted in text
 * rather than sent as binary blocks (which would abort the session).
 */
export function withMediaNotes(prompt: string, media: readonly LlmMedia[]): string {
  if (media.length === 0) return prompt;
  const notes = media.map((m) => `- ${m.name} (${m.mime}) at ${m.path}`).join('\n');
  return `${prompt}\n\n<attachments>\n${notes}\n</attachments>`;
}

/**
 * When WSL spawns a Windows `agy.exe` with a Linux cwd (`\\wsl.localhost\...`), `agy.exe`
 * detects WSL and switches from Windows Credential Manager to file-based token storage, failing
 * auth. Keeping the cwd on a Windows-mounted folder lets `agy.exe` use the Windows login.
 */
export function resolveCwd(
  command: string,
  cwd: string,
  platform: NodeJS.Platform = process.platform,
): string {
  if (platform !== 'win32' && /\.exe$/i.test(command) && !/^\/mnt\/[a-z]\//i.test(cwd)) {
    return '/mnt/c/Windows/Temp/friday-antigravity';
  }
  return cwd;
}

export function processRunner(cfg: AntigravityConfig): Runner {
  return cliProcessRunner({
    command: cfg.command,
    cwd: resolveCwd(cfg.command, cfg.cwd),
    name: 'Antigravity CLI',
    notFoundHint:
      'Install Antigravity CLI and sign in with `agy login`, or set FRIDAY__LLM__COMMAND.',
  });
}

interface AgyEvent {
  event?: string;
  step_update?: {
    step_type?: string;
    state?: string;
    text_delta?: string;
  };
  result?: {
    status?: string;
    response?: string;
    error?: string;
    finished_reason?: string;
    usage?: {
      input_tokens?: number;
      output_tokens?: number;
      cache_read_tokens?: number;
    };
  };
}

/** One line of `agy --output-format stream-json`. */
export function parseLine(raw: unknown): CliLine | null {
  const line = raw as AgyEvent;
  if (line.event === 'step_update') {
    const u = line.step_update;
    if (u?.step_type === 'agent_response' && u.text_delta) return { text: u.text_delta };
    return null;
  }
  if (line.event === 'result') {
    const r = line.result;
    if (!r) return null;
    if (r.status && r.status !== 'SUCCESS') return { error: r.error || r.status };
    const u = r.usage ?? {};
    return {
      ...(r.response ? { finalText: r.response } : {}),
      ...(r.finished_reason === 'max_tokens' || r.finished_reason === 'length'
        ? { truncated: true }
        : {}),
      usage: {
        inputTokens: (u.input_tokens ?? 0) + (u.cache_read_tokens ?? 0),
        outputTokens: u.output_tokens ?? 0,
      },
    };
  }
  return null;
}

/** Matches models whose name already encodes an effort suffix (e.g. `gemini-helium-low`). */
const MODEL_EFFORT_SUFFIX = /-(none|low|medium|high|xhigh|max)$/i;

export class AntigravityLlm implements LlmPort {
  readonly #run: Runner | null;
  readonly #pool: AgyProcessPool | null;

  constructor(
    private readonly cfg: AntigravityConfig,
    run?: Runner,
    spawner?: ProcessSpawner,
  ) {
    if (run) {
      this.#run = run;
      this.#pool = null;
    } else {
      this.#run = null;
      this.#pool = new AgyProcessPool({
        command: cfg.command,
        cwd: resolveCwd(cfg.command, cfg.cwd),
        idleTtlMs: cfg.idleTtlMs,
        ...(spawner ? { spawner } : {}),
      });
    }
  }

  /** Pre-warms a standby voice process so the first call turn skips CLI startup latency. */
  prewarmVoice(): void {
    if (this.cfg.prewarmVoice) this.#pool?.prewarm(this.args('voice'));
  }

  dispose(): void {
    this.#pool?.dispose();
  }

  profileFor(profile: LlmProfile): { model: string; effort: string } {
    const p = this.cfg.profiles[profile];
    const perProfile =
      profile === 'voice'
        ? this.cfg.voiceModel
        : profile === 'chat'
          ? this.cfg.chatModel
          : this.cfg.backgroundModel;
    return {
      model: perProfile || this.cfg.model || p.model,
      effort: this.cfg.effort ?? p.effort,
    };
  }

  args(profile: LlmProfile): string[] {
    const { model, effort } = this.profileFor(profile);
    // Antigravity rejects `--model foo-medium --effort low` as a conflicting selection.
    const suffix = MODEL_EFFORT_SUFFIX.exec(model)?.[1]?.toLowerCase();
    const passEffort = effort && (!suffix || suffix === effort.toLowerCase());
    return [
      '--input-format',
      'stream-json',
      '--output-format',
      'stream-json',
      '--disable-slash-commands',
      '--settings',
      LOCKED_SETTINGS,
      ...(this.cfg.noServer ? ['--no-server'] : []),
      ...(model ? ['--model', model] : []),
      ...(passEffort ? ['--effort', effort] : []),
    ];
  }

  stream(request: LlmRequest): AsyncIterable<LlmEvent> {
    const formatMedia = (prompt: string, msgs: readonly LlmMessage[]) => {
      const media = msgs.flatMap((m) => (m.role === 'user' ? (m.media ?? []) : []));
      return withMediaNotes(prompt, media);
    };
    return streamCliStep({
      request,
      name: 'Antigravity CLI',
      timeoutMs: this.cfg.timeoutMs,
      callIdPrefix: 'ag',
      parse: parseLine,
      start: (signal) => {
        const args = this.args(request.profile);
        if (this.#pool) {
          return this.#pool.run(
            args,
            request.system,
            request.tools,
            request.messages,
            formatMedia,
            toStreamInput,
            signal,
            request.profile === 'voice' && this.cfg.prewarmVoice,
          );
        }
        const prompt = formatMedia(
          promptWithSystem(request.system, request.tools, request.messages),
          request.messages,
        );
        return (this.#run ?? processRunner(this.cfg))(args, toStreamInput(prompt), signal);
      },
    });
  }
}

export default definePlugin({
  id: 'llm-antigravity',
  version: '0.1.0',
  factories: [
    defineAdapter({
      port: LlmPort,
      id: 'antigravity',
      configSchema,
      create: (cfg) => {
        const llm = new AntigravityLlm(cfg);
        llm.prewarmVoice();
        return llm;
      },
      dispose: (llm) => (llm as AntigravityLlm).dispose(),
    }),
  ],
});
