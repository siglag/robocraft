import { defineTool, QueuePort } from '@friday/adapter-kit';
import { Injectable, type OnApplicationBootstrap, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { Ports } from '../../platform/adapters.js';
import { ContextContributors, ToolCatalog } from '../../platform/agent-extensions.js';
import { PrismaService } from '../../platform/prisma.service.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { AgentRuntime } from '../agent/agent-runtime.service.js';
import { AuditService } from '../audit/audit.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';

export const ROUTINE_QUEUE = 'autonomy.routine';
/** Marks a routine that runs once, after a delay, instead of on a cron schedule. */
const ONCE = 'once';

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;
type Day = (typeof DAYS)[number];

export interface RoutineView {
  readonly id: string;
  readonly title: string;
  readonly instruction: string;
  readonly when: string;
  readonly lastRunAt: string | null;
}

/** "08:30" on the given weekdays → a cron line, in the business's timezone. */
export function cronOf(time: string, days: readonly Day[]): string {
  const [h, m] = time.split(':').map(Number);
  const dow =
    days.length === 0 || days.length === 7
      ? '*'
      : [...new Set(days)]
          .map((d) => DAYS.indexOf(d))
          .sort((a, b) => a - b)
          .join(',');
  return `${m} ${h} * * ${dow}`;
}

/** A cron line in plain words, for the owner and the model. */
export function describeCron(cron: string): string {
  if (cron === ONCE) return 'once';
  const [m, h, , , dow] = cron.split(' ');
  const time = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  if (dow === '*') return `every day at ${time}`;
  if (dow === '1,2,3,4,5') return `weekdays at ${time}`;
  const names = (dow ?? '').split(',').map((d) => DAYS[Number(d)] ?? d);
  return `${names.join(', ')} at ${time}`;
}

/**
 * Routines (domain.md §4, autonomy sources): work the owner asked Friday to do on a schedule,
 * like a morning summary sent to their WhatsApp. Each run is a background task.
 */
@Injectable()
export class RoutinesService implements OnModuleInit, OnApplicationBootstrap {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ports: Ports,
    private readonly tenant: TenantContext,
    private readonly tenancy: TenancyService,
    private readonly agent: AgentRuntime,
    private readonly audit: AuditService,
    private readonly tools: ToolCatalog,
    private readonly contributors: ContextContributors,
  ) {}

  onModuleInit(): void {
    this.#registerTools();
    this.contributors.register(30, async () => {
      const list = await this.list();
      if (list.length === 0) return null;
      return {
        title: 'Routines the owner set up',
        lines: list.map((r) => `${r.title} (${r.when})`),
      };
    });
  }

  async onApplicationBootstrap(): Promise<void> {
    const queue = await this.ports.optional(QueuePort);
    await queue?.work<{ tenantId: string; routineId: string }>(ROUTINE_QUEUE, (job) =>
      this.tenant.run({ tenantId: job.data.tenantId, memberId: null }, () =>
        this.run(job.data.routineId),
      ),
    );
  }

  async list(): Promise<RoutineView[]> {
    const rows = await this.prisma.db.routine.findMany({
      where: { tenantId: this.tenant.tenantId, enabled: true },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      instruction: r.instruction,
      when: describeCron(r.cron),
      lastRunAt: r.lastRunAt?.toISOString() ?? null,
    }));
  }

  async create(input: {
    title: string;
    instruction: string;
    time?: string | undefined;
    days?: readonly Day[] | undefined;
    inMinutes?: number | undefined;
  }): Promise<RoutineView> {
    const tenantId = this.tenant.tenantId;
    const tenant = await this.tenancy.tenant(tenantId);
    const queue = await this.ports.get(QueuePort);
    const minutes = input.inMinutes;
    const cron = minutes ? ONCE : cronOf(input.time ?? '08:00', input.days ?? []);
    const row = await this.prisma.db.routine.create({
      data: { tenantId, title: input.title, instruction: input.instruction, cron },
    });
    const data = { tenantId, routineId: row.id };
    if (minutes) {
      await queue.send(ROUTINE_QUEUE, data, { delaySeconds: Math.round(minutes * 60) });
    } else {
      await queue.schedule(ROUTINE_QUEUE, row.id, cron, data, { tz: tenant.timezone });
    }
    await this.audit.record('routine.created', { routineId: row.id, title: row.title, cron });
    return {
      id: row.id,
      title: row.title,
      instruction: row.instruction,
      when: minutes ? `once, in ${minutes} minutes` : describeCron(cron),
      lastRunAt: null,
    };
  }

  async remove(id: string): Promise<boolean> {
    const row = await this.prisma.db.routine.findFirst({
      where: { id, tenantId: this.tenant.tenantId, enabled: true },
    });
    if (!row) return false;
    await this.prisma.db.routine.update({ where: { id }, data: { enabled: false } });
    if (row.cron !== ONCE) await (await this.ports.get(QueuePort)).unschedule(ROUTINE_QUEUE, id);
    await this.audit.record('routine.removed', { routineId: id, title: row.title });
    return true;
  }

  async run(routineId: string): Promise<void> {
    const row = await this.prisma.db.routine.findFirst({
      where: { id: routineId, tenantId: this.tenant.tenantId, enabled: true },
    });
    if (!row) return;
    await this.prisma.db.routine.update({
      where: { id: row.id },
      data: { lastRunAt: new Date(), ...(row.cron === ONCE ? { enabled: false } : {}) },
    });
    const owner = await this.tenancy.owner(this.tenant.tenantId);
    await this.agent.runBackground(
      'schedule',
      owner?.id ?? null,
      `Routine the owner set up: "${row.title}". Do it now: ${row.instruction}\nIf it says where to send the result (WhatsApp, email, Discord, a call), send it there to the owner's own address from your profile. Otherwise your report in the chat is the delivery; don't comment on channels or how the routine was set up.`,
    );
  }

  #registerTools(): void {
    const view = z.object({
      id: z.string(),
      title: z.string(),
      instruction: z.string(),
      when: z.string(),
      lastRunAt: z.string().nullable(),
    });
    this.tools.register(
      defineTool({
        id: 'routine.create',
        description:
          'Set up work to do later or on a schedule, in the business\'s timezone: "a summary of the day every evening at 9 on my WhatsApp", "check stock every Monday at 7", "remind me in 30 minutes to call the bank". Write the instruction so it makes sense on its own later, including where to send the result.',
        risk: 'T1_REVERSIBLE',
        latency: 'fast',
        ownerOnly: true,
        input: z
          .object({
            title: z.string().min(2).max(80).describe('Short name, e.g. "Evening summary"'),
            instruction: z.string().min(5).max(1500).describe('What to do each time'),
            time: z
              .string()
              .regex(/^([01]?\d|2[0-3]):[0-5]\d$/)
              .optional()
              .describe('Local time, 24h "HH:MM", for repeating routines'),
            days: z
              .array(z.enum(DAYS))
              .optional()
              .describe('Weekdays it repeats on; leave out for every day'),
            inMinutes: z
              .number()
              .min(1)
              .max(60 * 24 * 30)
              .optional()
              .describe('For one-off reminders: how many minutes from now'),
          })
          .refine((r) => r.time || r.inMinutes, 'Give a time for a schedule, or inMinutes'),
        output: view,
        run: (input) => this.create(input),
        describe: async (r) => `Set up "${r.title}"`,
      }),
    );
    this.tools.register(
      defineTool({
        id: 'routine.list',
        description: 'List the routines and reminders the owner set up.',
        risk: 'T0_READ',
        latency: 'fast',
        input: z.object({}),
        output: z.object({ routines: z.array(view) }),
        run: async () => ({ routines: await this.list() }),
      }),
    );
    this.tools.register(
      defineTool({
        id: 'routine.remove',
        description: 'Stop a routine or cancel a reminder, by its id from routine.list.',
        risk: 'T1_REVERSIBLE',
        latency: 'fast',
        ownerOnly: true,
        input: z.object({ id: z.string() }),
        output: z.object({ removed: z.boolean() }),
        run: async ({ id }) => ({ removed: await this.remove(id) }),
      }),
    );
  }
}
