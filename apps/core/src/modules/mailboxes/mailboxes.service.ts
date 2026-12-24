import { createHmac, timingSafeEqual } from 'node:crypto';
import { defineTool, GmailPort } from '@friday/adapter-kit';
import {
  type MailboxDto,
  type MailboxesDto,
  MailboxInput,
  type MailboxPatch,
} from '@friday/contracts';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import { Ports } from '../../platform/adapters.js';
import { ContextContributors, OwnAddresses, ToolCatalog } from '../../platform/agent-extensions.js';
import { APP_CONFIG, type AppConfig } from '../../platform/config.js';
import { iso } from '../../platform/http.js';
import { PrismaService } from '../../platform/prisma.service.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { AuditService } from '../audit/audit.service.js';
import { seal, unseal, vaultKey } from '../vault/vault.crypto.js';

/** Where Google sends the owner back after signing in. */
export const CALLBACK_PATH = '/mailboxes/oauth/callback';
const STATE_TTL_MS = 15 * 60_000;

interface Row {
  id: string;
  tenantId: string;
  address: string;
  purpose: string;
  sealedToken: string | null;
  lastError: string | null;
  connectedAt: Date | null;
  createdAt: Date;
}

const toDto = (r: Row): MailboxDto => ({
  id: r.id,
  address: r.address,
  purpose: r.purpose,
  status: r.sealedToken ? 'connected' : r.connectedAt ? 'reconnect' : 'browser',
  lastError: r.lastError,
  connectedAt: r.connectedAt ? iso(r.connectedAt) : null,
  createdAt: iso(r.createdAt),
});

/** Picks the mailbox Friday named: by address, then by words of its purpose. */
export function pickMailbox<T extends { address: string; purpose: string }>(
  all: readonly T[],
  wanted: string | undefined,
): T {
  if (all.length === 0)
    throw new Error('No mailboxes are set up. The owner adds them in Settings.');
  const w = wanted?.trim().toLowerCase();
  if (!w) {
    if (all.length === 1) return all[0] as T;
    throw new Error(
      `Say which mailbox: ${all.map((m) => `${m.address} (${m.purpose})`).join('; ')}`,
    );
  }
  const exact = all.find((m) => m.address.toLowerCase() === w);
  if (exact) return exact;
  const words = w.split(/\W+/).filter((x) => x.length > 2);
  const scored = all
    .map((m) => ({
      m,
      score: words.filter((x) => `${m.address} ${m.purpose}`.toLowerCase().includes(x)).length,
    }))
    .sort((a, b) => b.score - a.score);
  if (scored[0] && scored[0].score > 0 && scored[0].score !== scored[1]?.score) return scored[0].m;
  throw new Error(
    `No single mailbox matches "${wanted}". Mailboxes: ${all.map((m) => `${m.address} (${m.purpose})`).join('; ')}`,
  );
}

/**
 * The owner's email addresses, each for a purpose. Connected Gmail addresses go through Google's
 * Gmail MCP server (GmailPort); the rest through Gmail in Friday's browser (email.* tools).
 */
@Injectable()
export class MailboxesService implements OnModuleInit {
  #key: Buffer | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContext,
    private readonly audit: AuditService,
    private readonly ports: Ports,
    private readonly tools: ToolCatalog,
    private readonly contributors: ContextContributors,
    private readonly own: OwnAddresses,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  onModuleInit(): void {
    this.#registerTools();
    this.contributors.register(30, () => this.#context());
    this.own.register(async (tenantId) => {
      const rows = await this.prisma.db.mailbox.findMany({
        where: { tenantId },
        select: { address: true },
      });
      return rows.map((r) => r.address);
    });
  }

  get #k(): Buffer {
    this.#key ??= vaultKey(process.env, this.config.NODE_ENV === 'production');
    return this.#key;
  }

  async #rows(): Promise<Row[]> {
    return this.prisma.db.mailbox.findMany({
      where: { tenantId: this.tenant.tenantId },
      orderBy: { createdAt: 'asc' },
    });
  }

  async #gmail(): Promise<GmailPort | null> {
    return this.ports.optional(GmailPort, this.tenant.tenantId).catch(() => null);
  }

  #redirectUri(): string | null {
    return this.config.PUBLIC_URL
      ? `${this.config.PUBLIC_URL.replace(/\/$/, '')}${CALLBACK_PATH}`
      : null;
  }

  async list(): Promise<MailboxesDto> {
    return {
      mailboxes: (await this.#rows()).map(toDto),
      canConnect: (await this.#gmail()) !== null && this.#redirectUri() !== null,
    };
  }

  async add(input: MailboxInput, actor: string): Promise<MailboxDto> {
    const { address, purpose } = MailboxInput.parse(input);
    const exists = await this.prisma.db.mailbox.findFirst({
      where: { tenantId: this.tenant.tenantId, address },
    });
    if (exists) throw new ConflictException(`${address} is already in your mailboxes`);
    const row = await this.prisma.db.mailbox.create({
      data: { tenantId: this.tenant.tenantId, address, purpose },
    });
    await this.audit.record('mailbox.added', { address, purpose }, actor);
    return toDto(row);
  }

  async patch(id: string, patch: MailboxPatch, actor: string): Promise<MailboxDto> {
    const row = await this.#row(id);
    const updated = await this.prisma.db.mailbox.update({
      where: { id: row.id },
      data: { purpose: patch.purpose },
    });
    await this.audit.record('mailbox.updated', { address: row.address }, actor);
    return toDto(updated);
  }

  async remove(id: string, actor: string): Promise<void> {
    const row = await this.#row(id);
    await this.prisma.db.mailbox.delete({ where: { id: row.id } });
    await this.audit.record('mailbox.removed', { address: row.address }, actor);
  }

  async #row(id: string): Promise<Row> {
    const row = await this.prisma.db.mailbox.findFirst({
      where: { id, tenantId: this.tenant.tenantId },
    });
    if (!row) throw new NotFoundException('No such mailbox');
    return row;
  }

  // ── Google sign-in ──────────────────────────────────────────────────────

  #sign(payload: string): string {
    return createHmac('sha256', this.#k).update(payload).digest('base64url');
  }

  /** "<mailbox id>.<tenant id>.<expiry ms>.<signature>": nobody can forge a callback. */
  state(mailboxId: string, tenantId: string, now = Date.now()): string {
    const payload = `${mailboxId}.${tenantId}.${now + STATE_TTL_MS}`;
    return `${payload}.${this.#sign(payload)}`;
  }

  readState(state: string, now = Date.now()): { mailboxId: string; tenantId: string } {
    const [mailboxId, tenantId, until, sig] = state.split('.');
    const payload = `${mailboxId}.${tenantId}.${until}`;
    const good = Buffer.from(this.#sign(payload));
    const given = Buffer.from(sig ?? '');
    if (!mailboxId || !tenantId || good.length !== given.length || !timingSafeEqual(good, given))
      throw new BadRequestException('This sign-in link is not valid.');
    if (Number(until) < now) throw new BadRequestException('This sign-in link expired. Try again.');
    return { mailboxId, tenantId };
  }

  async connectUrl(id: string): Promise<{ url: string }> {
    const row = await this.#row(id);
    const gmail = await this.#gmail();
    const redirectUri = this.#redirectUri();
    if (!gmail || !redirectUri)
      throw new ServiceUnavailableException(
        'Gmail sign-in is not set up on the server (GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET and PUBLIC_URL).',
      );
    return {
      url: gmail.authUrl({
        address: row.address,
        state: this.state(row.id, this.tenant.tenantId),
        redirectUri,
      }),
    };
  }

  /** Google's redirect, with no session: the signed state says which mailbox it's for. */
  async finishConnect(code: string, state: string): Promise<{ address: string }> {
    const { mailboxId, tenantId } = this.readState(state);
    return this.tenant.run({ tenantId, memberId: null }, async () => {
      const row = await this.#row(mailboxId);
      const gmail = await this.#gmail();
      const redirectUri = this.#redirectUri();
      if (!gmail || !redirectUri) throw new ServiceUnavailableException('Gmail sign-in is off');
      try {
        const grant = await gmail.connect(code, redirectUri);
        if (grant.address !== row.address.toLowerCase())
          throw new BadRequestException(
            `You signed in as ${grant.address}, but this mailbox is ${row.address}. Try again and pick ${row.address}.`,
          );
        await this.prisma.db.mailbox.update({
          where: { id: row.id },
          data: {
            sealedToken: seal(this.#k, grant.refreshToken),
            lastError: null,
            connectedAt: new Date(),
          },
        });
        await this.audit.record('mailbox.connected', { address: row.address }, 'system');
        return { address: row.address };
      } catch (error) {
        await this.prisma.db.mailbox.update({
          where: { id: row.id },
          data: { lastError: error instanceof Error ? error.message : String(error) },
        });
        throw error;
      }
    });
  }

  // ── Friday's tools ──────────────────────────────────────────────────────

  /** The connected mailbox Friday named, its refresh token, and the Gmail port. */
  async #use(wanted: string | undefined) {
    const rows = await this.#rows();
    const m = pickMailbox(rows, wanted);
    if (!m.sealedToken)
      throw new Error(
        `${m.address} isn't connected to Gmail sign-in. Use email.inbox, email.read or email.send with account/from "${m.address}" instead (Gmail in the browser).`,
      );
    const gmail = await this.#gmail();
    if (!gmail) throw new Error('Gmail sign-in is not set up on the server.');
    const call = async (tool: string, input: Record<string, unknown>) => {
      try {
        return await gmail.call(unseal(this.#k, m.sealedToken as string), tool, input);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (/Connect it again/.test(message))
          await this.prisma.db.mailbox.update({
            where: { id: m.id },
            data: { sealedToken: null, lastError: message },
          });
        throw error;
      }
    };
    return { m, gmail, call, token: () => unseal(this.#k, m.sealedToken as string) };
  }

  async #context() {
    const rows = await this.#rows();
    if (rows.length === 0) return null;
    const connected = (await this.#gmail()) !== null;
    return {
      title: 'Mailboxes',
      lines: [
        "The owner's email addresses and what each is for. Read and write from the one whose purpose fits.",
        ...rows.map(
          (r) =>
            `- ${r.address}: ${r.purpose}${r.sealedToken && connected ? ' (connected: use mail.search, mail.read, mail.draft, gmail.send)' : ` (through the browser: use email.* tools with account/from "${r.address}")`}`,
        ),
      ],
    };
  }

  #registerTools(): void {
    const mailbox = z
      .string()
      .max(200)
      .optional()
      .describe('The address, or words from its purpose ("sales")');

    this.tools.register(
      defineTool({
        id: 'mail.search',
        description:
          'Search one of the owner\'s connected Gmail mailboxes with Gmail search ("is:unread", "from:anna newer_than:7d", "invoice"). Returns threads with sender, subject, snippet and ids.',
        risk: 'T0_READ',
        latency: 'fast',
        requires: [GmailPort],
        input: z.object({
          mailbox,
          query: z.string().max(300).optional(),
          limit: z.number().int().min(1).max(50).default(15),
        }),
        output: z.unknown(),
        run: async ({ mailbox, query, limit }) => {
          const { m, call } = await this.#use(mailbox);
          const found = await call('search_threads', {
            ...(query ? { query } : {}),
            pageSize: limit,
          });
          return { mailbox: m.address, ...(found as object) };
        },
      }),
    );

    this.tools.register(
      defineTool({
        id: 'mail.read',
        description: 'Read a whole email thread from a connected Gmail mailbox, by its thread id.',
        risk: 'T0_READ',
        latency: 'fast',
        requires: [GmailPort],
        input: z.object({ mailbox, threadId: z.string().min(1).max(200) }),
        output: z.unknown(),
        run: async ({ mailbox, threadId }) => {
          const { m, call } = await this.#use(mailbox);
          return { mailbox: m.address, ...((await call('get_thread', { threadId })) as object) };
        },
      }),
    );

    const message = {
      mailbox,
      to: z.string().min(3).max(500).describe('One or more addresses, comma separated'),
      cc: z.string().max(500).optional(),
      subject: z.string().min(1).max(250),
      body: z.string().min(1).max(20_000).describe('Plain text, no Markdown'),
      replyToMessageId: z.string().max(200).optional().describe('To reply in a thread'),
    };
    const draftInput = (i: {
      to: string;
      cc?: string | undefined;
      subject: string;
      body: string;
      replyToMessageId?: string | undefined;
    }) => ({
      to: i.to
        .split(/[,;]/)
        .map((a) => a.trim())
        .filter(Boolean),
      ...(i.cc
        ? {
            cc: i.cc
              .split(/[,;]/)
              .map((a) => a.trim())
              .filter(Boolean),
          }
        : {}),
      subject: i.subject,
      body: i.body,
      includeSignature: true,
      ...(i.replyToMessageId ? { replyToMessageId: i.replyToMessageId } : {}),
    });

    this.tools.register(
      defineTool({
        id: 'mail.draft',
        description:
          'Write a draft in a connected Gmail mailbox for the owner to check and send themselves.',
        risk: 'T1_REVERSIBLE',
        latency: 'fast',
        requires: [GmailPort],
        input: z.object(message),
        output: z.unknown(),
        run: async (i) => {
          const { m, call } = await this.#use(i.mailbox);
          const d = (await call('create_draft', draftInput(i))) as {
            id?: string;
            viewUrl?: string;
          };
          return { mailbox: m.address, draftId: d.id ?? null, link: d.viewUrl ?? null };
        },
        describe: async ({ mailbox, to, subject }) =>
          `Draft an email to ${to}${mailbox ? ` from ${mailbox}` : ''}: "${subject}"`,
      }),
    );

    this.tools.register(
      defineTool({
        id: 'gmail.send',
        description:
          'Send an email from a connected Gmail mailbox (also replies, with replyToMessageId).',
        risk: 'T1_MESSAGE',
        latency: 'fast',
        requires: [GmailPort],
        input: z.object(message),
        output: z.object({ mailbox: z.string(), sent: z.literal(true), threadId: z.string() }),
        run: async (i) => {
          const { m, gmail, call, token } = await this.#use(i.mailbox);
          const d = (await call('create_draft', draftInput(i))) as { id?: string };
          if (!d.id) throw new Error("Gmail didn't return the draft it made");
          const sent = await gmail.sendDraft(token(), d.id);
          return { mailbox: m.address, sent: true as const, threadId: sent.threadId };
        },
        describe: async ({ mailbox, to, subject }) =>
          `Email ${to}${mailbox ? ` from ${mailbox}` : ''}: "${subject}"`,
      }),
    );
  }
}
