import {
  defineAdapter,
  definePlugin,
  type Job,
  QueuePort,
  type SendOptions,
  secret,
} from '@friday/adapter-kit';
import { PgBoss } from 'pg-boss';
import { z } from 'zod';

const config = z.object({
  connectionString: secret(),
  /** Postgres schema for pg-boss's tables, so they don't mix with Friday's. */
  schema: z.string().default('pgboss'),
  pollingIntervalSeconds: z.coerce.number().min(0.5).default(1),
});
type Config = z.infer<typeof config>;

/** QueuePort on pg-boss: durable jobs and cron schedules inside Postgres (ADR-0006). */
export class PgBossQueue implements QueuePort {
  readonly #boss: PgBoss;
  readonly #queues = new Set<string>();
  readonly #pollingIntervalSeconds: number;
  #started: Promise<unknown> | null = null;

  constructor(cfg: Config) {
    this.#boss = new PgBoss({ connectionString: cfg.connectionString, schema: cfg.schema });
    this.#pollingIntervalSeconds = cfg.pollingIntervalSeconds;
    this.#boss.on('error', (error) => console.error('[pg-boss]', error));
  }

  async send<T>(queue: string, data: T, options: SendOptions = {}): Promise<string | null> {
    await this.#ready(queue);
    if (options.singletonKey) {
      // Standard queues don't enforce singleton keys, so check for a waiting job first.
      const waiting = await this.#boss.findJobs(queue, {
        key: options.singletonKey,
        queued: true,
        limit: 1,
      });
      if (waiting.length > 0) return null;
    }
    return this.#boss.send(queue, (data ?? {}) as object, {
      ...(options.delaySeconds ? { startAfter: options.delaySeconds } : {}),
      ...(options.singletonKey ? { singletonKey: options.singletonKey } : {}),
      retryLimit: 3,
      retryDelay: 5,
      retryBackoff: true,
    });
  }

  async work<T>(queue: string, handler: (job: Job<T>) => Promise<void>): Promise<void> {
    await this.#ready(queue);
    await this.#boss.work<T>(
      queue,
      { pollingIntervalSeconds: this.#pollingIntervalSeconds, batchSize: 1 },
      async (jobs) => {
        for (const job of jobs) await handler({ id: job.id, queue, data: job.data });
      },
    );
  }

  async schedule(
    queue: string,
    key: string,
    cron: string,
    data: unknown,
    options: { tz?: string } = {},
  ): Promise<void> {
    await this.#ready(queue);
    await this.#boss.schedule(queue, cron, (data ?? {}) as object, {
      key,
      ...(options.tz ? { tz: options.tz } : {}),
    });
  }

  async unschedule(queue: string, key: string): Promise<void> {
    await this.#ready(queue);
    await this.#boss.unschedule(queue, key);
  }

  async stop(): Promise<void> {
    if (this.#started) await this.#boss.stop({ graceful: true, timeout: 10_000 });
  }

  async #ready(queue: string): Promise<void> {
    this.#started ??= this.#boss.start().catch((error: unknown) => {
      this.#started = null;
      throw error;
    });
    await this.#started;
    if (!this.#queues.has(queue)) {
      await this.#boss.createQueue(queue).catch((e: unknown) => {
        if (!String(e).includes('already exists')) throw e;
      });
      this.#queues.add(queue);
    }
  }
}

export default definePlugin({
  id: 'queue-pgboss',
  version: '0.1.0',
  factories: [
    defineAdapter({
      port: QueuePort,
      id: 'pg-boss',
      configSchema: config,
      create: (cfg) => new PgBossQueue(cfg),
      dispose: (q) => q.stop(),
    }),
  ],
});
