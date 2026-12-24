import { definePort } from '../port.js';

/** Which model class to use (domain.md §3). The binding maps each profile to a model. */
export type LlmProfile = 'voice' | 'chat' | 'background';

export interface LlmToolSpec {
  readonly id: string;
  readonly description: string;
  /** JSON Schema of the tool input. */
  readonly inputSchema: Readonly<Record<string, unknown>>;
}

export interface LlmToolCall {
  readonly callId: string;
  readonly toolId: string;
  readonly input: unknown;
}

/** A picture or document the person attached, as a local file the adapter reads. */
export interface LlmMedia {
  readonly name: string;
  readonly mime: string;
  readonly path: string;
}

export type LlmMessage =
  | { readonly role: 'user'; readonly text: string; readonly media?: readonly LlmMedia[] }
  | {
      readonly role: 'assistant';
      readonly text: string;
      readonly toolCalls?: readonly LlmToolCall[];
    }
  | {
      readonly role: 'tool';
      readonly callId: string;
      readonly toolId: string;
      readonly output: unknown;
    };

export interface LlmRequest {
  readonly profile: LlmProfile;
  /** Kept stable across turns so the provider can cache it. */
  readonly system: string;
  readonly messages: readonly LlmMessage[];
  readonly tools: readonly LlmToolSpec[];
  readonly signal?: AbortSignal;
}

export type LlmEvent =
  | { readonly type: 'text-delta'; readonly text: string }
  | ({ readonly type: 'tool-call' } & LlmToolCall)
  | {
      readonly type: 'finish';
      readonly reason: 'stop' | 'tool-calls' | 'length' | 'error';
      readonly usage?: { readonly inputTokens: number; readonly outputTokens: number };
    };

/**
 * One step of the model: stream text and tool calls until `finish`.
 * The agent runtime runs the tool loop, not the adapter, so every tool call passes the policy gate.
 * Contract: exactly one `finish`, always last; aborting the signal ends the stream with an AbortError.
 */
export interface LlmPort {
  stream(request: LlmRequest): AsyncIterable<LlmEvent>;
}
export const LlmPort = definePort<LlmPort>('llm');

/**
 * Optional low-latency model port for live phone calls (`profile: 'voice'`).
 * When bound (e.g. LiveKit Inference `google/gemini-2.5-flash`), voice turns use it for sub-second
 * replies while chat and background tasks keep using the main `LlmPort` harness.
 */
export const VoiceLlmPort = definePort<LlmPort>('voice-llm');
