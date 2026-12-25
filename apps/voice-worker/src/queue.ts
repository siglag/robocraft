/** A one-reader async queue: deltas pushed in, read with for-await, ended once. */
export class TextQueue implements AsyncIterable<string> {
  readonly #items: string[] = [];
  #ended = false;
  #wake: (() => void) | null = null;

  push(text: string): void {
    if (this.#ended) return;
    this.#items.push(text);
    this.#wake?.();
  }

  end(): void {
    this.#ended = true;
    this.#wake?.();
  }

  get ended(): boolean {
    return this.#ended;
  }

  async *[Symbol.asyncIterator](): AsyncIterator<string> {
    while (true) {
      const next = this.#items.shift();
      if (next !== undefined) {
        yield next;
        continue;
      }
      if (this.#ended) return;
      await new Promise<void>((resolve) => {
        this.#wake = resolve;
      });
      this.#wake = null;
    }
  }
}

/**
 * Per-turn queues. A turn's text is kept until someone takes it, even if the turn already
 * finished: core can stream the whole greeting before the voice session is ready to speak.
 */
export class TurnQueues {
  readonly #queues = new Map<string, TextQueue>();
  readonly #taken = new Set<string>();
  #closed = false;

  push(turnId: string, text: string): void {
    if (this.#closed) return;
    this.#get(turnId).push(text);
  }

  finish(turnId: string): void {
    if (this.#closed) return;
    this.#get(turnId).end();
    if (this.#taken.has(turnId)) this.#forget(turnId);
  }

  /** The reader's queue for a turn; finished turns are handed over whole. */
  take(turnId: string): TextQueue {
    if (this.#closed) {
      const existing = this.#queues.get(turnId);
      if (existing) {
        existing.end();
        this.#forget(turnId);
        return existing;
      }
      const ended = new TextQueue();
      ended.end();
      return ended;
    }
    const q = this.#get(turnId);
    this.#taken.add(turnId);
    if (q.ended) this.#forget(turnId);
    return q;
  }

  endAll(): void {
    this.#closed = true;
    for (const q of this.#queues.values()) q.end();
  }

  get size(): number {
    return this.#queues.size;
  }

  #get(turnId: string): TextQueue {
    let q = this.#queues.get(turnId);
    if (!q) {
      q = new TextQueue();
      this.#queues.set(turnId, q);
    }
    return q;
  }

  #forget(turnId: string): void {
    this.#queues.delete(turnId);
    this.#taken.delete(turnId);
  }
}
