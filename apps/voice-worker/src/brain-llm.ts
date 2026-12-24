import { type APIConnectOptions, DEFAULT_API_CONNECT_OPTIONS, llm } from '@livekit/agents';
import type { BrainBridge } from './brain.js';
import type { VoiceCueTracker } from './emotion.js';
import { smoothSpeechStream } from './speech-format.js';

/** What the person said last: the newest user message in the conversation. */
export function lastUserText(chatCtx: llm.ChatContext): string {
  for (const item of [...chatCtx.items].reverse()) {
    if (item.type === 'message' && item.role === 'user') return item.textContent?.trim() ?? '';
  }
  return '';
}

/**
 * Core as the session's "LLM". The agent framework hands it each finished user turn; the reply
 * comes from core's agent (tools, policy, memory), streamed back over the brain protocol.
 */
export class BrainLLM extends llm.LLM {
  constructor(
    private readonly brain: BrainBridge,
    private readonly cues?: VoiceCueTracker,
  ) {
    super();
  }

  label(): string {
    return 'friday.brain';
  }

  chat({
    chatCtx,
    connOptions = DEFAULT_API_CONNECT_OPTIONS,
  }: {
    chatCtx: llm.ChatContext;
    connOptions?: APIConnectOptions;
  }): llm.LLMStream {
    return new BrainStream(this, this.brain, this.cues, { chatCtx, connOptions });
  }
}

class BrainStream extends llm.LLMStream {
  constructor(
    owner: BrainLLM,
    private readonly brain: BrainBridge,
    private readonly cues: VoiceCueTracker | undefined,
    input: { chatCtx: llm.ChatContext; connOptions: APIConnectOptions },
  ) {
    super(owner, input);
  }

  protected async run(): Promise<void> {
    const text = lastUserText(this.chatCtx);
    if (!text) return;
    const voiceCues = this.cues?.take();
    const turn = this.brain.turn(text, voiceCues);
    // Barge-in: the framework aborts the stream when the person talks over Friday.
    this.abortController.signal.addEventListener('abort', () => turn.cancel(), { once: true });
    for await (const content of smoothSpeechStream(turn.text)) {
      if (this.abortController.signal.aborted) break;
      this.queue.put({ id: turn.id, delta: { role: 'assistant', content } });
    }
  }
}
