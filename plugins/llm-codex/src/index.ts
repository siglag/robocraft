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
  LlmPort,
  type LlmProfile,
  type LlmRequest,
  promptWithSystem,
  streamCliStep,
} from '@friday/adapter-kit';
import { z } from 'zod';

/**
 * LlmPort on the OpenAI Codex CLI (`codex exec --json`), using the machine's Codex login instead
 * of an API key.
 *
 * Runs ephemerally in an empty read-only directory so the CLI cannot modify files, and describes
 * Friday's tools with the shared text protocol. Each call is one model step: the agent runtime
 * runs the tool loop and every call still passes the policy gate.
 */

export type Runner = CliRunner;

const effortSchema = z.enum(['', 'low', 'medium', 'high', 'xhigh']);

const profileSchema = z.object({
  /** Empty means let `codex` use the model from `~/.codex/config.toml`. */
  model: z.string().default(''),
  effort: effortSchema.default('medium'),
});

export const configSchema = z.object({
  /** The CLI to run (`codex`, `codex.exe`, or an explicit path). */
  command: z.string().min(1).default('codex'),
  /** A neutral empty folder so no project AGENTS.md or workspace files leak in. */
  cwd: z.string().default(join(tmpdir(), 'friday-codex')),
  timeoutMs: z.coerce.number().int().positive().default(180_000),
  /**
   * Codex prefers OPENAI_API_KEY over the ChatGPT/Codex login when set. Friday removes it from
   * the CLI's environment unless this is true.
   */
  useApiKey: z.coerce.boolean().default(false),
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
export type CodexConfig = z.infer<typeof configSchema>;

export function processRunner(cfg: CodexConfig): Runner {
  const env = { ...process.env };
  if (!cfg.useApiKey) delete env.OPENAI_API_KEY;
  return cliProcessRunner({
    command: cfg.command,
    cwd: cfg.cwd,
    env,
    name: 'Codex CLI',
    notFoundHint: 'Install Codex CLI and sign in with `codex login`, or set FRIDAY__LLM__COMMAND.',
  });
}

interface CodexEvent {
  type?: string;
  message?: string;
  item?: {
    type?: string;
    text?: string;
  };
  usage?: {
    input_tokens?: number;
    cached_input_tokens?: number;
    output_tokens?: number;
  };
  error?: {
    message?: string;
  };
}

/** One line of `codex exec --json`. */
export function parseLine(raw: unknown): CliLine | null {
  const line = raw as CodexEvent;
  if (line.type === 'item.completed') {
    if (line.item?.type === 'agent_message' && line.item.text) return { text: line.item.text };
    return null;
  }
  if (line.type === 'turn.completed') {
    const u = line.usage ?? {};
    return {
      usage: {
        inputTokens: u.input_tokens ?? 0,
        outputTokens: u.output_tokens ?? 0,
      },
    };
  }
  if (line.type === 'turn.failed') {
    return { error: line.error?.message ?? 'turn failed' };
  }
  if (line.type === 'error') {
    return { error: line.message ?? line.error?.message ?? 'error' };
  }
  return null;
}

/** Non-image files (such as PDFs) can't go via `--image`, so note them in the prompt text. */
function withDocumentNotes(prompt: string, docs: readonly LlmMedia[]): string {
  if (docs.length === 0) return prompt;
  const notes = docs.map((m) => `- ${m.name} (${m.mime}) at ${m.path}`).join('\n');
  return `${prompt}\n\n<attachments>\n${notes}\n</attachments>`;
}

export class CodexLlm implements LlmPort {
  readonly #run: Runner;

  constructor(
    private readonly cfg: CodexConfig,
    run?: Runner,
  ) {
    this.#run = run ?? processRunner(cfg);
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

  args(profile: LlmProfile, images: readonly LlmMedia[] = []): string[] {
    const { model, effort } = this.profileFor(profile);
    return [
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--ephemeral',
      ...(model ? ['--model', model] : []),
      ...(effort ? ['-c', `model_reasoning_effort="${effort}"`] : []),
      ...images.flatMap((img) => ['--image', img.path]),
      '-',
    ];
  }

  stream(request: LlmRequest): AsyncIterable<LlmEvent> {
    return streamCliStep({
      request,
      name: 'Codex CLI',
      timeoutMs: this.cfg.timeoutMs,
      callIdPrefix: 'cx',
      parse: parseLine,
      start: (signal) => {
        const media = request.messages.flatMap((m) => (m.role === 'user' ? (m.media ?? []) : []));
        const images = media.filter((m) => m.mime.startsWith('image/'));
        const docs = media.filter((m) => !m.mime.startsWith('image/'));
        const prompt = withDocumentNotes(
          promptWithSystem(request.system, request.tools, request.messages),
          docs,
        );
        return this.#run(this.args(request.profile, images), prompt, signal);
      },
    });
  }
}

export default definePlugin({
  id: 'llm-codex',
  version: '0.1.0',
  factories: [
    defineAdapter({
      port: LlmPort,
      id: 'codex',
      configSchema,
      create: (cfg) => new CodexLlm(cfg),
    }),
  ],
});
