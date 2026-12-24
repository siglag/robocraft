import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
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
  type LlmToolSpec,
  parseToolCalls as parseCalls,
  streamCliStep,
  systemWithTools,
  toPrompt,
} from '@friday/adapter-kit';
import { z } from 'zod';

/**
 * LlmPort on the Claude Code CLI (`claude -p`), using the machine's Claude Code login instead of
 * an API key.
 *
 * The CLI's own tools are switched off (`--tools ""`), and Friday's tools are described in the
 * system prompt with a small text protocol (shared with the other CLI adapters in
 * `@friday/adapter-kit`). So, as with the API adapter, each call is one model step: the agent
 * runtime runs the tool loop and every call still passes the policy gate.
 */

// The protocol helpers live in the adapter kit now; re-exported for existing callers.
export { ToolCallSplitter, toolProtocol, toPrompt } from '@friday/adapter-kit';
export const parseToolCalls = (text: string, tools: readonly LlmToolSpec[]) =>
  parseCalls(text, tools, 'cc');
export type Runner = CliRunner;

const profileSchema = z.object({
  model: z.string().min(1),
  effort: z.enum(['low', 'medium', 'high']),
});

export const configSchema = z.object({
  /** The CLI to run. */
  command: z.string().min(1).default('claude'),
  /** Where the CLI runs. A neutral directory, so no project CLAUDE.md or settings leak in. */
  cwd: z.string().default(tmpdir()),
  timeoutMs: z.coerce.number().int().positive().default(180_000),
  /**
   * The CLI prefers ANTHROPIC_API_KEY over the Claude Code login when it is set. Friday removes it
   * from the CLI's environment unless this is true.
   */
  useApiKey: z.coerce.boolean().default(false),
  /** Optional flat env-var overrides (FRIDAY__LLM__MODEL, FRIDAY__LLM__VOICE_MODEL, etc.). */
  model: z.string().optional(),
  effort: z.enum(['low', 'medium', 'high']).optional(),
  voiceModel: z.string().optional(),
  chatModel: z.string().optional(),
  backgroundModel: z.string().optional(),
  profiles: z
    .object({
      voice: profileSchema.default({ model: 'claude-haiku-5-5', effort: 'low' }),
      chat: profileSchema.default({ model: 'claude-sonnet-5-5', effort: 'low' }),
      background: profileSchema.default({ model: 'claude-opus-5-5', effort: 'medium' }),
    })
    .prefault({}),
});
export type ClaudeCodeConfig = z.infer<typeof configSchema>;

/**
 * The prompt plus the pictures and PDFs the owner attached, as one stream-json user message:
 * the CLI's text input can't carry images.
 */
export async function withMedia(prompt: string, media: readonly LlmMedia[]): Promise<string> {
  const content: unknown[] = [{ type: 'text', text: prompt }];
  for (const m of media) {
    const data = await readFile(m.path).then(
      (b) => b.toString('base64'),
      () => null,
    );
    if (!data) continue;
    content.push({ type: 'text', text: `Attached: ${m.name}` });
    content.push(
      m.mime === 'application/pdf'
        ? { type: 'document', source: { type: 'base64', media_type: m.mime, data } }
        : { type: 'image', source: { type: 'base64', media_type: m.mime, data } },
    );
  }
  return `${JSON.stringify({ type: 'user', message: { role: 'user', content } })}\n`;
}

export function processRunner(cfg: ClaudeCodeConfig): Runner {
  const env = { ...process.env };
  if (!cfg.useApiKey) delete env.ANTHROPIC_API_KEY;
  return cliProcessRunner({
    command: cfg.command,
    cwd: cfg.cwd,
    env,
    name: 'Claude Code',
    notFoundHint: 'Install it and sign in with `claude`, or set FRIDAY__LLM__COMMAND.',
  });
}

interface StreamLine {
  type?: string;
  subtype?: string;
  is_error?: boolean;
  result?: string;
  stop_reason?: string | null;
  usage?: Record<string, number>;
  event?: { type?: string; delta?: { type?: string; text?: string; stop_reason?: string } };
}

/** One line of `claude -p --output-format stream-json --include-partial-messages`. */
export function parseLine(raw: unknown): CliLine | null {
  const line = raw as StreamLine;
  if (line.type === 'stream_event') {
    const ev = line.event;
    if (ev?.type === 'content_block_delta' && ev.delta?.type === 'text_delta' && ev.delta.text)
      return { text: ev.delta.text };
    if (ev?.type === 'message_delta' && ev.delta?.stop_reason === 'max_tokens')
      return { truncated: true };
    return null;
  }
  if (line.type === 'result') {
    if (line.is_error) return { error: line.result ?? line.subtype ?? 'error' };
    const u = line.usage ?? {};
    return {
      ...(line.result ? { finalText: line.result } : {}),
      ...(line.stop_reason === 'max_tokens' ? { truncated: true } : {}),
      usage: {
        inputTokens:
          (u.input_tokens ?? 0) +
          (u.cache_creation_input_tokens ?? 0) +
          (u.cache_read_input_tokens ?? 0),
        outputTokens: u.output_tokens ?? 0,
      },
    };
  }
  return null;
}

export class ClaudeCodeLlm implements LlmPort {
  readonly #run: Runner;

  constructor(
    private readonly cfg: ClaudeCodeConfig,
    run?: Runner,
  ) {
    this.#run = run ?? processRunner(cfg);
  }

  args(profile: LlmProfile, system: string): string[] {
    const p = this.cfg.profiles[profile];
    const perProfile =
      profile === 'voice'
        ? this.cfg.voiceModel
        : profile === 'chat'
          ? this.cfg.chatModel
          : this.cfg.backgroundModel;
    const model = perProfile || this.cfg.model || p.model;
    const effort = this.cfg.effort ?? p.effort;
    return [
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--model',
      model,
      '--effort',
      effort,
      '--system-prompt',
      system,
      '--tools',
      '',
      '--strict-mcp-config',
      '--setting-sources',
      '',
      '--no-session-persistence',
      '--disable-slash-commands',
    ];
  }

  stream(request: LlmRequest): AsyncIterable<LlmEvent> {
    return streamCliStep({
      request,
      name: 'Claude Code',
      timeoutMs: this.cfg.timeoutMs,
      callIdPrefix: 'cc',
      parse: parseLine,
      start: async (signal) => {
        const prompt = toPrompt(request.messages);
        const media = request.messages.flatMap((m) => (m.role === 'user' ? (m.media ?? []) : []));
        const args = this.args(request.profile, systemWithTools(request.system, request.tools));
        return media.length
          ? this.#run(
              [...args, '--input-format', 'stream-json'],
              await withMedia(prompt, media),
              signal,
            )
          : this.#run(args, prompt, signal);
      },
    });
  }
}

export default definePlugin({
  id: 'llm-claude-code',
  version: '0.1.0',
  factories: [
    defineAdapter({
      port: LlmPort,
      id: 'claude-code',
      configSchema,
      create: (cfg) => new ClaudeCodeLlm(cfg),
    }),
  ],
});
