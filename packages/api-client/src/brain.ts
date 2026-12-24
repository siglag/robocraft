import { BRAIN_PROTOCOL_VERSION, CoreToWorker, type WorkerToCore } from '@friday/contracts';

type SocketCtor = new (url: string) => WebSocket;

export interface BrainHandlers {
  /** Friday's reply streaming in, per turn ("greeting" is the first). */
  onDelta?(turnId: string, text: string): void;
  onDone?(turnId: string): void;
  onError?(code: string, message: string, retryable: boolean): void;
  onAction?(
    action: 'hangup' | 'transfer' | 'show-confirmation',
    data?: Record<string, unknown>,
  ): void;
  /** How to sound: pace (1 is the voice's natural pace) and, when it changes, which voice. */
  onVoice?(voice: {
    speed: number;
    model?: string | undefined;
    voice?: string | undefined;
    senseEmotion?: boolean | undefined;
  }): void;
  onClose?(): void;
}

/**
 * A client for the brain protocol (/brain): the voice-worker uses it with the service token,
 * and browsers or phones use it with the member's token for calls without a media server.
 */
export class BrainClient {
  readonly #ws: WebSocket;
  #turn = 0;
  #current: string | null = null;
  readonly ready: Promise<void>;

  constructor(
    url: string,
    callSessionId: string,
    handlers: BrainHandlers,
    Socket: SocketCtor = WebSocket,
  ) {
    this.#ws = new Socket(url);
    this.ready = new Promise((resolve, reject) => {
      this.#ws.onopen = () => {
        this.#send({ type: 'brain.open', version: BRAIN_PROTOCOL_VERSION, callSessionId });
        resolve();
      };
      this.#ws.onerror = () => reject(new Error('brain socket failed'));
    });
    this.#ws.onmessage = (raw) => {
      let data: unknown;
      try {
        data = JSON.parse(String(raw.data));
      } catch {
        return;
      }
      const parsed = CoreToWorker.safeParse(data);
      if (!parsed.success) return;
      const m = parsed.data;
      if (m.type === 'brain.delta') handlers.onDelta?.(m.turnId, m.text);
      else if (m.type === 'brain.done') {
        if (this.#current === m.turnId) this.#current = null;
        handlers.onDone?.(m.turnId);
      } else if (m.type === 'brain.error') handlers.onError?.(m.code, m.message, m.retryable);
      else if (m.type === 'brain.voice')
        handlers.onVoice?.({
          speed: m.speed,
          model: m.model,
          voice: m.voice,
          senseEmotion: m.senseEmotion,
        });
      else handlers.onAction?.(m.action, m.data);
    };
    this.#ws.onclose = () => handlers.onClose?.();
  }

  get open(): boolean {
    return this.#ws.readyState === 1;
  }

  /** What the person said. Returns the turn id the reply streams under. */
  turn(text: string, lang: 'en' | 'ar', cues?: string): string {
    const turnId = `t${++this.#turn}`;
    this.#current = turnId;
    this.#send({ type: 'brain.turn', turnId, text, lang, ...(cues ? { cues } : {}) });
    return turnId;
  }

  /** Tells core how the active voice can be shaped, so Friday can write for it. */
  markup(instructions: string): void {
    this.#send({ type: 'brain.markup', instructions });
  }

  /** Barge-in: the person started talking, so stop the active reply (or a specific turn). */
  cancel(turnId?: string): void {
    const target = turnId ?? this.#current;
    if (!target) return;
    // Never cancel a newer turn when an older superseded stream cleans up.
    if (turnId && this.#current && this.#current !== turnId) return;
    this.#send({ type: 'brain.cancel', turnId: target });
  }

  close(reason: 'hangup' | 'timeout' | 'error' = 'hangup'): void {
    this.#send({ type: 'brain.close', reason });
    this.#ws.close();
  }

  #send(message: WorkerToCore): void {
    if (this.#ws.readyState === 1) this.#ws.send(JSON.stringify(message));
  }
}
