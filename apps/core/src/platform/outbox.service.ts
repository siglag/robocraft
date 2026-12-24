import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { APP_CONFIG, AppConfig } from './config.js';
import { type DomainEvent, type DomainEventType, type EventOf } from './events.js';
import { PrismaService } from './prisma.service.js';

type Handler<K extends DomainEventType> = (event: EventOf<K>) => Promise<void>;

/**
 * Transactional outbox (Observer/Outbox in README §3). `publish()` writes the event in the caller's
 * transaction; the dispatcher delivers it to in-process subscribers after commit.
 * Delivery is at-least-once, so handlers must be idempotent.
 */
@Injectable()
export class OutboxService implements OnApplicationBootstrap, OnModuleDestroy {
  readonly #log = new Logger('Outbox');
  readonly #handlers = new Map<DomainEventType, Handler<DomainEventType>[]>();
  #timer: NodeJS.Timeout | undefined;
  #stopped = false;
  #draining: Promise<number> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async publish(event: DomainEvent): Promise<void> {
    await this.prisma.db.outboxEvent.create({
      data: {
        tenantId: 'tenantId' in event ? event.tenantId : null,
        type: event.type,
        payload: event,
      },
    });
  }

  subscribe<K extends DomainEventType>(type: K, handler: Handler<K>): void {
    const list = this.#handlers.get(type) ?? [];
    list.push(handler as unknown as Handler<DomainEventType>);
    this.#handlers.set(type, list);
  }

  onApplicationBootstrap(): void {
    if (!this.config.RUN_WORKERS) return;
    this.#stopped = false;
    const tick = async () => {
      if (this.#stopped) return;
      try {
        await this.drain();
      } catch (error) {
        this.#log.error(`outbox drain failed: ${String(error)}`);
      }
      if (!this.#stopped) this.#timer = setTimeout(tick, 250);
    };
    this.#timer = setTimeout(tick, 250);
  }

  onModuleDestroy(): void {
    this.#stopped = true;
    clearTimeout(this.#timer);
  }

  /** Delivers every unpublished event, including ones handlers publish, until none are left. */
  async drain(): Promise<number> {
    if (this.#draining) return this.#draining;
    this.#draining = (async () => {
      let total = 0;
      for (let round = 0; round < 50; round++) {
        const n = await this.#deliverBatch();
        total += n;
        if (n === 0) break;
      }
      return total;
    })().finally(() => {
      this.#draining = null;
    });
    return this.#draining;
  }

  async #deliverBatch(): Promise<number> {
    // Claim a batch with a 60 s lease in one statement. SKIP LOCKED lets several core
    // instances share the outbox; an instance that dies mid-batch loses its lease.
    const rows = await this.prisma.client.$queryRaw<
      { id: bigint; type: string; payload: DomainEvent }[]
    >`
      UPDATE outbox_event SET claimed_at = now(), attempts = attempts + 1
      WHERE id IN (
        SELECT id FROM outbox_event
        WHERE published_at IS NULL AND attempts < 10
          AND (claimed_at IS NULL OR claimed_at < now() - interval '60 seconds')
        ORDER BY id LIMIT 50 FOR UPDATE SKIP LOCKED)
      RETURNING id, type, payload`;
    rows.sort((a, b) => (a.id < b.id ? -1 : 1));
    for (const row of rows) {
      try {
        for (const handler of this.#handlers.get(row.type as DomainEventType) ?? [])
          await handler(row.payload);
        await this.prisma.client.outboxEvent.update({
          where: { id: row.id },
          data: { publishedAt: new Date() },
        });
      } catch (error) {
        // Left claimed: retried when the lease runs out.
        this.#log.warn(`handler for ${row.type} #${row.id} failed: ${String(error)}`);
        await this.prisma.client.outboxEvent.update({
          where: { id: row.id },
          data: { lastError: String(error).slice(0, 1000) },
        });
      }
    }
    return rows.length;
  }
}
