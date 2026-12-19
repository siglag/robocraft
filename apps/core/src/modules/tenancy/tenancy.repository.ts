import { type AuthIdentity } from '@friday/adapter-kit';
import { MemberRole } from '@friday/contracts';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma.service.js';

export interface TenantRecord {
  id: string;
  name: string;
  currency: string;
  timezone: string;
}
export interface MemberRecord {
  id: string;
  tenantId: string;
  role: MemberRole;
  displayName: string;
  locale: string;
}

const tenantSelect = { id: true, name: true, currency: true, timezone: true } as const;
const memberSelect = {
  id: true,
  tenantId: true,
  role: true,
  displayName: true,
  locale: true,
} as const;

/**
 * Tenancy is the one module that reads across tenants: it maps a signed-in identity to its tenant.
 * Every query here is keyed by the identity provider's ids.
 */
@Injectable()
export class TenancyRepository {
  constructor(private readonly prisma: PrismaService) {}

  findTenantByAuthOrg(authOrgId: string): Promise<TenantRecord | null> {
    return this.prisma.db.tenant.findUnique({ where: { authOrgId }, select: tenantSelect });
  }

  createTenant(identity: AuthIdentity): Promise<TenantRecord> {
    return this.prisma.db.tenant.create({
      data: { authOrgId: identity.orgId, name: identity.orgName ?? 'My business' },
      select: tenantSelect,
    });
  }

  async findMember(tenantId: string, authUserId: string): Promise<MemberRecord | null> {
    const m = await this.prisma.db.member.findUnique({
      where: { tenantId_authUserId: { tenantId, authUserId } },
      select: memberSelect,
    });
    return m as MemberRecord | null;
  }

  async createMember(
    tenantId: string,
    identity: AuthIdentity,
    role: MemberRole,
  ): Promise<MemberRecord> {
    const m = await this.prisma.db.member.create({
      data: { tenantId, authUserId: identity.userId, role, displayName: identity.name ?? 'Boss' },
      select: memberSelect,
    });
    return m as MemberRecord;
  }

  countMembers(tenantId: string): Promise<number> {
    return this.prisma.db.member.count({ where: { tenantId } });
  }

  async tenant(tenantId: string): Promise<TenantRecord> {
    return this.prisma.db.tenant.findUniqueOrThrow({
      where: { id: tenantId },
      select: tenantSelect,
    });
  }

  async member(tenantId: string, memberId: string): Promise<MemberRecord> {
    const m = await this.prisma.db.member.findFirstOrThrow({
      where: { id: memberId, tenantId },
      select: memberSelect,
    });
    return m as MemberRecord;
  }

  async members(tenantId: string, roles?: readonly MemberRole[]): Promise<MemberRecord[]> {
    const rows = await this.prisma.db.member.findMany({
      where: { tenantId, ...(roles ? { role: { in: [...roles] } } : {}) },
      select: memberSelect,
      orderBy: { createdAt: 'asc' },
    });
    return rows as MemberRecord[];
  }

  updateMember(
    tenantId: string,
    memberId: string,
    data: { displayName?: string; locale?: string; avatar?: string | null },
  ) {
    return this.prisma.db.member.updateMany({ where: { id: memberId, tenantId }, data });
  }

  /** Kept out of memberSelect: only the profile needs the picture. */
  async avatar(tenantId: string, memberId: string): Promise<string | null> {
    const m = await this.prisma.db.member.findFirst({
      where: { id: memberId, tenantId },
      select: { avatar: true },
    });
    return m?.avatar ?? null;
  }

  async upsertDevice(
    tenantId: string,
    memberId: string,
    d: { platform: string; pushToken: string; appVersion?: string | undefined },
  ): Promise<void> {
    await this.prisma.db.device.upsert({
      where: { pushToken: d.pushToken },
      create: {
        tenantId,
        memberId,
        platform: d.platform,
        pushToken: d.pushToken,
        appVersion: d.appVersion ?? null,
      },
      update: {
        tenantId,
        memberId,
        platform: d.platform,
        appVersion: d.appVersion ?? null,
        lastSeenAt: new Date(),
      },
    });
  }

  async deviceTokens(tenantId: string, memberId: string, platform?: string): Promise<string[]> {
    const rows = await this.prisma.db.device.findMany({
      where: { tenantId, memberId, ...(platform ? { platform } : {}) },
      select: { pushToken: true },
      orderBy: { lastSeenAt: 'desc' },
    });
    return rows.map((r) => r.pushToken);
  }

  async deleteDevice(pushToken: string): Promise<void> {
    await this.prisma.db.device.deleteMany({ where: { pushToken } });
  }
}
