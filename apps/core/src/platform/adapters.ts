import {
  AdapterRegistry,
  AdapterResolver,
  type Binding,
  type BindingInput,
  type ConfigSource,
  defaultDecorators,
  envConfigSource,
  layeredConfigSource,
  NoBindingError,
  type Plugin,
  type PortToken,
  staticConfigSource,
} from '@friday/adapter-kit';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { OutboxService } from './outbox.service.js';
import { PrismaService } from './prisma.service.js';

/** What the composition root hands the platform: installed plugins and default bindings. */
export interface Composition {
  readonly plugins: readonly Plugin[];
  readonly defaults: Readonly<Record<string, readonly BindingInput[]>>;
  /** Optional per-tenant default bindings (e.g., host-local desktop/terminal scoped to the host owner tenant). */
  readonly tenantDefaults?: Readonly<
    Record<string, Readonly<Record<string, readonly BindingInput[]>>>
  >;
  /** Overrides process.env for adapter settings (tests). */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** Decorators for every adapter. Defaults to timeout + retry + breaker. */
  readonly decorators?: Parameters<typeof defaultDecorators>[0] | false;
}
export const COMPOSITION = Symbol('COMPOSITION');

/** Bindings from the adapter_binding table: system rows (tenant_id NULL) or one tenant's rows. */
function dbConfigSource(prisma: PrismaService, layer: 'system' | 'tenant'): ConfigSource {
  return {
    async bindingsFor(port, scope) {
      if (layer === 'tenant' && scope.tenantId === null) return [];
      const rows = await prisma.client.adapterBinding.findMany({
        where: { port, tenantId: layer === 'system' ? null : scope.tenantId },
        orderBy: { priority: 'asc' },
      });
      return rows.map(
        (r): Binding => ({
          adapterId: r.adapterId,
          config: r.config,
          priority: r.priority,
          enabled: r.enabled,
        }),
      );
    },
  };
}

/**
 * Access to ports for core modules. The only place core touches the adapter registry;
 * modules ask for a port, never a vendor (Principle 1).
 */
@Injectable()
export class Ports implements OnModuleInit {
  readonly registry = new AdapterRegistry();
  readonly resolver: AdapterResolver;
  readonly #log = new Logger('Ports');

  constructor(
    @Inject(COMPOSITION) composition: Composition,
    prisma: PrismaService,
    private readonly outbox: OutboxService,
  ) {
    for (const plugin of composition.plugins) this.registry.use(plugin);
    const config = layeredConfigSource([
      staticConfigSource({
        system: composition.defaults,
        ...(composition.tenantDefaults ? { tenants: composition.tenantDefaults } : {}),
      }),
      envConfigSource(composition.env ?? process.env),
      dbConfigSource(prisma, 'system'),
      dbConfigSource(prisma, 'tenant'),
    ]);
    this.resolver = new AdapterResolver({
      registry: this.registry,
      config,
      decorators:
        composition.decorators === false ? [] : defaultDecorators(composition.decorators ?? {}),
      logger: {
        debug: (m, d) => this.#log.debug(`${m} ${JSON.stringify(d ?? {})}`),
        info: (m, d) => this.#log.log(`${m} ${JSON.stringify(d ?? {})}`),
        warn: (m, d) => this.#log.warn(`${m} ${JSON.stringify(d ?? {})}`),
        error: (m, d) => this.#log.error(`${m} ${JSON.stringify(d ?? {})}`),
      },
    });
  }

  onModuleInit(): void {
    this.outbox.subscribe('AdapterBindingChanged', (e) => this.resolver.invalidate(e.tenantId));
  }

  get<T extends object>(port: PortToken<T>, tenantId: string | null = null): Promise<T> {
    return this.resolver.resolve(port, { tenantId });
  }

  /** The port, or null when nothing is bound to it (an optional capability like push). */
  async optional<T extends object>(
    port: PortToken<T>,
    tenantId: string | null = null,
  ): Promise<T | null> {
    try {
      return await this.get(port, tenantId);
    } catch (error) {
      if (error instanceof NoBindingError) return null;
      throw error;
    }
  }
}
