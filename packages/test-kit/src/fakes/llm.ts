import type { LlmEvent, LlmPort, LlmRequest } from '@friday/adapter-kit';

export type LlmScript =
  | readonly (readonly LlmEvent[])[]
  | ((
      request: LlmRequest,
      step: number,
    ) => readonly LlmEvent[] | Promise<readonly LlmEvent[]>);

/**
 * Plays back scripted model steps, one per `stream()` call, and records every request.
 * A step without a `finish` event gets one (`tool-calls` if it made any, otherwise `stop`).
 */
export class FakeLlm implements LlmPort {
  readonly requests: LlmRequest[] = [];
  readonly #script: LlmScript;

  constructor(script: LlmScript = []) {
    this.#script = script;
  }

  async *stream(request: LlmRequest): AsyncIterable<LlmEvent> {
    const step = this.requests.length;
    this.requests.push(request);
    // A script may hold a step (await something) to test what happens mid-turn.
    const events =
      typeof this.#script === 'function'
        ? await this.#script(request, step)
        : (this.#script[step] ?? [{ type: 'text-delta', text: '…' }]);
    for (const event of events) {
      if (event.type === 'finish') break;
      throwIfAborted(request.signal);
      await Promise.resolve();
      yield event;
    }
    throwIfAborted(request.signal);
    yield events.find((e) => e.type === 'finish') ?? {
      type: 'finish',
      reason: events.some((e) => e.type === 'tool-call') ? 'tool-calls' : 'stop',
    };
  }
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
}

/** Shorthand for a step that just says something. */
export const say = (text: string): LlmEvent[] => [{ type: 'text-delta', text }];

/** Shorthand for a step that calls one tool. */
export const callTool = (toolId: string, input: unknown, callId = `call_${toolId}`): LlmEvent[] => [
  { type: 'tool-call', callId, toolId, input },
];
