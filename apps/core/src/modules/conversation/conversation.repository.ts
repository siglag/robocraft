import type { ActivityItem, Attachment, MessageDto } from '@friday/contracts';
import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../platform/prisma.service.js';
import { TenantContext } from '../../platform/tenant-context.js';

type Role = MessageDto['role'];

/** What a reply keeps about the turn that made it (message.data). */
export interface ReplyMeta {
  activity?: ActivityItem[];
  durationMs?: number;
  stopped?: boolean;
  /** Pictures and files on the message (the owner's, or ones Friday showed). */
  attachments?: Attachment[];
}

const toDto = (m: {
  id: string;
  threadId: string;
  role: string;
  text: string;
  data?: unknown;
  createdAt: Date;
}): MessageDto => {
  const meta = (m.data ?? {}) as ReplyMeta;
  return {
    id: m.id,
    threadId: m.threadId,
    role: m.role as Role,
    text: m.text,
    createdAt: m.createdAt.toISOString(),
    ...(meta.activity?.length ? { activity: meta.activity } : {}),
    ...(typeof meta.durationMs === 'number' ? { durationMs: meta.durationMs } : {}),
    ...(meta.stopped ? { stopped: true } : {}),
    ...(meta.attachments?.length ? { attachments: meta.attachments } : {}),
  };
};

@Injectable()
export class ConversationRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContext,
  ) {}

  /** Each member has one ongoing chat with Friday. */
  async defaultThread(memberId: string): Promise<string> {
    const tenantId = this.tenant.tenantId;
    const found = await this.prisma.db.thread.findFirst({
      where: { tenantId, memberId, kind: 'chat' },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
    });
    if (found) return found.id;
    const created = await this.prisma.db.thread.create({
      data: { tenantId, memberId, kind: 'chat' },
      select: { id: true },
    });
    return created.id;
  }

  async createThread(
    memberId: string | null,
    kind: 'chat' | 'call' | 'system',
    title?: string,
  ): Promise<string> {
    const t = await this.prisma.db.thread.create({
      data: { tenantId: this.tenant.tenantId, memberId, kind, title: title ?? null },
      select: { id: true },
    });
    return t.id;
  }

  async threadOwner(threadId: string): Promise<{ memberId: string | null; kind: string } | null> {
    return this.prisma.db.thread.findFirst({
      where: { id: threadId, tenantId: this.tenant.tenantId },
      select: { memberId: true, kind: true },
    });
  }

  async add(
    threadId: string,
    role: Role,
    text: string,
    id?: string,
    meta?: ReplyMeta,
  ): Promise<MessageDto> {
    const m = await this.prisma.db.message.create({
      data: {
        ...(id ? { id } : {}),
        tenantId: this.tenant.tenantId,
        threadId,
        role,
        text,
        ...(meta ? { data: meta as unknown as Prisma.InputJsonValue } : {}),
      },
    });
    return toDto(m);
  }

  /** Rewrites a message's text, e.g. when a spoken sentence arrives in pieces. */
  async setText(id: string, text: string): Promise<void> {
    await this.prisma.db.message.updateMany({
      where: { id, tenantId: this.tenant.tenantId },
      data: { text },
    });
  }

  /** Moves messages to now: queued ones belong where Friday takes them up, not where sent. */
  async touch(ids: readonly string[]): Promise<MessageDto[]> {
    const now = new Date();
    await this.prisma.db.message.updateMany({
      where: { id: { in: [...ids] }, tenantId: this.tenant.tenantId },
      data: { createdAt: now },
    });
    const rows = await this.prisma.db.message.findMany({
      where: { id: { in: [...ids] }, tenantId: this.tenant.tenantId },
      orderBy: { id: 'asc' },
    });
    return rows.map(toDto);
  }

  /** Newest `limit` messages, oldest first. */
  async recent(threadId: string, limit: number, before?: Date): Promise<MessageDto[]> {
    const rows = await this.prisma.db.message.findMany({
      where: {
        threadId,
        tenantId: this.tenant.tenantId,
        ...(before ? { createdAt: { lt: before } } : {}),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    });
    return rows.reverse().map(toDto);
  }
}
