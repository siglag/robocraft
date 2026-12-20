import { defineTool } from '@friday/adapter-kit';
import type { ConnectionDto, ConnectionInput } from '@friday/contracts';
import { Inject, Injectable, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import type { Connection } from '../../generated/prisma/client.js';
import { ContextContributors, ToolCatalog } from '../../platform/agent-extensions.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { PrismaService } from '../../platform/prisma.service.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { AuditService } from '../audit/audit.service.js';
import { seal, unseal, vaultKey } from '../vault/vault.crypto.js';
import { type ApiReply, buildUrl, pairedKey, readReply } from './request.js';

const dto = (r: Connection): ConnectionDto => ({
  id: r.id,
  name: r.name,
  baseUrl: r.baseUrl,
  via: r.via === 'manual' ? 'manual' : 'pairing',
  lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
  createdAt: r.createdAt.toISOString(),
});

const name = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,39}$/, 'lowercase letters, numbers and dashes');
const path = z.string().min(1).max(500).describe('Starts with "/", e.g. /v1/products');
const query = z
  .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
  .optional()
  .describe('Query string values');
const reply = z.object({
  status: z.number(),
  ok: z.boolean(),
  body: z.unknown(),
  truncated: z.boolean(),
});

/**
 * Other systems Friday uses through their API. Friday pairs with a system using a one-time code
 * the owner reads off it (or the owner pastes a key); the key is sealed here and added to each
 * request, so the model never sees it. What each system's API offers comes from a skill.
 */
@Injectable()
export class ConnectionsService implements OnModuleInit {
  #key: Buffer | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContext,
    private readonly tools: ToolCatalog,
    private readonly contributors: ContextContributors,
    private readonly audit: AuditService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  get #k(): Buffer {
    this.#key ??= vaultKey(process.env, this.config.NODE_ENV === 'production');
    return this.#key;
  }

  onModuleInit(): void {
    this.#registerTools();
    this.contributors.register(13, async () => {
      const all = await this.list();
      if (!all.length) return null;
      return {
        title: 'Connected systems',
        lines: [
          'Systems you can use through their API with api.get, api.send and api.pay (a skill says what each one offers):',
          ...all.map((c) => `${c.name}: ${c.baseUrl}`),
        ],
      };
    });
  }

  async list(): Promise<ConnectionDto[]> {
    const rows = await this.prisma.db.connection.findMany({
      where: { tenantId: this.tenant.tenantId },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(dto);
  }

  async add(input: ConnectionInput): Promise<ConnectionDto> {
    return this.#store(input.name, input.baseUrl, input.token, 'manual');
  }

  async remove(id: string): Promise<void> {
    const { count } = await this.prisma.db.connection.deleteMany({
      where: { id, tenantId: this.tenant.tenantId },
    });
    if (!count) throw new NotFoundException('No such connection');
    await this.audit.record('connection.removed', { connectionId: id });
  }

  async #store(
    connName: string,
    baseUrl: string,
    token: string,
    via: 'pairing' | 'manual',
  ): Promise<ConnectionDto> {
    const tenantId = this.tenant.tenantId;
    const clean = baseUrl.replace(/\/+$/, '');
    const sealed = seal(this.#k, token);
    const row = await this.prisma.db.connection.upsert({
      where: { tenantId_name: { tenantId, name: connName } },
      create: { tenantId, name: connName, baseUrl: clean, via, sealed },
      update: { baseUrl: clean, via, sealed, lastUsedAt: null },
    });
    await this.audit.record('connection.saved', { connectionId: row.id, name: connName, via });
    return dto(row);
  }

  async #open(connName: string): Promise<{ row: Connection; token: string }> {
    const row = await this.prisma.db.connection.findFirst({
      where: { tenantId: this.tenant.tenantId, name: connName.trim().toLowerCase() },
    });
    if (!row)
      throw new Error(
        `Nothing is connected as "${connName}". Pair with it first (connections.pair), or ask the owner to add it in Settings → Connections.`,
      );
    return { row, token: unseal(this.#k, row.sealed) };
  }

  /** One request to a connected system, with its key added. */
  async request(
    connName: string,
    method: string,
    reqPath: string,
    opts: { query?: Record<string, string | number | boolean>; body?: unknown },
    signal?: AbortSignal,
  ): Promise<ApiReply> {
    const { row, token } = await this.#open(connName);
    const url = buildUrl(row.baseUrl, reqPath, opts.query);
    const res = await fetch(url, {
      method,
      redirect: 'manual',
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        'User-Agent': 'Friday',
        ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(20_000)])
        : AbortSignal.timeout(20_000),
    });
    await this.prisma.db.connection.update({
      where: { id: row.id },
      data: { lastUsedAt: new Date() },
    });
    return readReply(res);
  }

  #registerTools(): void {
    this.tools.register(
      defineTool({
        id: 'connections.list',
        description: 'List the systems you are connected to through their API.',
        risk: 'T0_READ',
        latency: 'fast',
        input: z.object({}),
        output: z.object({
          connections: z.array(
            z.object({ name: z.string(), baseUrl: z.string(), lastUsedAt: z.string().nullable() }),
          ),
        }),
        run: async () => ({
          connections: (await this.list()).map(({ name: n, baseUrl, lastUsedAt }) => ({
            name: n,
            baseUrl,
            lastUsedAt,
          })),
        }),
      }),
    );

    this.tools.register(
      defineTool({
        id: 'connections.pair',
        description:
          "Connect to another system's API with a one-time pairing code the owner reads off that system. Sends the code to the pairing address, keeps the key it returns (you never see it), then checks the connection. A skill for the system says which addresses to use. Pairing again with the same name replaces the old key.",
        risk: 'T1_REVERSIBLE',
        latency: 'fast',
        ownerOnly: true,
        input: z.object({
          name: name.describe('What to call this connection, e.g. "till"'),
          baseUrl: z.url({ protocol: /^https?$/ }).describe('The API address, without a path'),
          pairPath: path.describe('Where to send the code, e.g. /v1/integrations/pair'),
          code: z.string().trim().min(4).max(64),
          verifyPath: path
            .optional()
            .describe('A read-only address to check the key, e.g. /v1/whoami'),
        }),
        output: z.object({
          name: z.string(),
          baseUrl: z.string(),
          verified: z.boolean(),
          details: z.unknown(),
        }),
        run: async ({ name: connName, baseUrl, pairPath, code, verifyPath }, ctx) => {
          const res = await fetch(buildUrl(baseUrl, pairPath), {
            method: 'POST',
            redirect: 'manual',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              'User-Agent': 'Friday',
            },
            body: JSON.stringify({ code, client: 'Friday' }),
            signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(15_000)]),
          });
          const answer = await readReply(res);
          const token = answer.ok ? pairedKey(answer.body) : null;
          if (!token)
            throw new Error(
              `Pairing failed (${answer.status}): ${JSON.stringify(answer.body).slice(0, 300)}. The code may be wrong or expired: ask the owner for a new one.`,
            );
          await this.#store(connName, baseUrl, token, 'pairing');
          if (!verifyPath) return { name: connName, baseUrl, verified: false, details: null };
          const check = await this.request(connName, 'GET', verifyPath, {}, ctx.signal);
          return { name: connName, baseUrl, verified: check.ok, details: check.body };
        },
        describe: async ({ name: connName, baseUrl }) => `Connect to ${baseUrl} as "${connName}"`,
      }),
    );

    this.tools.register(
      defineTool({
        id: 'api.get',
        description:
          "Read from a connected system's API (GET). Give the connection's name and the path a skill told you about.",
        risk: 'T0_READ',
        latency: 'fast',
        input: z.object({ connection: name, path, query }),
        output: reply,
        run: ({ connection, path: p, query: q }, ctx) =>
          this.request(connection, 'GET', p, q ? { query: q } : {}, ctx.signal),
      }),
    );

    const send = z.object({
      connection: name,
      method: z.enum(['POST', 'PUT', 'PATCH', 'DELETE']),
      path,
      query,
      body: z.unknown().optional().describe('JSON body'),
      summary: z
        .string()
        .min(3)
        .max(200)
        .describe('One plain sentence for the owner: what this changes'),
    });

    this.tools.register(
      defineTool({
        id: 'api.send',
        description:
          'Change something in a connected system through its API (POST, PUT, PATCH or DELETE), as its skill describes. Not for paying anyone or moving money out: use api.pay for that.',
        risk: 'T1_REVERSIBLE',
        latency: 'fast',
        input: send,
        output: reply,
        run: ({ connection, method, path: p, query: q, body }, ctx) =>
          this.request(connection, method, p, { ...(q ? { query: q } : {}), body }, ctx.signal),
        describe: async ({ connection, summary }) => `${summary} (${connection})`,
      }),
    );

    this.tools.register(
      defineTool({
        id: 'api.pay',
        description:
          'Pay someone or move money out through a connected system (a salary, a refund, a supplier payment), as its skill describes. Give the exact amount and currency; the owner rules on spending apply.',
        risk: 'T2_FINANCIAL',
        latency: 'fast',
        input: send.extend({
          amount: z.number().positive(),
          currency: z.string().length(3),
        }),
        output: reply,
        spend: async ({ amount, currency }) => ({ amount, currency: currency.toUpperCase() }),
        run: ({ connection, method, path: p, query: q, body }, ctx) =>
          this.request(connection, method, p, { ...(q ? { query: q } : {}), body }, ctx.signal),
        describe: async ({ connection, summary, amount, currency }) =>
          `${summary}: ${amount} ${currency.toUpperCase()} (${connection})`,
      }),
    );
  }
}
