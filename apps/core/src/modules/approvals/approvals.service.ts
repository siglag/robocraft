import { ApprovalState, RiskTier } from '@friday/contracts';
import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Clock } from '../../platform/clock.js';
import { APP_CONFIG, AppConfig } from '../../platform/config.js';
import { OutboxService } from '../../platform/outbox.service.js';
import { PrismaService } from '../../platform/prisma.service.js';
import { RealtimeHub } from '../../platform/realtime-hub.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { AuditService } from '../audit/audit.service.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { needsScreenConfirmation, OPEN } from './approval.domain.js';
import { type ApprovalRecord, ApprovalsRepository, toApprovalDto } from './approvals.repository.js';

export interface ApprovalRequest {
  readonly toolCallId: string;
  readonly taskId: string;
  readonly riskTier: RiskTier;
  readonly summary: string;
  readonly amount: number | null;
  readonly currency: string | null;
}

export type VoiceDecisionResult = 'Approved' | 'Rejected' | 'Confirming';

@Injectable()
export class ApprovalsService {
  constructor(
    private readonly repo: ApprovalsRepository,
    private readonly prisma: PrismaService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly hub: RealtimeHub,
    private readonly tenancy: TenancyService,
    private readonly tenant: TenantContext,
    private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** Creates an approval for a suspended tool call. Must run inside the caller's transaction. */
  async request(req: ApprovalRequest): Promise<ApprovalRecord> {
    const high = req.riskTier === 'T2_FINANCIAL' || req.riskTier === 'T3_LEGAL_IRREVERSIBLE';
    const approval = await this.repo.create({
      ...req,
      urgency: high ? 'high' : 'normal',
      expiresAt: new Date(this.clock.now().getTime() + this.config.APPROVAL_TTL_HOURS * 3_600_000),
    });
    await this.outbox.publish({
      type: 'ApprovalRequested',
      tenantId: approval.tenantId,
      approvalId: approval.id,
    });
    await this.audit.record(
      'approval.requested',
      { approvalId: approval.id, summary: req.summary },
      'friday',
    );
    return approval;
  }

  find(id: string) {
    return this.repo.find(id);
  }

  async get(id: string): Promise<ApprovalRecord> {
    const a = await this.repo.find(id);
    if (!a) throw new NotFoundException('No such approval');
    return a;
  }

  list(open: boolean) {
    return this.repo.list(
      open
        ? OPEN
        : ['Pending', 'Notified', 'Ringing', 'Confirming', 'Approved', 'Rejected', 'Expired'],
    );
  }

  /** A decision on a screen (app or web). The screen tap is itself the confirmation. */
  async decide(
    id: string,
    decision: 'approve' | 'reject',
    memberId: string,
    channel: 'app' | 'web' | 'push',
  ) {
    return this.#finish(id, decision === 'approve' ? 'Approved' : 'Rejected', memberId, channel);
  }

  /**
   * A decision spoken on a call (ADR-0009). "No" always rejects. "Yes" approves small actions,
   * but money and legal actions move to Confirming and wait for a tap behind device unlock.
   */
  async decideByVoice(
    id: string,
    decision: 'approve' | 'reject',
    memberId: string,
    callSessionId: string | null,
  ) {
    const approval = await this.get(id);
    const member = await this.tenancy.member(approval.tenantId, memberId);
    if (member.role === 'staff')
      throw new BadRequestException('Only owners and managers can decide approvals');
    if (decision === 'reject') {
      await this.#finish(id, 'Rejected', memberId, 'voice');
      return 'Rejected' satisfies VoiceDecisionResult;
    }
    if (!needsScreenConfirmation(approval.riskTier)) {
      await this.#finish(id, 'Approved', memberId, 'voice');
      return 'Approved' satisfies VoiceDecisionResult;
    }
    const moved = await this.repo.transition(id, 'Confirming', {
      decidedBy: memberId,
      channel: 'voice',
    });
    if (!moved) throw new ConflictException(`Approval is already ${(await this.get(id)).state}`);
    await this.audit.record('approval.confirming', { approvalId: id, callSessionId });
    const updated = await this.get(id);
    this.hub.send(memberId, {
      type: 'approval.confirm',
      approval: toApprovalDto(updated),
      callSessionId,
    });
    await this.#broadcast(updated.tenantId, id, 'Confirming');
    return 'Confirming' satisfies VoiceDecisionResult;
  }

  /** The on-screen tap after a spoken "yes" (behind BiometricPrompt on Android). */
  async confirm(id: string, memberId: string, decision: 'approve' | 'reject' = 'approve') {
    const approval = await this.get(id);
    if (approval.state !== 'Confirming')
      throw new BadRequestException(`Approval is ${approval.state}, not Confirming`);
    return this.#finish(id, decision === 'approve' ? 'Approved' : 'Rejected', memberId, 'app');
  }

  async expire(id: string): Promise<boolean> {
    const a = await this.repo.find(id);
    if (!a || this.clock.now() < a.expiresAt) return false;
    return (await this.#finish(id, 'Expired', null, null, false)) !== null;
  }

  /** Escalation bookkeeping: Pending → Notified, Notified → Ringing, Ringing → Notified (missed call). */
  async mark(id: string, to: 'Notified' | 'Ringing', step: number): Promise<boolean> {
    const moved = await this.repo.transition(id, to, { escalationStep: step });
    if (!moved) await this.repo.setStep(id, step);
    if (moved) await this.#broadcast(this.tenant.tenantId, id, to);
    return moved;
  }

  async #finish(
    id: string,
    to: 'Approved' | 'Rejected' | 'Expired',
    memberId: string | null,
    channel: string | null,
    strict = true,
  ): Promise<ApprovalRecord | null> {
    const approval = await this.get(id);
    if (memberId) {
      const member = await this.tenancy.member(approval.tenantId, memberId);
      if (member.role === 'staff')
        throw new BadRequestException('Only owners and managers can decide approvals');
    }
    const moved = await this.prisma.transaction(async () => {
      const ok = await this.repo.transition(id, to, {
        ...(memberId ? { decidedBy: memberId } : {}),
        ...(channel ? { channel } : {}),
      });
      if (!ok) return false;
      await this.outbox.publish({
        type: 'ApprovalDecided',
        tenantId: approval.tenantId,
        approvalId: id,
        state: to,
      });
      await this.audit.record(`approval.${to.toLowerCase()}`, {
        approvalId: id,
        channel,
        summary: approval.summary,
      });
      return true;
    });
    if (!moved) {
      if (!strict) return null;
      throw new ConflictException(`Approval is already ${(await this.get(id)).state}`);
    }
    await this.#broadcast(approval.tenantId, id, to);
    return this.get(id);
  }

  async #broadcast(tenantId: string, approvalId: string, state: ApprovalState): Promise<void> {
    for (const m of await this.tenancy.approvers(tenantId)) {
      this.hub.send(m.id, { type: 'approval.updated', approvalId, state });
    }
  }
}
