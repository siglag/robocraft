import {
  type MarketEntryDto,
  type MarketEntryInput,
  type MarketEntryPatch,
  type MarketEventDto,
  type MarketEventKind,
  MarketFact,
  type MarketKind,
} from '@friday/contracts';
import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import { iso } from '../../platform/http.js';
import { PrismaService } from '../../platform/prisma.service.js';
import { TenantContext } from '../../platform/tenant-context.js';

/** A research task that hasn't reported back in this long is taken as dead. */
const RESEARCH_STALE_MS = 30 * 60_000;

interface Row {
  id: string;
  kind: string;
  name: string;
  website: string | null;
  phone: string | null;
  email: string | null;
  location: string | null;
  summary: string | null;
  facts: unknown;
  notes: string | null;
  stage: string | null;
  tags: string[];
  source: string;
  researchingSince: Date | null;
  researchedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Empty text clears a field. */
const blank = (v: string | null | undefined): string | null => v?.trim() || null;

/** The fields of an input or patch that were given, ready for Prisma. */
function fields(input: MarketEntryPatch) {
  return {
    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
    ...(input.website !== undefined ? { website: blank(input.website) } : {}),
    ...(input.phone !== undefined ? { phone: blank(input.phone) } : {}),
    ...(input.email !== undefined ? { email: blank(input.email) } : {}),
    ...(input.location !== undefined ? { location: blank(input.location) } : {}),
    ...(input.summary !== undefined ? { summary: blank(input.summary) } : {}),
    ...(input.facts !== undefined ? { facts: input.facts as Prisma.InputJsonValue } : {}),
    ...(input.notes !== undefined ? { notes: blank(input.notes) } : {}),
    ...(input.stage !== undefined ? { stage: blank(input.stage) } : {}),
    ...(input.tags !== undefined ? { tags: [...new Set(input.tags.map((t) => t.trim()))] } : {}),
  };
}

@Injectable()
export class MarketRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContext,
  ) {}

  /** Newest first. `query` matches name, summary, notes, location, stage and tags. */
  async list(kind?: MarketKind, query?: string, limit = 200): Promise<MarketEntryDto[]> {
    const q = query?.trim();
    const contains = (field: string) => ({ [field]: { contains: q, mode: 'insensitive' } });
    const rows = await this.prisma.db.marketEntry.findMany({
      where: {
        tenantId: this.tenant.tenantId,
        ...(kind ? { kind } : {}),
        ...(q
          ? {
              OR: [
                contains('name'),
                contains('summary'),
                contains('notes'),
                contains('location'),
                contains('stage'),
                contains('website'),
                { tags: { has: q.toLowerCase() } },
              ],
            }
          : {}),
      },
      orderBy: { updatedAt: 'desc' },
      take: limit,
    });
    return rows.map(toDto);
  }

  async get(id: string): Promise<MarketEntryDto | null> {
    const row = await this.prisma.db.marketEntry.findFirst({
      where: { id, tenantId: this.tenant.tenantId },
    });
    return row ? toDto(row) : null;
  }

  /** The entry of this kind with this name, ignoring case. */
  async byName(kind: MarketKind, name: string): Promise<MarketEntryDto | null> {
    const row = await this.prisma.db.marketEntry.findFirst({
      where: {
        tenantId: this.tenant.tenantId,
        kind,
        name: { equals: name.trim(), mode: 'insensitive' },
      },
    });
    return row ? toDto(row) : null;
  }

  async names(kind: MarketKind): Promise<string[]> {
    const rows = await this.prisma.db.marketEntry.findMany({
      where: { tenantId: this.tenant.tenantId, kind },
      select: { name: true },
      orderBy: { name: 'asc' },
    });
    return rows.map((r) => r.name);
  }

  async counts(): Promise<Record<MarketKind, number>> {
    const rows = await this.prisma.db.marketEntry.groupBy({
      by: ['kind'],
      where: { tenantId: this.tenant.tenantId },
      _count: { _all: true },
    });
    const out: Record<MarketKind, number> = { client: 0, lead: 0, competitor: 0 };
    for (const r of rows) out[r.kind as MarketKind] = r._count._all;
    return out;
  }

  async create(input: MarketEntryInput, source: 'owner' | 'friday'): Promise<MarketEntryDto> {
    const row = await this.prisma.db.marketEntry.create({
      data: {
        tenantId: this.tenant.tenantId,
        kind: input.kind,
        source,
        ...fields(input),
        name: input.name.trim(),
        ...(source === 'friday' && input.summary ? { researchedAt: new Date() } : {}),
      },
    });
    return toDto(row);
  }

  async update(
    id: string,
    patch: MarketEntryPatch,
    research?: 'started' | 'finished',
  ): Promise<MarketEntryDto | null> {
    const found = await this.get(id);
    if (!found) return null;
    const row = await this.prisma.db.marketEntry.update({
      where: { id },
      data: {
        ...fields(patch),
        ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
        ...(research === 'started' ? { researchingSince: new Date() } : {}),
        ...(research === 'finished' ? { researchingSince: null, researchedAt: new Date() } : {}),
      },
    });
    return toDto(row);
  }

  async remove(id: string): Promise<boolean> {
    const r = await this.prisma.db.marketEntry.deleteMany({
      where: { id, tenantId: this.tenant.tenantId },
    });
    return r.count > 0;
  }

  /** A client's history, newest first. */
  async events(entryId: string, limit = 50): Promise<MarketEventDto[]> {
    const rows = await this.prisma.db.marketEvent.findMany({
      where: { entryId, tenantId: this.tenant.tenantId },
      orderBy: { at: 'desc' },
      take: limit,
    });
    return rows.map(eventDto);
  }

  async addEvent(
    entryId: string,
    kind: MarketEventKind,
    text: string,
    source: MarketEventDto['source'],
    tenantId = this.tenant.tenantId,
  ): Promise<MarketEventDto> {
    const row = await this.prisma.db.marketEvent.create({
      data: { tenantId, entryId, kind, text: text.trim().slice(0, 4000), source },
    });
    // Touch the entry so the most recently active clients list first.
    await this.prisma.db.marketEntry.updateMany({
      where: { id: entryId, tenantId },
      data: { updatedAt: new Date() },
    });
    return eventDto(row);
  }

  /** Entries with any of these phone numbers or emails (compared by `key`). */
  async byAddress(
    tenantId: string,
    keys: readonly string[],
    key: (raw: string) => string,
  ): Promise<{ id: string; name: string }[]> {
    if (keys.length === 0) return [];
    const rows = await this.prisma.db.marketEntry.findMany({
      where: { tenantId, OR: [{ phone: { not: null } }, { email: { not: null } }] },
      select: { id: true, name: true, phone: true, email: true },
    });
    return rows.filter(
      (r) => (r.phone && keys.includes(key(r.phone))) || (r.email && keys.includes(key(r.email))),
    );
  }

  async memberIds(): Promise<string[]> {
    const rows = await this.prisma.db.member.findMany({
      where: { tenantId: this.tenant.tenantId },
      select: { id: true },
    });
    return rows.map((r) => r.id);
  }
}

const Facts = z.array(MarketFact).catch([]);

const eventDto = (r: {
  id: string;
  kind: string;
  text: string;
  source: string;
  at: Date;
}): MarketEventDto => ({
  id: r.id,
  kind: r.kind as MarketEventKind,
  text: r.text,
  source: r.source as MarketEventDto['source'],
  at: r.at.toISOString(),
});

export function toDto(r: Row): MarketEntryDto {
  return {
    id: r.id,
    kind: r.kind as MarketKind,
    name: r.name,
    website: r.website,
    phone: r.phone,
    email: r.email,
    location: r.location,
    summary: r.summary,
    facts: Facts.parse(r.facts),
    notes: r.notes,
    stage: r.stage,
    tags: r.tags,
    source: r.source === 'friday' ? 'friday' : 'owner',
    researching:
      r.researchingSince !== null && Date.now() - r.researchingSince.getTime() < RESEARCH_STALE_MS,
    researchedAt: r.researchedAt ? iso(r.researchedAt) : null,
    createdAt: iso(r.createdAt),
    updatedAt: iso(r.updatedAt),
  };
}
