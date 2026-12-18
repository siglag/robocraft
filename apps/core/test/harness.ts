import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ServerToClient } from '@friday/contracts';
import supplierDemo from '@friday/plugin-supplier-demo';
import { createFakes, type LlmScript } from '@friday/test-kit';
import type { INestApplication } from '@nestjs/common';
import pg from 'pg';
import WebSocket from 'ws';
import { createApp } from '../src/bootstrap.js';
import { loadConfig } from '../src/platform/config.js';
import { OutboxService } from '../src/platform/outbox.service.js';
import { PrismaService } from '../src/platform/prisma.service.js';

const ADMIN_URL =
  process.env.TEST_DATABASE_URL ?? 'postgresql://friday:friday@localhost:54329/friday';

/** A fresh database per test file, migrated with the real migrations. */
async function createDatabase(): Promise<{ url: string; drop: () => Promise<void> }> {
  const name = `friday_test_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
  const admin = new pg.Client({ connectionString: ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  const url = new URL(ADMIN_URL);
  url.pathname = `/${name}`;
  execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
    cwd: new URL('..', import.meta.url).pathname,
    env: { ...process.env, DATABASE_URL: url.toString() },
    stdio: 'pipe',
  });
  return {
    url: url.toString(),
    drop: async () => {
      const c = new pg.Client({ connectionString: ADMIN_URL });
      await c.connect();
      await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      await c.end();
    },
  };
}

export interface Harness {
  readonly app: INestApplication;
  readonly fakes: ReturnType<typeof createFakes>;
  readonly prisma: PrismaService;
  readonly baseUrl: string;
  /** Runs outbox events and due jobs until nothing is left. */
  settle(): Promise<void>;
  http<T = unknown>(token: string, method: string, path: string, body?: unknown): Promise<T>;
  /** A client socket that records every event it receives. */
  connect(path: '/ws' | '/brain', token: string): Promise<Client>;
  close(): Promise<void>;
}

export interface Client {
  readonly events: unknown[];
  send(message: unknown): void;
  /** Resolves with the first event (past or future) matching the predicate. */
  next<T = ServerToClient>(predicate: (e: T) => boolean, timeoutMs?: number): Promise<T>;
  close(): void;
}

export async function startHarness(llmScript: LlmScript): Promise<Harness> {
  const db = await createDatabase();
  const fakes = createFakes({ llmScript });
  const config = loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: db.url,
    RUN_WORKERS: 'false',
    ESCALATION_PUSH_AFTER_S: '0',
    ESCALATION_RING_AFTER_S: '60',
    RING_TIMEOUT_S: '30',
    // A dot-folder, like the real ~/.friday/files.
    FILES_DIR: join(mkdtempSync(join(tmpdir(), 'friday-files-')), '.friday'),
  });
  const app = await createApp(config, {
    plugins: [fakes.plugin, supplierDemo],
    defaults: { ...fakes.bindings, supplier: [{ adapterId: 'demo' }] },
    env: {},
    decorators: false,
  });
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;
  const outbox = app.get(OutboxService);
  const sockets = new Set<WebSocket>();

  const harness: Harness = {
    app,
    fakes,
    prisma: app.get(PrismaService),
    baseUrl,
    async settle() {
      for (let i = 0; i < 50; i++) {
        const ran = (await outbox.drain()) + (await fakes.queue.runDue());
        if (ran === 0) return;
      }
      throw new Error('settle(): still busy after 50 rounds');
    },
    async http(token, method, path, body) {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text}`);
      return (text ? JSON.parse(text) : undefined) as never;
    },
    async connect(path, token) {
      const ws = new WebSocket(
        `${baseUrl.replace('http', 'ws')}${path}?token=${encodeURIComponent(token)}`,
      );
      sockets.add(ws);
      ws.on('close', () => sockets.delete(ws));
      const events: unknown[] = [];
      const waiters: { pred: (e: unknown) => boolean; resolve: (e: unknown) => void }[] = [];
      ws.on('message', (raw) => {
        const e = JSON.parse(String(raw));
        events.push(e);
        for (const w of [...waiters]) {
          if (w.pred(e)) {
            waiters.splice(waiters.indexOf(w), 1);
            w.resolve(e);
          }
        }
      });
      await new Promise<void>((resolve, reject) => {
        ws.once('open', () => resolve());
        ws.once('error', reject);
      });
      return {
        events,
        send: (m) => ws.send(JSON.stringify(m)),
        next: (pred, timeoutMs = 5000) => {
          const found = events.find((e) => pred(e as never));
          if (found) return Promise.resolve(found as never);
          return new Promise((resolve, reject) => {
            const timer = setTimeout(
              () =>
                reject(
                  new Error(
                    `timed out; got ${JSON.stringify(events.map((e) => (e as { type: string }).type))}`,
                  ),
                ),
              timeoutMs,
            );
            waiters.push({
              pred: pred as (e: unknown) => boolean,
              resolve: (e) => {
                clearTimeout(timer);
                resolve(e as never);
              },
            });
          });
        },
        close: () => ws.close(),
      };
    },
    async close() {
      // Let socket close handlers (call hang-ups) finish before the database goes away.
      for (const ws of sockets) ws.close();
      await new Promise((r) => setTimeout(r, 200));
      await app.close();
      await db.drop();
    },
  };
  return harness;
}

/** Text of the last message in a request, for scripting the fake model. */
export const lastText = (messages: readonly { role: string; text?: string }[]): string =>
  messages.at(-1)?.text ?? '';

/** Sample stock, as an owner would enter it on the Stock screen. Neutral on purpose: Friday serves any business. */
export const TEST_STOCK = [
  {
    sku: 'shipping-boxes',
    name: 'Shipping boxes (pack of 10)',
    unit: 'pack',
    onHand: 4,
    reorderPoint: 15,
    targetLevel: 44,
    supplier: 'Acme Supplies',
    unitCost: 16,
    deliveryDays: 1,
  },
  {
    sku: 'printer-paper',
    name: 'Printer paper',
    unit: 'ream',
    onHand: 30,
    reorderPoint: 20,
    targetLevel: 40,
    supplier: 'Acme Supplies',
    unitCost: 7.5,
    deliveryDays: 2,
  },
];
