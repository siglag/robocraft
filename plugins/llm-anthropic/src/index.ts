import { readFileSync } from 'node:fs';
import { createAnthropic } from '@ai-sdk/anthropic';
import {
  AdapterError,
  defineAdapter,
  definePlugin,
  type LlmEvent,
  type LlmMessage,
  LlmPort,
  type LlmProfile,
  type LlmRequest,
  secret,
} from '@friday/adapter-kit';
import {
  APICallError,
  jsonSchema,
  type LanguageModel,
  type ModelMessage,
  streamText,
  type ToolSet,
  tool,
} from 'ai';
import { z } from 'zod';

/**
 * LlmPort on Claude through the AI SDK.
 * One model step per call: tools are declared without `execute`, so the agent runtime runs the
 * tool loop and every call passes the policy gate (llm.ts).
 */

type Effort = 'low' | 'medium' | 'high';

const profileSchema = z.object({
  model: z.string().min(1),
  effort: z.enum(['low', 'medium', 'high']),
});

export const configSchema = z.object({
  apiKey: secret(),
  baseUrl: z.url().optional(),
  maxOutputTokens: z.coerce.number().int().positive().default(4096),
  profiles: z
    .object({
      // Voice needs the lowest time to first token; background work can think longer.
      voice: profileSchema.default({ model: 'claude-haiku-5-5', effort: 'low' }),
      chat: profileSchema.default({ model: 'claude-sonnet-5-5', effort: 'low' }),
      background: profileSchema.default({ model: 'claude-opus-5-5', effort: 'medium' }),
    })
    .prefault({}),
});
export type AnthropicLlmConfig = z.infer<typeof configSchema>;

/** Anthropic tool names allow only [a-zA-Z0-9_-]; Friday tool ids use dots ("supplier.placeOrder"). */
export const toToolName = (id: string): string => id.replaceAll('.', '__');
export const fromToolName = (name: string): string => name.replaceAll('__', '.');

export function toModelMessages(messages: readonly LlmMessage[]): ModelMessage[] {
  const out: ModelMessage[] = [];
  for (const m of messages) {
    if (m.role === 'user') {
      const files = (m.media ?? []).flatMap((f) => {
        try {
          return [
            {
              type: 'file' as const,
              data: readFileSync(f.path),
              mediaType: f.mime,
              filename: f.name,
            },
          ];
        } catch {
          return []; // the file is gone: the text still names it
        }
      });
      out.push({
        role: 'user',
        content: files.length ? [{ type: 'text', text: m.text }, ...files] : m.text,
      });
    } else if (m.role === 'assistant') {
      const content: Exclude<Extract<ModelMessage, { role: 'assistant' }>['content'], string> = [];
      if (m.text) content.push({ type: 'text', text: m.text });
      for (const c of m.toolCalls ?? []) {
        content.push({
          type: 'tool-call',
          toolCallId: c.callId,
          toolName: toToolName(c.toolId),
          input: c.input,
        });
      }
      if (content.length > 0) out.push({ role: 'assistant', content });
    } else {
      const part = {
        type: 'tool-result' as const,
        toolCallId: m.callId,
        toolName: toToolName(m.toolId),
        output: { type: 'json' as const, value: (m.output ?? null) as never },
      };
      const last = out.at(-1);
      // Results of parallel calls go back in one message.
      if (last?.role === 'tool') last.content.push(part);
      else out.push({ role: 'tool', content: [part] });
    }
  }
  return out;
}

const abortError = (): Error => {
  const e = new Error('The LLM stream was aborted');
  e.name = 'AbortError';
  return e;
};

function toAdapterError(error: unknown): Error {
  if (error instanceof Error && error.name === 'AbortError') return error;
  if (APICallError.isInstance(error)) {
    return new AdapterError(`Anthropic API ${error.statusCode ?? ''}: ${error.message}`, {
      retryable: error.isRetryable,
      cause: error,
    });
  }
  return new AdapterError(`Anthropic stream failed: ${String(error)}`, {
    retryable: false,
    cause: error,
  });
}

export type ModelFactory = (modelId: string) => LanguageModel;

export class AnthropicLlm implements LlmPort {
  readonly #model: ModelFactory;
  readonly #config: AnthropicLlmConfig;

  constructor(config: AnthropicLlmConfig, model?: ModelFactory) {
    this.#config = config;
    if (model) {
      this.#model = model;
    } else {
      const provider = createAnthropic({
        apiKey: config.apiKey,
        ...(config.baseUrl ? { baseURL: config.baseUrl } : {}),
      });
      this.#model = (id) => provider(id);
    }
  }

  async *stream(request: LlmRequest): AsyncIterable<LlmEvent> {
    if (request.signal?.aborted) throw abortError();
    const profile = this.#config.profiles[request.profile satisfies LlmProfile];

    const tools: ToolSet = {};
    for (const spec of request.tools) {
      tools[toToolName(spec.id)] = tool({
        description: spec.description,
        inputSchema: jsonSchema(spec.inputSchema as Parameters<typeof jsonSchema>[0]),
      });
    }

    const result = streamText({
      model: this.#model(profile.model),
      // Top-level cacheControl caches the stable prefix (tools + system + earlier turns).
      system: request.system,
      messages: toModelMessages(request.messages),
      ...(request.tools.length > 0 ? { tools } : {}),
      maxOutputTokens: this.#config.maxOutputTokens,
      // Errors arrive as "error" parts and are rethrown below; skip the SDK's console logging.
      onError: () => {},
      ...(request.signal ? { abortSignal: request.signal } : {}),
      providerOptions: {
        anthropic: {
          cacheControl: { type: 'ephemeral' },
          effort: profile.effort satisfies Effort,
        },
      },
    });

    let finished = false;
    try {
      for await (const part of result.fullStream) {
        switch (part.type) {
          case 'text-delta':
            if (part.text) yield { type: 'text-delta', text: part.text };
            break;
          case 'tool-call':
            yield {
              type: 'tool-call',
              callId: part.toolCallId,
              toolId: fromToolName(part.toolName),
              input: part.input,
            };
            break;
          case 'abort':
            throw abortError();
          case 'error':
            throw toAdapterError(part.error);
          case 'finish': {
            finished = true;
            const u = part.totalUsage;
            yield {
              type: 'finish',
              reason:
                part.finishReason === 'tool-calls'
                  ? 'tool-calls'
                  : part.finishReason === 'length'
                    ? 'length'
                    : part.finishReason === 'error'
                      ? 'error'
                      : 'stop',
              usage: { inputTokens: u.inputTokens ?? 0, outputTokens: u.outputTokens ?? 0 },
            };
            break;
          }
          default:
            break;
        }
      }
    } catch (error) {
      if (request.signal?.aborted) throw abortError();
      throw toAdapterError(error);
    }
    if (request.signal?.aborted) throw abortError();
    if (!finished) yield { type: 'finish', reason: 'error' };
  }
}

export default definePlugin({
  id: 'llm-anthropic',
  version: '0.1.0',
  factories: [
    defineAdapter({
      port: LlmPort,
      id: 'anthropic',
      configSchema,
      create: (cfg) => new AnthropicLlm(cfg),
    }),
  ],
});
