import { defineTool, QueuePort } from '@friday/adapter-kit';
import {
  MARKET_KINDS,
  MarketDiscoverInput,
  type MarketEntryDto,
  MarketEntryInput,
  type MarketEntryPatch,
  type MarketEventDto,
  MarketEventInput,
  MarketEventKind,
  MarketKind,
} from '@friday/contracts';
import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { z } from 'zod';
import { Ports } from '../../platform/adapters.js';
import {
  addressKey,
  ContextContributors,
  ToolCatalog,
  type ToolDone,
  ToolEvents,
} from '../../platform/agent-extensions.js';
import { RealtimeHub } from '../../platform/realtime-hub.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { TaskRepository } from '../agent/task.repository.js';
import { AGENT_TASK_QUEUE } from '../agent/tool-pipeline.js';
import { AuditService } from '../audit/audit.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { MarketRepository } from './market.repository.js';

const label = (kind: MarketKind) => MARKET_KINDS.find((k) => k.kind === kind)?.label ?? kind;
const plural = (kind: MarketKind) => MARKET_KINDS.find((k) => k.kind === kind)?.plural ?? kind;
const clip = (s: string | null, n: number) =>
  s && s.length > n ? `${s.slice(0, n - 1)}…` : (s ?? null);

/** What Friday should look for about each kind, beyond the basics. */
const ANGLE: Record<MarketKind, string> = {
  competitor:
    'what they sell and for how much, who their customers are, and how they compare with this business: their strengths, their weaknesses, and anything this business could learn or win from',
  client:
    'what they do, who decides there, how they have used this business, and what else they might need from it',
  lead: 'what they do, who decides there, and why they could need what this business sells',
};

export function researchGoal(e: MarketEntryDto): string {
  const where = [e.website, e.location].filter(Boolean).join(', ');
  return [
    `Research the ${label(e.kind).toLowerCase()} "${e.name}"${where ? ` (${where})` : ''} for the owner.`,
    `Use web.research: one or two well-aimed questions are usually enough. Find what they do, where they are, how to reach them, their reputation and reviews, recent news, and ${ANGLE[e.kind]}.`,
    e.notes ? `The owner's notes on them: "${e.notes}".` : '',
    `Then call market.save once with kind "${e.kind}" and name exactly "${e.name}": a summary of 3 to 5 plain sentences, facts as short label/value pairs (prices, size, ratings, offers, with a source link where it helps), and any website, phone, email or location you found. Fields hold only the value itself (a location is just the place), with sources in the facts.`,
    `Never invent anything: leave out what you couldn't find. Finish with one or two sentences for the owner on what stands out.`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function discoverGoal(
  kind: MarketKind,
  count: number,
  brief: string | undefined,
  known: readonly string[],
): string {
  const saveAs: MarketKind = kind === 'client' ? 'lead' : kind;
  const what = kind === 'competitor' ? 'competitors' : 'potential clients';
  return [
    `Find up to ${count} new ${what} for this business.`,
    brief ? `What the owner is after: "${brief}".` : '',
    `Work from what you know about the business (what it sells, where, and to whom), and use web.research to search the web.`,
    known.length ? `Already saved, so skip: ${known.slice(0, 80).join('; ')}.` : '',
    `For each one, gather the name, website, location (just the place) and contact details, and a summary of 2 to 3 sentences on ${kind === 'competitor' ? 'what they sell and how they compete with this business' : 'who they are and why they could need this business'}.`,
    `Save them all in one market.save call, each with kind "${saveAs}". Only real businesses or people you found evidence for; never invent one.`,
    `Then tell the owner in a short message who you found, and which one looks most promising and why.`,
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * The business's clients, leads and competitors. The owner edits them on the Market screen;
 * Friday searches and saves them through tools, and researches or discovers them in the
 * background (as "trigger" tasks: they read other people's pages, so they get no terminal).
 */
@Injectable()
export class MarketService implements OnModuleInit {
  readonly #log = new Logger('Market');

  constructor(
    private readonly repo: MarketRepository,
    private readonly audit: AuditService,
    private readonly hub: RealtimeHub,
    private readonly ports: Ports,
    private readonly tenant: TenantContext,
    private readonly tools: ToolCatalog,
    private readonly contributors: ContextContributors,
    private readonly tasks: TaskRepository,
    private readonly tenancy: TenancyService,
    private readonly toolEvents: ToolEvents,
  ) {}

  onModuleInit(): void {
    this.#registerTools();
    this.contributors.register(25, () => this.#context());
    this.toolEvents.on((done) => this.#logMessage(done));
  }

  async events(id: string): Promise<MarketEventDto[]> {
    await this.get(id);
    return this.repo.events(id, 200);
  }

  async addEvent(id: string, input: MarketEventInput, actor: string): Promise<MarketEventDto> {
    await this.get(id);
    const { kind, text } = MarketEventInput.parse(input);
    const ev = await this.repo.addEvent(id, kind, text, 'owner');
    await this.audit.record('market.logged', { id, kind }, actor);
    await this.#changed();
    return ev;
  }

  /**
   * Friday sent something to a saved client, lead or competitor (WhatsApp, email, Discord…): put it
   * in their history, so what was said to whom is never lost.
   */
  async #logMessage(done: ToolDone): Promise<void> {
    if (done.risk !== 'T1_MESSAGE') return;
    const to = (done.input as { to?: unknown } | null)?.to;
    if (typeof to !== 'string') return;
    const keys = to
      .split(/[,;]/)
      .map((t) => addressKey(t))
      .filter(Boolean);
    const matches = await this.repo.byAddress(done.tenantId, keys, addressKey);
    for (const m of matches)
      await this.repo.addEvent(m.id, 'message', done.summary, 'auto', done.tenantId);
    if (matches.length) await this.#changed();
  }

  list(kind?: MarketKind, query?: string): Promise<MarketEntryDto[]> {
    return this.repo.list(kind, query);
  }

  async get(id: string): Promise<MarketEntryDto> {
    const e = await this.repo.get(id);
    if (!e) throw new NotFoundException('Not in your market list');
    return e;
  }

  async create(input: MarketEntryInput, actor: string): Promise<MarketEntryDto> {
    if (await this.repo.byName(input.kind, input.name))
      throw new ConflictException(`${input.name} is already in your ${plural(input.kind)}`);
    const e = await this.repo.create(input, 'owner');
    await this.audit.record('market.added', { id: e.id, kind: e.kind, name: e.name }, actor);
    await this.#changed();
    return e;
  }

  async patch(id: string, patch: MarketEntryPatch, actor: string): Promise<MarketEntryDto> {
    const e = await this.repo.update(id, patch);
    if (!e) throw new NotFoundException('Not in your market list');
    await this.audit.record('market.updated', { id, fields: Object.keys(patch) }, actor);
    await this.#changed();
    return e;
  }

  async remove(id: string, actor: string): Promise<void> {
    if (!(await this.repo.remove(id))) throw new NotFoundException('Not in your market list');
    await this.audit.record('market.removed', { id }, actor);
    await this.#changed();
  }

  /** Saves what Friday found: updates entries it already has (by kind and name), adds the rest. */
  async save(entries: readonly MarketEntryInput[]) {
    const saved: { id: string; kind: MarketKind; name: string; added: boolean }[] = [];
    for (const raw of entries) {
      const input = MarketEntryInput.parse(raw);
      const found = await this.repo.byName(input.kind, input.name);
      const researched = input.summary || input.facts?.length ? 'finished' : undefined;
      const e = found
        ? await this.repo.update(found.id, { ...input, name: found.name }, researched)
        : await this.repo.create(input, 'friday');
      if (e) saved.push({ id: e.id, kind: e.kind, name: e.name, added: !found });
    }
    await this.audit.record('market.saved', { names: saved.map((s) => s.name) }, 'friday');
    await this.#changed();
    return saved;
  }

  /** Starts Friday researching one entry in the background. */
  async research(id: string, memberId: string | null): Promise<MarketEntryDto> {
    const e = await this.get(id);
    await this.#queue(researchGoal(e), memberId);
    const started = (await this.repo.update(id, {}, 'started')) ?? e;
    await this.#changed();
    return started;
  }

  /** Starts Friday looking for new competitors or clients in the background. */
  async discover(input: MarketDiscoverInput, memberId: string | null): Promise<void> {
    const { kind, brief, count } = MarketDiscoverInput.parse(input);
    const known = [
      ...(await this.repo.names(kind)),
      ...(kind === 'client' ? await this.repo.names('lead') : []),
    ];
    await this.#queue(discoverGoal(kind, count, brief, known), memberId);
    await this.audit.record(
      'market.discover',
      { kind, brief: brief ?? null },
      `member:${memberId}`,
    );
  }

  async #queue(goal: string, memberId: string | null): Promise<void> {
    const queue = await this.ports.optional(QueuePort);
    if (!queue) throw new ServiceUnavailableException('Background work is not set up');
    const owner = memberId ?? (await this.tenancy.owner(this.tenant.tenantId))?.id ?? null;
    const task = await this.tasks.create({
      memberId: owner,
      threadId: null,
      origin: 'trigger',
      profile: 'background',
      goal,
    });
    await queue.send(AGENT_TASK_QUEUE, { tenantId: this.tenant.tenantId, taskId: task.taskId });
  }

  async #context() {
    const counts = await this.repo.counts();
    const total = counts.client + counts.lead + counts.competitor;
    if (total === 0)
      return {
        title: 'Market',
        lines: [
          'No clients, leads or competitors saved yet. When the owner mentions one, offer to save it (market.save) or research it (market.research).',
        ],
      };
    const competitors = await this.repo.names('competitor');
    return {
      title: 'Market',
      lines: [
        `Saved: ${counts.client} clients, ${counts.lead} leads, ${counts.competitor} competitors. Look them up with market.search before answering about one.`,
        'Each one has a history. Before you contact a client or lead, or answer about how things stand with them, read it (market.history). After something happens with them (a call, an order, a payment, a promise, a complaint, what you agreed), log it in a line (market.log). Messages you send to their saved number or email are logged on their own.',
        ...(competitors.length
          ? [
              `Competitors: ${competitors.slice(0, 15).join(', ')}${competitors.length > 15 ? ', …' : ''}.`,
            ]
          : []),
      ],
    };
  }

  #registerTools(): void {
    const brief = z.object({
      id: z.string(),
      kind: MarketKind,
      name: z.string(),
      website: z.string().nullable(),
      location: z.string().nullable(),
      stage: z.string().nullable(),
      summary: z.string().nullable(),
      researching: z.boolean(),
    });

    this.tools.register(
      defineTool({
        id: 'market.search',
        description:
          "Look up the business's saved clients, leads and competitors: by kind, by words in their name, notes, place or tags, or all of them. Use it before answering about a client or competitor.",
        risk: 'T0_READ',
        latency: 'fast',
        input: z.object({
          kind: MarketKind.optional(),
          query: z.string().max(200).optional(),
          full: z.boolean().default(false).describe('Include all facts and notes'),
        }),
        output: z.object({ entries: z.array(z.unknown()), total: z.number() }),
        run: async ({ kind, query, full }) => {
          const all = await this.repo.list(kind, query, 50);
          const entries = all.map((e) =>
            full ? e : brief.parse({ ...e, summary: clip(e.summary, 280) }),
          );
          return { entries, total: all.length };
        },
      }),
    );

    this.tools.register(
      defineTool({
        id: 'market.history',
        description:
          "A client's, lead's or competitor's full record: their details, notes, and everything that happened with them (messages, calls, orders, payments, notes), newest first.",
        risk: 'T0_READ',
        latency: 'fast',
        input: z.object({
          kind: MarketKind.optional(),
          name: z.string().min(1).max(120),
          limit: z.number().int().min(1).max(200).default(30),
        }),
        output: z.object({ entry: z.unknown(), history: z.array(z.unknown()) }),
        run: async ({ kind, name, limit }) => {
          const e = await this.#find(name, kind);
          return { entry: e, history: await this.repo.events(e.id, limit) };
        },
      }),
    );

    this.tools.register(
      defineTool({
        id: 'market.log',
        description:
          "Add a line to a client's, lead's or competitor's history: what happened or was agreed (a call, an order, a payment, a promise, a complaint, a note). One event per call, in plain words with the details that matter (amounts, dates, what they asked).",
        risk: 'T1_REVERSIBLE',
        latency: 'fast',
        input: z.object({
          kind: MarketKind.optional(),
          name: z.string().min(1).max(120),
          event: MarketEventKind.default('note'),
          text: z.string().min(1).max(4000),
        }),
        output: z.object({ logged: z.literal(true), name: z.string() }),
        run: async ({ kind, name, event, text }) => {
          const e = await this.#find(name, kind);
          await this.repo.addEvent(e.id, event, text, 'friday');
          await this.#changed();
          return { logged: true as const, name: e.name };
        },
        describe: async ({ name, text }) => `Note for ${name}: ${clip(text, 120)}`,
      }),
    );

    this.tools.register(
      defineTool({
        id: 'market.save',
        description:
          'Save clients, leads or competitors, or update ones already saved (matched by kind and name): contact details, a research summary, facts, notes, stage, tags. Save several in one call.',
        risk: 'T1_REVERSIBLE',
        latency: 'fast',
        input: z.object({ entries: z.array(MarketEntryInput).min(1).max(20) }),
        output: z.object({
          saved: z.array(
            z.object({ id: z.string(), kind: MarketKind, name: z.string(), added: z.boolean() }),
          ),
        }),
        run: async ({ entries }) => ({ saved: await this.save(entries) }),
        describe: async ({ entries }) =>
          entries.length === 1
            ? `Save ${label(entries[0]?.kind ?? 'client').toLowerCase()} ${entries[0]?.name}`
            : `Save ${entries.length} entries: ${entries.map((e) => e.name).join(', ')}`,
      }),
    );

    this.tools.register(
      defineTool({
        id: 'market.research',
        description:
          'Research a client, lead or competitor on the web in the background (adds it first if new). Friday reports back in chat when done, a few minutes later.',
        risk: 'T1_REVERSIBLE',
        latency: 'fast',
        input: z.object({
          kind: MarketKind,
          name: z.string().min(1).max(120),
          website: z.string().max(300).optional(),
        }),
        output: z.object({ started: z.literal(true), id: z.string() }),
        run: async ({ kind, name, website }, ctx) => {
          const e =
            (await this.repo.byName(kind, name)) ??
            (await this.repo.create({ kind, name, website: website ?? null }, 'friday'));
          await this.research(e.id, ctx.memberId);
          return { started: true as const, id: e.id };
        },
        describe: async ({ kind, name }) => `Research ${label(kind).toLowerCase()} ${name}`,
      }),
      // Not from inside research: one task shouldn't start another.
      (task) => task.origin !== 'trigger',
    );

    this.tools.register(
      defineTool({
        id: 'market.discover',
        description:
          'Look for new competitors or potential clients on the web in the background, optionally matching what the owner wants ("cafés in Irbid that have no website"). Friday saves them and reports back in chat.',
        risk: 'T1_REVERSIBLE',
        latency: 'fast',
        input: z.object({
          kind: z.enum(['competitor', 'client']),
          brief: z.string().max(1000).optional(),
          count: z.number().int().min(1).max(20).default(5),
        }),
        output: z.object({ started: z.literal(true) }),
        run: async (input, ctx) => {
          await this.discover(input, ctx.memberId);
          return { started: true as const };
        },
        describe: async ({ kind, brief }) =>
          `Look for new ${kind === 'competitor' ? 'competitors' : 'clients'}${brief ? `: ${brief}` : ''}`,
      }),
      (task) => task.origin !== 'trigger',
    );
  }

  /** By name: exact first, then the only partial match. */
  async #find(name: string, kind?: MarketKind): Promise<MarketEntryDto> {
    for (const k of kind ? [kind] : (['client', 'lead', 'competitor'] as const)) {
      const e = await this.repo.byName(k, name);
      if (e) return e;
    }
    const close = (await this.repo.list(kind, name, 5)).filter((e) =>
      e.name.toLowerCase().includes(name.trim().toLowerCase()),
    );
    if (close.length === 1 && close[0]) return close[0];
    if (close.length > 1)
      throw new Error(
        `Several match "${name}": ${close.map((e) => e.name).join(', ')}. Use the full name.`,
      );
    throw new Error(
      `No client, lead or competitor called "${name}". Save them first with market.save.`,
    );
  }

  async #changed(): Promise<void> {
    try {
      for (const id of await this.repo.memberIds()) this.hub.send(id, { type: 'market.updated' });
    } catch (error) {
      this.#log.warn(`market broadcast failed: ${String(error)}`);
    }
  }
}
