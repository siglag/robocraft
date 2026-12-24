import {
  AdapterError,
  defineAdapter,
  definePlugin,
  type LlmEvent,
  type LlmMessage,
  LlmPort,
  type LlmProfile,
  type LlmRequest,
  type LlmToolSpec,
  llmAbortError,
  VoiceLlmPort,
} from '@friday/adapter-kit';
import { AccessToken } from 'livekit-server-sdk';
import { z } from 'zod';

/**
 * Low-latency LlmPort backed by LiveKit Inference (OpenAI-compatible streaming gateway using the
 * existing LIVEKIT_API_KEY + LIVEKIT_API_SECRET). Built primarily for live voice calls where a
 * 250–450 ms first-token latency makes conversations feel immediate while chat and background work
 * stay on the CLI harness (Antigravity / Codex / Claude Code).
 */

const DEFAULT_BASE_URL = 'https://agent-gateway.livekit.cloud/v1';

export const configSchema = z.object({
  apiKey: z.string().min(1),
  apiSecret: z.string().min(1),
  baseUrl: z.string().url().default(DEFAULT_BASE_URL),
  /** Default model for voice turns (or all profiles if per-profile overrides are unset). */
  model: z.string().min(1).default('google/gemini-2.5-flash'),
  voiceModel: z.string().optional(),
  chatModel: z.string().optional(),
  backgroundModel: z.string().optional(),
  timeoutMs: z.coerce.number().int().positive().default(30_000),
  temperature: z.coerce.number().min(0).max(2).optional(),
});
export type LiveKitLlmConfig = z.infer<typeof configSchema>;

export type FetchLike = typeof fetch;

interface OpenAiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | null;
  tool_calls?: {
    id: string;
    type: 'function';
    function: { name: string; arguments: string };
  }[];
  tool_call_id?: string;
}

interface SseChunk {
  choices?: {
    delta?: {
      content?: string | null;
      tool_calls?: {
        index?: number;
        id?: string;
        function?: { name?: string; arguments?: string };
      }[];
    };
    finish_reason?: string | null;
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  };
}

/** Converts Friday's `LlmMessage[]` to OpenAI Chat Completions messages. */
export function toOpenAiMessages(system: string, messages: readonly LlmMessage[]): OpenAiMessage[] {
  const out: OpenAiMessage[] = [];
  if (system.trim()) out.push({ role: 'system', content: system });
  for (const m of messages) {
    if (m.role === 'user') {
      const media = m.media?.length
        ? `\n\n<attachments>\n${m.media.map((a) => `- ${a.name} (${a.mime}) at ${a.path}`).join('\n')}\n</attachments>`
        : '';
      out.push({ role: 'user', content: `${m.text}${media}` });
    } else if (m.role === 'assistant') {
      const tool_calls = m.toolCalls?.map((c) => ({
        id: c.callId,
        type: 'function' as const,
        function: { name: c.toolId, arguments: JSON.stringify(c.input ?? {}) },
      }));
      out.push({
        role: 'assistant',
        content: m.text || (tool_calls?.length ? null : ''),
        ...(tool_calls?.length ? { tool_calls } : {}),
      });
    } else {
      out.push({
        role: 'tool',
        tool_call_id: m.callId,
        content: typeof m.output === 'string' ? m.output : JSON.stringify(m.output ?? null),
      });
    }
  }
  return out;
}

/** Converts Friday's `LlmToolSpec[]` to OpenAI function tool definitions. */
export function toOpenAiTools(tools: readonly LlmToolSpec[]) {
  return tools.map((t) => ({
    type: 'function' as const,
    function: {
      name: t.id,
      description: t.description,
      parameters: t.inputSchema,
    },
  }));
}

/** Parses an SSE byte stream into `data:` JSON payloads. */
async function* readSseData(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl = buf.indexOf('\n');
      while (nl !== -1) {
        const line = buf.slice(0, nl).replace(/\r$/, '');
        buf = buf.slice(nl + 1);
        if (line.startsWith('data:')) {
          const data = line.slice(5).trim();
          if (data) yield data;
        }
        nl = buf.indexOf('\n');
      }
    }
    buf += decoder.decode();
    for (const raw of buf.split('\n')) {
      const line = raw.replace(/\r$/, '');
      if (line.startsWith('data:')) {
        const data = line.slice(5).trim();
        if (data) yield data;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export class LiveKitInferenceLlm implements LlmPort {
  readonly #fetch: FetchLike;
  readonly #tokenProvider: () => Promise<string>;
  #cachedToken: { jwt: string; expiresAt: number } | null = null;

  constructor(
    private readonly cfg: LiveKitLlmConfig,
    deps?: { fetch?: FetchLike; getToken?: () => Promise<string> },
  ) {
    this.#fetch = deps?.fetch ?? fetch;
    this.#tokenProvider =
      deps?.getToken ??
      (async () => {
        const now = Date.now();
        if (this.#cachedToken && now < this.#cachedToken.expiresAt) return this.#cachedToken.jwt;
        const token = new AccessToken(cfg.apiKey, cfg.apiSecret, { identity: 'friday', ttl: 600 });
        token.addInferenceGrant({ perform: true });
        const jwt = await token.toJwt();
        this.#cachedToken = { jwt, expiresAt: now + 480_000 };
        return jwt;
      });
  }

  modelFor(profile: LlmProfile): string {
    if (profile === 'voice') return this.cfg.voiceModel || this.cfg.model;
    if (profile === 'chat') return this.cfg.chatModel || this.cfg.model;
    return this.cfg.backgroundModel || this.cfg.model;
  }

  async *stream(request: LlmRequest): AsyncIterable<LlmEvent> {
    if (request.signal?.aborted) throw llmAbortError();

    const controller = new AbortController();
    const onAbort = () => controller.abort();
    request.signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), this.cfg.timeoutMs);

    try {
      const jwt = await this.#tokenProvider();
      const body: Record<string, unknown> = {
        model: this.modelFor(request.profile),
        messages: toOpenAiMessages(request.system, request.messages),
        stream: true,
        stream_options: { include_usage: true },
        ...(this.cfg.temperature !== undefined ? { temperature: this.cfg.temperature } : {}),
      };
      if (request.tools.length > 0) {
        body.tools = toOpenAiTools(request.tools);
        body.parallel_tool_calls = true;
      }

      const url = `${this.cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`;
      const res = await this.#fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${jwt}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        throw new AdapterError(
          `LiveKit Inference LLM HTTP ${res.status}: ${errText.trim().slice(0, 400)}`,
          { retryable: res.status >= 500 || res.status === 429 },
        );
      }
      if (!res.body) {
        throw new AdapterError('LiveKit Inference LLM returned an empty response body', {
          retryable: true,
        });
      }

      const toolCalls = new Map<number, { id: string; name: string; args: string }>();
      let finishReason: string | null = null;
      let usage = { inputTokens: 0, outputTokens: 0 };

      for await (const data of readSseData(res.body)) {
        if (data === '[DONE]') break;
        let chunk: SseChunk;
        try {
          chunk = JSON.parse(data) as SseChunk;
        } catch {
          continue;
        }
        if (chunk.usage) {
          usage = {
            inputTokens: chunk.usage.prompt_tokens ?? usage.inputTokens,
            outputTokens: chunk.usage.completion_tokens ?? usage.outputTokens,
          };
        }
        const choice = chunk.choices?.[0];
        if (!choice) continue;
        if (choice.finish_reason) finishReason = choice.finish_reason;
        const delta = choice.delta;
        if (delta?.content) {
          yield { type: 'text-delta', text: delta.content };
        }
        for (const tc of delta?.tool_calls ?? []) {
          const idx = tc.index ?? 0;
          const acc = toolCalls.get(idx) ?? {
            id: tc.id ?? `lk_${crypto.randomUUID()}`,
            name: '',
            args: '',
          };
          if (tc.id) acc.id = tc.id;
          if (tc.function?.name) acc.name += tc.function.name;
          if (tc.function?.arguments) acc.args += tc.function.arguments;
          toolCalls.set(idx, acc);
        }
      }

      if (request.signal?.aborted) throw llmAbortError();

      const known = new Set(request.tools.map((t) => t.id));
      let emittedCalls = 0;
      for (const [, tc] of [...toolCalls.entries()].sort((a, b) => a[0] - b[0])) {
        if (!tc.name || !known.has(tc.name)) continue;
        let input: unknown = {};
        if (tc.args.trim()) {
          try {
            input = JSON.parse(tc.args);
          } catch {
            continue;
          }
        }
        emittedCalls++;
        yield { type: 'tool-call', callId: tc.id, toolId: tc.name, input };
      }

      yield {
        type: 'finish',
        reason: emittedCalls > 0 ? 'tool-calls' : finishReason === 'length' ? 'length' : 'stop',
        usage,
      };
    } catch (error) {
      if (request.signal?.aborted) throw llmAbortError();
      if (controller.signal.aborted) {
        throw new AdapterError(`LiveKit Inference LLM timed out after ${this.cfg.timeoutMs} ms`, {
          retryable: true,
        });
      }
      if (error instanceof AdapterError) throw error;
      throw new AdapterError(`LiveKit Inference LLM failed: ${String(error)}`, {
        retryable: true,
        cause: error,
      });
    } finally {
      clearTimeout(timer);
      request.signal?.removeEventListener('abort', onAbort);
    }
  }
}

export default definePlugin({
  id: 'llm-livekit',
  version: '0.1.0',
  factories: [
    defineAdapter({
      port: VoiceLlmPort,
      id: 'livekit',
      configSchema,
      create: (cfg) => new LiveKitInferenceLlm(cfg),
    }),
    defineAdapter({
      port: LlmPort,
      id: 'livekit',
      configSchema,
      create: (cfg) => new LiveKitInferenceLlm(cfg),
    }),
  ],
});
