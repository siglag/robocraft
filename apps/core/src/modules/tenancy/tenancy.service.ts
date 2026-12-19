import { type AuthIdentity } from '@friday/adapter-kit';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma.service.js';
import { type MemberRecord, TenancyRepository, type TenantRecord } from './tenancy.repository.js';

@Injectable()
export class TenancyService {
  constructor(
    private readonly repo: TenancyRepository,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Maps a signed-in identity to its tenant and member, creating them on first sign-in.
   * The first member of a new organisation becomes its owner.
   */
  async resolve(identity: AuthIdentity): Promise<{ tenant: TenantRecord; member: MemberRecord }> {
    const existing = await this.repo.findTenantByAuthOrg(identity.orgId);
    if (existing) {
      const member = await this.repo.findMember(existing.id, identity.userId);
      if (member) return { tenant: existing, member };
    }
    try {
      return await this.prisma.transaction(async () => {
        const tenant =
          (await this.repo.findTenantByAuthOrg(identity.orgId)) ??
          (await this.repo.createTenant(identity));
        const found = await this.repo.findMember(tenant.id, identity.userId);
        if (found) return { tenant, member: found };
        const first = (await this.repo.countMembers(tenant.id)) === 0;
        const role = first ? 'owner' : (identity.orgRole ?? 'staff');
        return { tenant, member: await this.repo.createMember(tenant.id, identity, role) };
      });
    } catch (error) {
      // Two first requests raced on the unique keys; the other one created the rows.
      const tenant = await this.repo.findTenantByAuthOrg(identity.orgId);
      const member = tenant ? await this.repo.findMember(tenant.id, identity.userId) : null;
      if (tenant && member) return { tenant, member };
      throw error;
    }
  }

  tenant(tenantId: string) {
    return this.repo.tenant(tenantId);
  }

  member(tenantId: string, memberId: string) {
    return this.repo.member(tenantId, memberId);
  }

  /** Members who may approve, owners first. */
  approvers(tenantId: string) {
    return this.repo.members(tenantId, ['owner', 'manager']);
  }

  owner(tenantId: string) {
    return this.repo.members(tenantId, ['owner']).then((m) => m[0] ?? null);
  }

  updateMember(
    tenantId: string,
    memberId: string,
    data: { displayName?: string; locale?: string; avatar?: string | null },
  ) {
    return this.repo.updateMember(tenantId, memberId, data);
  }

  avatar(tenantId: string, memberId: string) {
    return this.repo.avatar(tenantId, memberId);
  }

  registerDevice(
    tenantId: string,
    memberId: string,
    d: { platform: string; pushToken: string; appVersion?: string | undefined },
  ) {
    return this.repo.upsertDevice(tenantId, memberId, d);
  }

  deviceTokens(tenantId: string, memberId: string, platform?: string) {
    return this.repo.deviceTokens(tenantId, memberId, platform);
  }

  forgetDevice(pushToken: string) {
    return this.repo.deleteDevice(pushToken);
  }
}
