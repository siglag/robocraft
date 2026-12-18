import { ApprovalDto, ApprovalState, RiskTier } from '@friday/contracts';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma.service.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { needsScreenConfirmation, sourcesOf } from './approval.domain.js';

export interface ApprovalRecord {
  readonly id: string;
  readonly tenantId: string;
  readonly taskId: string;
  readonly toolCallId: string;
  readonly toolId: string;
  readonly state: ApprovalState;
  readonly riskTier: RiskTier;
  readonly summary: string;
  readonly amount: number | null;
  readonly currency: string | null;
  readonly urgency: 'normal' | 'high';
  readonly escalationStep: number;
  readonly expiresAt: Date;
  readonly createdAt: Date;
  /** The action's input, as the tool was asked to run it. */
  readonly input?: unknown;
  readonly toolState?: string;
  readonly toolError?: string | null;
}

type Row = {
  id: string;
  tenantId: string;
  taskId: string;
  toolCallId: string;
  state: string;
  riskTier: string;
  summary: string;
  amount: { toNumber(): number } | null;
  currency: string | null;
  urgency: string;
  escalationStep: number;
  expiresAt: Date;
  createdAt: Date;
  toolCall: { toolId: string; input: unknown; state: string; error: string | null };
};

const include = {
  toolCall: { select: { toolId: true, input: true, state: true, error: true } },
} as const;

const toRecord = (r: Row): ApprovalRecord => ({
  id: r.id,
  tenantId: r.tenantId,
  taskId: r.taskId,
  toolCallId: r.toolCallId,
  toolId: r.toolCall.toolId,
  state: r.state as ApprovalState,
  riskTier: r.riskTier as RiskTier,
  summary: r.summary,
  amount: r.amount === null ? null : r.amount.toNumber(),
  currency: r.currency,
  urgency: r.urgency as 'normal' | 'high',
  escalationStep: r.escalationStep,
  expiresAt: r.expiresAt,
  createdAt: r.createdAt,
  input: r.toolCall.input,
  toolState: r.toolCall.state,
  toolError: r.toolCall.error,
});

/** "fromAddress" → "From address": a field name as a person would say it. */
const labelOf = (key: string) => {
  const words = key
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const textOf = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (Array.isArray(v) && v.every((x) => typeof x !== 'object' || x === null))
    return v.length ? v.join(', ') : null;
  return JSON.stringify(v, null, 2);
};

/** The action's fields, in full, for the owner to read before deciding. */
export function detailsOf(input: unknown): { label: string; value: string }[] {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    const v = textOf(input);
    return v ? [{ label: 'Details', value: v }] : [];
  }
  return Object.entries(input as Record<string, unknown>).flatMap(([k, v]) => {
    const value = textOf(v);
    return value ? [{ label: labelOf(k), value: value.slice(0, 20_000) }] : [];
  });
}

const outcomeOf = (a: ApprovalRecord): string | null =>
  a.toolState === 'Succeeded'
    ? 'Done'
    : a.toolState === 'Failed'
      ? `Failed: ${a.toolError ?? 'unknown error'}`
      : null;

export const toApprovalDto = (a: ApprovalRecord): ApprovalDto => ({
  id: a.id,
  state: a.state,
  riskTier: a.riskTier,
  toolId: a.toolId,
  summary: a.summary,
  amount: a.amount,
  currency: a.currency,
  needsConfirmation: needsScreenConfirmation(a.riskTier),
  createdAt: a.createdAt.toISOString(),
  expiresAt: a.expiresAt.toISOString(),
  details: detailsOf(a.input),
  outcome: outcomeOf(a),
});

@Injectable()
export class ApprovalsRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContext,
  ) {}

  async create(data: {
    toolCallId: string;
    taskId: string;
    riskTier: RiskTier;
    summary: string;
    amount: number | null;
    currency: string | null;
    urgency: 'normal' | 'high';
    expiresAt: Date;
  }): Promise<ApprovalRecord> {
    const r = await this.prisma.db.approval.create({
      data: { ...data, tenantId: this.tenant.tenantId, state: 'Pending' },
      include,
    });
    return toRecord(r);
  }

  async find(id: string): Promise<ApprovalRecord | null> {
    const r = await this.prisma.db.approval.findFirst({
      where: { id, tenantId: this.tenant.tenantId },
      include,
    });
    return r ? toRecord(r) : null;
  }

  async list(states: readonly ApprovalState[], limit = 100): Promise<ApprovalRecord[]> {
    const rows = await this.prisma.db.approval.findMany({
      where: { tenantId: this.tenant.tenantId, state: { in: [...states] } },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include,
    });
    return rows.map(toRecord);
  }

  /**
   * Moves to `to` only from a state that allows it. Returns false if another decision got there
   * first, so two people tapping Approve and Reject at once can't both win.
   */
  async transition(
    id: string,
    to: ApprovalState,
    extra: { decidedBy?: string; channel?: string; escalationStep?: number } = {},
  ): Promise<boolean> {
    const terminal = to === 'Approved' || to === 'Rejected' || to === 'Expired';
    const { count } = await this.prisma.db.approval.updateMany({
      where: { id, tenantId: this.tenant.tenantId, state: { in: sourcesOf(to) } },
      data: {
        state: to,
        ...(extra.decidedBy ? { decidedBy: extra.decidedBy } : {}),
        ...(extra.channel ? { channel: extra.channel } : {}),
        ...(extra.escalationStep !== undefined ? { escalationStep: extra.escalationStep } : {}),
        ...(terminal ? { decidedAt: new Date() } : {}),
      },
    });
    return count === 1;
  }

  async setStep(id: string, escalationStep: number): Promise<void> {
    await this.prisma.db.approval.updateMany({
      where: { id, tenantId: this.tenant.tenantId },
      data: { escalationStep },
    });
  }
}
