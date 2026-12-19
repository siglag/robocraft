import type { OverviewDay, OverviewDto, OverviewHour } from '@friday/contracts';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma.service.js';
import { TenantContext } from '../../platform/tenant-context.js';

const DAY = 86_400_000;
const HOUR = 3_600_000;
/** Six weeks: enough for a month on the calendar wherever today falls. */
const DAYS = 42;

/**
 * The home dashboard. Everything is counted from the account's own records (tool steps,
 * messages, approvals, clients); nothing is estimated. Days follow the business's timezone.
 */
@Injectable()
export class OverviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContext,
  ) {}

  async get(now = new Date()): Promise<OverviewDto> {
    const tenantId = this.tenant.tenantId;
    const db = this.prisma.db;
    const timezone =
      (await db.tenant.findUnique({ where: { id: tenantId }, select: { timezone: true } }))
        ?.timezone ?? 'UTC';
    const dayOf = dayKey(timezone);
    const since = new Date(now.getTime() - (DAYS + 1) * DAY);
    const week = new Date(now.getTime() - 7 * DAY);

    const [steps, mine, decisions, clients, contacted] = await Promise.all([
      db.toolCall.findMany({
        where: { tenantId, createdAt: { gte: since }, state: { in: ['Succeeded', 'Failed'] } },
        select: { createdAt: true, state: true, riskTier: true, toolId: true },
      }),
      db.message.findMany({
        where: { tenantId, role: 'user', createdAt: { gte: since } },
        select: { createdAt: true },
      }),
      db.approval.findMany({
        where: { tenantId, decidedAt: { gte: week }, state: { in: ['Approved', 'Rejected'] } },
        select: { state: true },
      }),
      db.marketEntry.findMany({
        where: { tenantId, kind: 'client' },
        select: { createdAt: true },
      }),
      db.marketEvent.findMany({
        where: { tenantId, at: { gte: week }, entry: { kind: 'client' } },
        distinct: ['entryId'],
        select: { entryId: true },
      }),
    ]);

    // The calendar: the last 42 days, oldest first.
    const days = new Map<string, OverviewDay>();
    for (let i = DAYS - 1; i >= 0; i--) {
      const date = dayOf(new Date(now.getTime() - i * DAY));
      days.set(date, { date, done: 0, failed: 0, sent: 0, yours: 0 });
    }
    // The last 24 hours, by the hour.
    const top = Math.floor(now.getTime() / HOUR) * HOUR;
    const hours: OverviewHour[] = Array.from({ length: 24 }, (_, i) => ({
      at: new Date(top - (23 - i) * HOUR).toISOString(),
      done: 0,
      sent: 0,
      yours: 0,
    }));
    // The hour that started at `top` is the last bucket.
    const hourOf = (at: Date) => hours[23 - Math.ceil((top - at.getTime()) / HOUR)];

    const work = new Map<string, number>();
    let ok7 = 0;
    let failed7 = 0;
    for (const s of steps) {
      const day = days.get(dayOf(s.createdAt));
      const hour = hourOf(s.createdAt);
      const sent = s.state === 'Succeeded' && s.riskTier === 'T1_MESSAGE';
      if (s.state === 'Succeeded') {
        if (day) day.done++;
        if (hour) hour.done++;
      } else if (day) day.failed++;
      if (sent) {
        if (day) day.sent++;
        if (hour) hour.sent++;
      }
      if (s.createdAt >= week) {
        if (s.state === 'Succeeded') {
          ok7++;
          const family = s.toolId.split('.')[0] ?? s.toolId;
          work.set(family, (work.get(family) ?? 0) + 1);
        } else failed7++;
      }
    }
    for (const m of mine) {
      const day = days.get(dayOf(m.createdAt));
      if (day) day.yours++;
      const hour = hourOf(m.createdAt);
      if (hour) hour.yours++;
    }

    const list = [...days.values()];
    const today = list[list.length - 1] as OverviewDay;
    const yesterday = list[list.length - 2] as OverviewDay;
    const approved = decisions.filter((d) => d.state === 'Approved').length;
    const newOn = (date: string) => clients.filter((c) => dayOf(c.createdAt) === date).length;

    return {
      timezone,
      today: today.date,
      done: {
        today: today.done,
        yesterday: yesterday.done,
        successRate: ok7 + failed7 ? ok7 / (ok7 + failed7) : null,
      },
      sent: {
        today: today.sent,
        yesterday: yesterday.sent,
        approvedRate: decisions.length ? approved / decisions.length : null,
      },
      clients: {
        today: newOn(today.date),
        yesterday: newOn(yesterday.date),
        total: clients.length,
        contactedRate: clients.length ? Math.min(1, contacted.length / clients.length) : null,
      },
      days: list,
      hours,
      work: [...work]
        .map(([family, count]) => ({ family, count }))
        .sort((a, b) => b.count - a.count),
      decided: decisions.length,
    };
  }
}

/** YYYY-MM-DD of an instant in a timezone. */
function dayKey(timeZone: string): (at: Date) => string {
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    format = new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' });
  }
  return (at) => format.format(at);
}
