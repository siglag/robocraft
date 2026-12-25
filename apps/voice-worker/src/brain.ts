import { BrainClient, socketUrl } from '@friday/api-client';
import { TurnQueues } from './queue.js';

export interface Turn {
  readonly id: string;
  readonly text: AsyncIterable<string>;
  cancel(): void;
}

/**
 * The worker's line to core (brain protocol): what the person says goes in, Friday's reply streams
 * back per turn. Core decides everything; the worker only listens and speaks.
 */
export class BrainBridge {
  readonly #client: BrainClient;
  readonly #turns = new TurnQueues();
  readonly ready: Promise<void>;

  constructor(
    coreUrl: string,
    token: string,
    callSessionId: string,
    private readonly lang: 'en' | 'ar',
    events: {
      onHangup(): void;
      onError(message: string): void;
      onClose?(): void;
      onVoice(voice: {
        speed: number;
        model?: string | undefined;
        voice?: string | undefined;
        senseEmotion?: boolean | undefined;
      }): void;
    },
  ) {
    this.#client = new BrainClient(socketUrl(coreUrl, '/brain', token), callSessionId, {
      onDelta: (turnId, text) => this.#turns.push(turnId, text),
      onDone: (turnId) => this.#turns.finish(turnId),
      onError: (_code, message) => {
        this.#turns.endAll();
        events.onError(message);
      },
      onAction: (action) => {
        if (action === 'hangup') events.onHangup();
      },
      onVoice: (voice) => events.onVoice(voice),
      onClose: () => {
        this.#turns.endAll();
        events.onClose?.();
      },
    });
    this.ready = this.#client.ready;
  }

  /** Core greets first, as soon as the line opens. */
  greeting(): AsyncIterable<string> {
    return this.#turns.take('greeting');
  }

  turn(text: string, cues?: string): Turn {
    const id = this.#client.turn(text, this.lang, cues);
    const queue = this.#turns.take(id);
    return {
      id,
      text: queue,
      cancel: () => {
        if (!queue.ended) this.#client.cancel(id);
        queue.end();
      },
    };
  }

  /** Tells core how the active voice can be shaped ('' when it can't), so Friday writes for it. */
  markup(instructions: string): void {
    this.#client.markup(instructions);
  }

  close(): void {
    this.#client.close('hangup');
  }
}
