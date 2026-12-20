import { HttpException, HttpStatus } from '@nestjs/common';

/** A small in-memory limiter for the pairing and unlock endpoints (per caller, per window). */
export class RateLimit {
  readonly #hits = new Map<string, number[]>();
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}

  check(key: string, now = Date.now()): void {
    const recent = (this.#hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.max)
      throw new HttpException(
        'Too many tries. Wait a minute and try again.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    recent.push(now);
    this.#hits.set(key, recent);
  }
}
