import { Injectable } from '@nestjs/common';
import type { Caller } from '../auth/access.js';
import { LiveHub, type Topic } from '../platform/live.js';
import { PrismaService } from '../platform/prisma.service.js';

const actorKind = (c: Caller) => (c.kind === 'device' ? 'kiosk' : c.kind);
const actorName = (c: Caller) =>
  c.kind === 'device' ? 'Self checkout' : c.kind === 'owner' ? 'Owner' : c.name;

/** Writes what happened and by whom, and tells open screens what to refresh. */
@Injectable()
export class ActivityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly live: LiveHub,
  ) {}

  async record(caller: Caller, action: string, summary: string, topics: Topic[]): Promise<void> {
    const actor = actorName(caller);
    const kind = actorKind(caller);
    await this.prisma.activity.create({ data: { actor, actorKind: kind, action, summary } });
    this.live.emit({
      topics: [...topics, 'activity'],
      activity: { actor, actorKind: kind, summary },
    });
  }

  async list(limit: number) {
    const rows = await this.prisma.activity.findMany({
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    return rows.map((r) => ({
      id: r.id,
      actor: r.actor,
      actorKind: r.actorKind,
      action: r.action,
      summary: r.summary,
      at: r.createdAt.toISOString(),
    }));
  }

  /** The name a caller is written down as (stock moves, tab entries, payments). */
  static actor(caller: Caller): string {
    return actorName(caller);
  }
}
