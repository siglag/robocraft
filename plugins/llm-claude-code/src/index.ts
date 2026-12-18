import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import {
  AdapterError,
  defineAdapter,
  definePlugin,
  type LlmEvent,
  type LlmMedia,
  type LlmMessage,
  LlmPort,
  type LlmProfile,
  type LlmRequest,
  type LlmToolCall,
  type LlmToolSpec,
} from '@friday/adapter-kit';
import { z } from 'zod';

/**
 * LlmPort on the Claude Code CLI (`claude -p`), using the machine's Claude Code login instead of
 * an API key.
 *
 * The CLI's own tools are switched off (`--tools ""`), and Friday's tools are described in the
 * system prompt with a small text protocol. So, as with the API adapter, each call is one model
 * step: the agent runtime runs the tool loop and every call still passes the policy gate.
 */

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
  profiles: z
    .object({
      voice: profileSchema.default({ model: 'claude-haiku-5-5', effort: 'low' }),
      chat: profileSchema.default({ model: 'claude-sonnet-5-5', effort: 'low' }),
      background: profileSchema.default({ model: 'claude-opus-5-5', effort: 'medium' }),
    })
    .prefault({}),
});
export type ClaudeCodeConfig = z.infer<typeof configSchema>;

// ── the tool protocol ─────────────────────────────────────────────────────

const OPEN = '<tool_call>';
const CLOSE = '</tool_call>';

export function toolProtocol(tools: readonly LlmToolSpec[]): string {
  if (tools.length === 0) return '';
  const list = tools
    .map(
      (t) => `- ${t.id}: ${t.description}\n  input JSON schema: ${JSON.stringify(t.inputSchema)}`,
    )
    .join('\n');
  return `

# Tools
You can use these tools:
${list}

To use tools, end your reply with one line per call, exactly like this:
${OPEN}{"tool":"<tool id>","input":{...}}${CLOSE}
Write nothing after the tool calls, and stop: the results come back in the next message as <tool_result> blocks, and you continue from there. You may write a short sentence for the person before the calls. Only use the tools listed here; you have no others.`;
}

const esc = (s: string) => s.replaceAll('</', '<\\/');

/** The conversation as one prompt: the CLI takes a single user turn. */
export function toPrompt(messages: readonly LlmMessage[]): string {
  const parts: string[] = [];
  for (const m of messages) {
    if (m.role === 'user') parts.push(`<user>\n${esc(m.text)}\n</user>`);
    else if (m.role === 'assistant') {
      const calls = (m.toolCalls ?? [])
        .map(
          (c) =>
            `${OPEN}${JSON.stringify({ id: c.callId, tool: c.toolId, input: c.input })}${CLOSE}`,
        )
        .join('\n');
      parts.push(`<assistant>\n${esc(m.text)}${calls ? `\n${calls}` : ''}\n</assistant>`);
    } else {
      parts.push(
        `<tool_result id="${m.callId}" tool="${m.toolId}">\n${esc(JSON.stringify(m.output ?? null))}\n</tool_result>`,
      );
    }
  }
  return `${parts.join('\n\n')}\n\nWrite your next reply as the assistant. Write only the reply itself, without <assistant> tags.`;
}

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

/** Streams the visible text and holds back everything from the first tool call on. */
export class ToolCallSplitter {
  #pending = '';
  #inCalls = false;
  full = '';

  push(text: string): string {
    this.full += text;
    if (this.#inCalls) return '';
    this.#pending += text;
    const at = this.#pending.indexOf(OPEN);
    if (at >= 0) {
      this.#inCalls = true;
      const out = this.#pending.slice(0, at);
      this.#pending = '';
      return out;
    }
    // Keep a tail that could be the start of "<tool_call>".
    let keep = 0;
    for (let n = Math.min(OPEN.length - 1, this.#pending.length); n > 0; n--) {
      if (OPEN.startsWith(this.#pending.slice(-n))) {
        keep = n;
        break;
      }
    }
    const out = this.#pending.slice(0, this.#pending.length - keep);
    this.#pending = this.#pending.slice(this.#pending.length - keep);
    return out;
  }

  flush(): string {
    const out = this.#inCalls ? '' : this.#pending;
    this.#pending = '';
    return out;
  }
}

export function parseToolCalls(text: string, tools: readonly LlmToolSpec[]): LlmToolCall[] {
  const known = new Set(tools.map((t) => t.id));
  const calls: LlmToolCall[] = [];
  const re = /<tool_call>([\s\S]*?)<\/tool_call>/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    let parsed: { tool?: unknown; input?: unknown };
    try {
      parsed = JSON.parse(m[1]?.trim() ?? '');
    } catch {
      continue;
    }
    if (typeof parsed.tool !== 'string' || !known.has(parsed.tool)) continue;
    calls.push({
      callId: `cc_${crypto.randomUUID()}`,
      toolId: parsed.tool,
      input: parsed.input ?? {},
    });
  }
  return calls;
}

// ── running the CLI ───────────────────────────────────────────────────────

/** Runs the CLI and yields its stdout lines. Injectable for tests. */
export type Runner = (
  args: readonly string[],
  stdin: string,
  signal: AbortSignal,
) => AsyncIterable<string>;

export function processRunner(cfg: ClaudeCodeConfig): Runner {
  return async function* run(args, stdin, signal) {
    const env = { ...process.env };
    if (!cfg.useApiKey) delete env.ANTHROPIC_API_KEY;
    const child = spawn(cfg.command, args, { cwd: cfg.cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    const kill = () => child.kill('SIGTERM');
    signal.addEventListener('abort', kill, { once: true });
    let stderr = '';
    child.stderr.on('data', (d: Buffer) => {
      stderr = (stderr + d.toString()).slice(-2000);
    });
    const exited = new Promise<number | null>((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    });
    exited.catch(() => {}); // surfaced below
    child.stdin.end(stdin);
    try {
      for await (const line of createInterface({ input: child.stdout })) yield line;
      const code = await exited;
      if (code !== 0 && !signal.aborted)
        throw new AdapterError(`claude exited with ${code}: ${stderr.trim().slice(-500)}`, {
          retryable: true,
        });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT')
        throw new AdapterError(
          `Claude Code CLI not found ("${cfg.command}"). Install it and sign in with \`claude\`, or set FRIDAY__LLM__COMMAND.`,
          { retryable: false, cause: error },
        );
      throw error;
    } finally {
      signal.removeEventListener('abort', kill);
      if (child.exitCode === null) child.kill('SIGTERM');
    }
  };
}

const abortError = (): Error => {
  const e = new Error('The LLM stream was aborted');
  e.name = 'AbortError';
  return e;
};

interface StreamLine {
  type?: string;
  subtype?: string;
  is_error?: boolean;
  result?: string;
  stop_reason?: string | null;
  usage?: Record<string, number>;
  event?: { type?: string; delta?: { type?: string; text?: string; stop_reason?: string } };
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
    return [
      '-p',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--model',
      p.model,
      '--effort',
      p.effort,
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

  async *stream(request: LlmRequest): AsyncIterable<LlmEvent> {
    if (request.signal?.aborted) throw abortError();
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    request.signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), this.cfg.timeoutMs);

    const split = new ToolCallSplitter();
    let stopReason: string | null = null;
    let usage = { inputTokens: 0, outputTokens: 0 };
    let streamed = false;
    try {
      const prompt = toPrompt(request.messages);
      const media = request.messages.flatMap((m) => (m.role === 'user' ? (m.media ?? []) : []));
      // Tools first: they change least, so the cached prefix survives the per-minute clock and
      // per-turn context at the end of the system prompt.
      const tools = toolProtocol(request.tools).trim();
      const args = this.args(
        request.profile,
        tools ? `${tools}\n\n${request.system}` : request.system,
      );
      const lines = media.length
        ? this.#run(
            [...args, '--input-format', 'stream-json'],
            await withMedia(prompt, media),
            controller.signal,
          )
        : this.#run(args, prompt, controller.signal);
      for await (const raw of lines) {
        let line: StreamLine;
        try {
          line = JSON.parse(raw) as StreamLine;
        } catch {
          continue;
        }
        if (line.type === 'stream_event') {
          const ev = line.event;
          if (
            ev?.type === 'content_block_delta' &&
            ev.delta?.type === 'text_delta' &&
            ev.delta.text
          ) {
            streamed = true;
            const text = split.push(ev.delta.text);
            if (text) yield { type: 'text-delta', text };
          } else if (ev?.type === 'message_delta' && ev.delta?.stop_reason) {
            stopReason = ev.delta.stop_reason;
          }
        } else if (line.type === 'result') {
          if (line.is_error)
            throw new AdapterError(`Claude Code: ${line.result ?? line.subtype ?? 'error'}`, {
              retryable: true,
            });
          // Without partial messages the text only arrives here.
          if (!streamed && line.result) {
            const text = split.push(line.result);
            if (text) yield { type: 'text-delta', text };
          }
          stopReason = line.stop_reason ?? stopReason;
          const u = line.usage ?? {};
          usage = {
            inputTokens:
              (u.input_tokens ?? 0) +
              (u.cache_creation_input_tokens ?? 0) +
              (u.cache_read_input_tokens ?? 0),
            outputTokens: u.output_tokens ?? 0,
          };
        }
      }
    } catch (error) {
      if (request.signal?.aborted) throw abortError();
      if (controller.signal.aborted)
        throw new AdapterError(`Claude Code timed out after ${this.cfg.timeoutMs} ms`, {
          retryable: true,
        });
      if (error instanceof AdapterError) throw error;
      throw new AdapterError(`Claude Code failed: ${String(error)}`, {
        retryable: false,
        cause: error,
      });
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', onAbort);
    }
    if (request.signal?.aborted) throw abortError();

    const rest = split.flush();
    if (rest) yield { type: 'text-delta', text: rest };
    const calls = parseToolCalls(split.full, request.tools);
    for (const c of calls) yield { type: 'tool-call', ...c };
    yield {
      type: 'finish',
      reason: calls.length > 0 ? 'tool-calls' : stopReason === 'max_tokens' ? 'length' : 'stop',
      usage,
    };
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
