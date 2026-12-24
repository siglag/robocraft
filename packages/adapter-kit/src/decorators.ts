import { AdapterError, CircuitOpenError, TimeoutError } from './errors.js';

export interface DecoratorInfo {
  readonly port: string;
  readonly adapterId: string;
  readonly tenantId: string | null;
}

/** Wraps an adapter instance with cross-cutting behaviour. Must return an object with the same interface. */
export type AdapterDecorator = <T extends object>(instance: T, info: DecoratorInfo) => T;

type AsyncCall = (call: () => Promise<unknown>, method: string) => Promise<unknown>;

const isThenable = (v: unknown): v is PromiseLike<unknown> =>
  v !== null &&
  (typeof v === 'object' || typeof v === 'function') &&
  typeof (v as PromiseLike<unknown>).then === 'function';

/**
 * Wraps every method that returns a promise. Methods that return anything else
 * (sync values, streams, async iterables) pass through untouched.
 *
 * Whether a method is async is learned from its first call, which runs eagerly.
 * After that, `call` runs the original only when the wrapper decides to, so a
 * breaker can refuse a call without it reaching the vendor. Each method must
 * always return a promise, or never.
 */
export function wrapAsyncMethods<T extends object>(instance: T, wrap: AsyncCall): T {
  const wrappers = new Map<PropertyKey, unknown>();
  const kinds = new Map<PropertyKey, 'async' | 'other'>();
  return new Proxy(instance, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof value !== 'function' || prop === 'constructor') return value;
      const existing = wrappers.get(prop);
      if (existing) return existing;
      const method = String(prop);
      const wrapped = (...args: unknown[]) => {
        const invoke = () => value.apply(target, args) as unknown;
        const kind = kinds.get(prop);
        if (kind === 'other') return invoke();
        if (kind === 'async') return wrap(() => Promise.resolve(invoke()), method);
        const first = invoke();
        if (!isThenable(first)) {
          kinds.set(prop, 'other');
          return first;
        }
        kinds.set(prop, 'async');
        // If `wrap` short-circuits (e.g. an open circuit breaker) without invoking `call()`,
        // prevent `first` from surfacing as an unhandled rejection.
        Promise.resolve(first).catch(() => {});
        let used = false;
        return wrap(() => {
          if (used) return Promise.resolve(invoke());
          used = true;
          return Promise.resolve(first);
        }, method);
      };
      wrappers.set(prop, wrapped);
      return wrapped;
    },
  });
}

/** Rejects with TimeoutError if a call takes longer than `ms`. Doesn't cancel the underlying work. */
export function withTimeout(ms: number): AdapterDecorator {
  return (instance) =>
    wrapAsyncMethods(instance, (call, method) => {
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new TimeoutError(method, ms)), ms);
      });
      return Promise.race([call(), timeout]).finally(() => clearTimeout(timer));
    });
}

export interface RetryOptions {
  readonly attempts?: number;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
  /** Default: only errors that say `retryable: true`. Never retry by default, since calls may not be idempotent. */
  readonly retryIf?: (error: unknown) => boolean;
  readonly sleep?: (ms: number) => Promise<void>;
}

const defaultRetryIf = (e: unknown) => e instanceof AdapterError && e.retryable;
const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Retries failed calls with exponential backoff and full jitter. */
export function withRetry(options: RetryOptions = {}): AdapterDecorator {
  const {
    attempts = 3,
    baseDelayMs = 100,
    maxDelayMs = 2000,
    retryIf = defaultRetryIf,
    sleep = realSleep,
  } = options;
  return (instance) =>
    wrapAsyncMethods(instance, async (call) => {
      for (let attempt = 1; ; attempt++) {
        try {
          return await call();
        } catch (error) {
          if (attempt >= attempts || !retryIf(error)) throw error;
          await sleep(Math.random() * Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1)));
        }
      }
    });
}

export interface CircuitBreakerOptions {
  /** Consecutive failures that open the circuit. */
  readonly failureThreshold?: number;
  /** How long the circuit stays open before one trial call is let through. */
  readonly resetAfterMs?: number;
  readonly now?: () => number;
}

/**
 * Stops calling an adapter that keeps failing, so a fallback can take over immediately.
 * One breaker per instance, shared by all its methods.
 */
export function withCircuitBreaker(options: CircuitBreakerOptions = {}): AdapterDecorator {
  const { failureThreshold = 5, resetAfterMs = 30_000, now = Date.now } = options;
  return (instance, info) => {
    let failures = 0;
    let openedAt: number | null = null;
    let trialInFlight = false;
    return wrapAsyncMethods(instance, async (call) => {
      let isTrial = false;
      if (openedAt !== null) {
        if (now() - openedAt < resetAfterMs || trialInFlight)
          throw new CircuitOpenError(info.adapterId);
        trialInFlight = true;
        isTrial = true;
      }
      try {
        const result = await call();
        failures = 0;
        openedAt = null;
        return result;
      } catch (error) {
        failures++;
        if (isTrial || failures >= failureThreshold) openedAt = now();
        throw error;
      } finally {
        if (isTrial) trialInFlight = false;
      }
    });
  };
}

export interface CallMetric extends DecoratorInfo {
  readonly method: string;
  readonly durationMs: number;
  readonly ok: boolean;
  readonly error?: string;
}

/** Reports the duration and outcome of every async call. */
export function withMetrics(record: (metric: CallMetric) => void): AdapterDecorator {
  return (instance, info) =>
    wrapAsyncMethods(instance, async (call, method) => {
      const start = performance.now();
      try {
        const result = await call();
        record({ ...info, method, durationMs: performance.now() - start, ok: true });
        return result;
      } catch (error) {
        const name = error instanceof Error ? error.name : 'unknown';
        record({ ...info, method, durationMs: performance.now() - start, ok: false, error: name });
        throw error;
      }
    });
}

/**
 * The standard stack, innermost first: a timeout per attempt, retries, then a breaker
 * that counts calls which failed after all retries, then metrics around everything.
 */
export function defaultDecorators(
  options: {
    timeoutMs?: number;
    retry?: RetryOptions;
    breaker?: CircuitBreakerOptions;
    metrics?: (metric: CallMetric) => void;
  } = {},
): AdapterDecorator[] {
  const stack: AdapterDecorator[] = [
    withTimeout(options.timeoutMs ?? 10_000),
    withRetry(options.retry),
    withCircuitBreaker(options.breaker),
  ];
  if (options.metrics) stack.push(withMetrics(options.metrics));
  return stack;
}
