import type { AdapterFactory, Health } from './adapter.js';
import { type Binding, type ConfigSource, type Scope, SYSTEM_SCOPE } from './config.js';
import type { AdapterDecorator } from './decorators.js';
import { ConfigValidationError, NoBindingError } from './errors.js';
import { fallbackOf } from './fallback.js';
import { type Logger, silentLogger } from './logger.js';
import type { PortToken } from './port.js';
import type { AdapterRegistry } from './registry.js';

export interface ResolverOptions {
  readonly registry: AdapterRegistry;
  readonly config: ConfigSource;
  /** Applied in order: the first is innermost. See `defaultDecorators()`. */
  readonly decorators?: readonly AdapterDecorator[];
  readonly logger?: Logger;
}

interface Built {
  readonly adapterId: string;
  readonly factory: AdapterFactory<object>;
  readonly raw: object;
}

interface Entry {
  readonly port: object;
  readonly members: readonly Built[];
}

export interface AdapterHealth {
  readonly adapterId: string;
  readonly health: Health | { readonly status: 'unknown' };
}

/**
 * Picks, builds, decorates and caches the adapter for a (port, tenant) pair (adapters.md §5).
 * Several enabled bindings become a fallback chain ordered by priority.
 */
export class AdapterResolver {
  readonly #registry: AdapterRegistry;
  readonly #config: ConfigSource;
  readonly #decorators: readonly AdapterDecorator[];
  readonly #logger: Logger;
  readonly #cache = new Map<string, Promise<Entry>>();

  constructor(options: ResolverOptions) {
    this.#registry = options.registry;
    this.#config = options.config;
    this.#decorators = options.decorators ?? [];
    this.#logger = options.logger ?? silentLogger;
  }

  async resolve<T extends object>(port: PortToken<T>, scope: Scope = SYSTEM_SCOPE): Promise<T> {
    return (await this.#entry(port, scope)).port as T;
  }

  /** Health of every adapter behind a port, for /health and the settings UI. */
  async health(port: PortToken<object>, scope: Scope = SYSTEM_SCOPE): Promise<AdapterHealth[]> {
    const entry = await this.#entry(port, scope);
    return Promise.all(
      entry.members.map(async ({ adapterId, factory, raw }) => {
        if (!factory.healthCheck) return { adapterId, health: { status: 'unknown' as const } };
        try {
          return { adapterId, health: await factory.healthCheck(raw) };
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error);
          return { adapterId, health: { status: 'down' as const, reason } };
        }
      }),
    );
  }

  /**
   * Checks a binding without building anything. Used to reject a bad save in the settings UI.
   * Throws UnknownAdapterError or ConfigValidationError.
   */
  async validate(
    port: PortToken<object>,
    binding: Pick<Binding, 'adapterId' | 'config'>,
  ): Promise<unknown> {
    const factory = this.#registry.get(port, binding.adapterId);
    return validateConfig(factory, binding.config);
  }

  /** Resolves every port at system scope, so bad config fails at boot instead of on first use. */
  async preflight(ports: readonly PortToken<object>[]): Promise<void> {
    const results = await Promise.allSettled(ports.map((p) => this.resolve(p)));
    const errors = results.flatMap((r) => (r.status === 'rejected' ? [r.reason] : []));
    if (errors.length > 0)
      throw new AggregateError(errors, `Adapter preflight failed for ${errors.length} port(s)`);
  }

  /**
   * Drops cached adapters after an AdapterBindingChanged event. A tenant id clears that tenant;
   * null clears everything, because every tenant may inherit the system binding.
   */
  async invalidate(tenantId: string | null): Promise<void> {
    const keys = [...this.#cache.keys()].filter(
      (k) => tenantId === null || k.endsWith(`\u0000${tenantId}`),
    );
    const entries = keys.map((k) => {
      const entry = this.#cache.get(k);
      this.#cache.delete(k);
      return entry;
    });
    for (const settled of await Promise.allSettled(entries)) {
      if (settled.status !== 'fulfilled' || !settled.value) continue;
      for (const { factory, raw, adapterId } of settled.value.members) {
        try {
          await factory.dispose?.(raw);
        } catch (error) {
          this.#logger.warn('adapter dispose failed', { adapterId, error: String(error) });
        }
      }
    }
  }

  #entry(port: PortToken<object>, scope: Scope): Promise<Entry> {
    const key = `${port.id}\u0000${scope.tenantId ?? ''}`;
    let entry = this.#cache.get(key);
    if (!entry) {
      entry = this.#build(port, scope);
      // A failed build isn't cached, so fixing the config fixes the next call.
      entry.catch(() => {
        if (this.#cache.get(key) === entry) this.#cache.delete(key);
      });
      this.#cache.set(key, entry);
    }
    return entry;
  }

  async #build(port: PortToken<object>, scope: Scope): Promise<Entry> {
    const bindings = (await this.#config.bindingsFor(port.id, scope))
      .filter((b) => b.enabled)
      .toSorted((a, b) => a.priority - b.priority);
    if (bindings.length === 0) throw new NoBindingError(port.id, scope.tenantId);

    const members: Built[] = [];
    try {
      for (const binding of bindings) {
        const factory = this.#registry.get(port, binding.adapterId);
        const config = await validateConfig(factory, binding.config);
        const raw = await factory.create(config, {
          logger: this.#logger,
          tenantId: scope.tenantId,
          resolve: (other) => {
            if (other.id === port.id)
              throw new Error(`Adapter ${port.id}/${binding.adapterId} can't resolve its own port`);
            return this.resolve(other, scope);
          },
        });
        members.push({ adapterId: binding.adapterId, factory, raw });
      }
    } catch (error) {
      for (const { factory, raw, adapterId } of members) {
        try {
          await factory.dispose?.(raw);
        } catch (disposeError) {
          this.#logger.warn('adapter dispose failed', { adapterId, error: String(disposeError) });
        }
      }
      throw error;
    }

    const decorated = members.map(({ adapterId, factory, raw }) => ({
      adapterId,
      instance: (factory.decorate === false ? [] : this.#decorators).reduce(
        (inst, decorate) => decorate(inst, { port: port.id, adapterId, tenantId: scope.tenantId }),
        raw,
      ),
    }));
    const composite = fallbackOf(decorated, ({ method, failed, next, error }) =>
      this.#logger.warn('adapter fallback', {
        port: port.id,
        method,
        failed,
        next,
        error: String(error),
      }),
    );
    return { port: composite, members };
  }
}

async function validateConfig(factory: AdapterFactory<object>, config: unknown): Promise<unknown> {
  const result = await factory.configSchema['~standard'].validate(config);
  if (result.issues) throw new ConfigValidationError(factory.port.id, factory.id, result.issues);
  return result.value;
}
