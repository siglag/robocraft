import { type LlmMessage } from '@friday/adapter-kit';
import { RiskTier } from '@friday/contracts';
import { Injectable } from '@nestjs/common';
import { type TaskInfo } from '../../platform/agent-extensions.js';
import { PrismaService } from '../../platform/prisma.service.js';
import { TenantContext } from '../../platform/tenant-context.js';

export type TaskState = 'Queued' | 'Running' | 'WaitingApproval' | 'Done' | 'Failed' | 'Cancelled';

export interface TaskRecord extends TaskInfo {
  readonly state: TaskState;
  readonly goal: string;
  readonly threadId: string | null;
  readonly transcript: LlmMessage[];
}

export interface ToolCallRecord {
  readonly id: string;
  readonly taskId: string;
  readonly callId: string;
  readonly toolId: string;
  readonly riskTier: RiskTier;
  readonly input: unknown;
  readonly state: string;
}

type TaskRow = {
  id: string;
  tenantId: string;
  memberId: string | null;
  threadId: string | null;
  callSessionId: string | null;
  origin: string;
  profile: string;
  state: string;
  goal: string;
  transcript: unknown;
};

const toTask = (t: TaskRow): TaskRecord => ({
  taskId: t.id,
  tenantId: t.tenantId,
  memberId: t.memberId,
  threadId: t.threadId,
  callSessionId: t.callSessionId,
  origin: t.origin as TaskInfo['origin'],
  profile: t.profile as TaskInfo['profile'],
  state: t.state as TaskState,
  goal: t.goal,
  transcript: (t.transcript ?? []) as LlmMessage[],
});

@Injectable()
export class TaskRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContext,
  ) {}

  async create(data: {
    memberId: string | null;
    threadId: string | null;
    callSessionId?: string | null;
    origin: TaskInfo['origin'];
    profile: TaskInfo['profile'];
    goal: string;
  }): Promise<TaskRecord> {
    const t = await this.prisma.db.task.create({
      data: {
        tenantId: this.tenant.tenantId,
        memberId: data.memberId,
        threadId: data.threadId,
        callSessionId: data.callSessionId ?? null,
        origin: data.origin,
        profile: data.profile,
        goal: data.goal.slice(0, 2000),
        state: 'Running',
      },
    });
    return toTask(t);
  }

  async find(id: string): Promise<TaskRecord | null> {
    const t = await this.prisma.db.task.findFirst({
      where: { id, tenantId: this.tenant.tenantId },
    });
    return t ? toTask(t) : null;
  }

  async findByCall(callSessionId: string): Promise<TaskRecord | null> {
    const t = await this.prisma.db.task.findFirst({
      where: { callSessionId, tenantId: this.tenant.tenantId },
    });
    return t ? toTask(t) : null;
  }

  async save(
    id: string,
    data: { state?: TaskState; transcript?: LlmMessage[]; error?: string | null },
  ): Promise<void> {
    await this.prisma.db.task.updateMany({
      where: { id, tenantId: this.tenant.tenantId },
      data: {
        ...(data.state ? { state: data.state } : {}),
        ...(data.transcript ? { transcript: JSON.parse(JSON.stringify(data.transcript)) } : {}),
        ...(data.error !== undefined ? { error: data.error } : {}),
      },
    });
  }

  async createToolCall(data: {
    taskId: string;
    callId: string;
    toolId: string;
    riskTier: RiskTier;
    input: unknown;
    state: string;
  }): Promise<ToolCallRecord> {
    const r = await this.prisma.db.toolCall.create({
      data: {
        ...data,
        tenantId: this.tenant.tenantId,
        input: JSON.parse(JSON.stringify(data.input ?? null)),
      },
    });
    return { ...r, riskTier: r.riskTier as RiskTier };
  }

  async findToolCall(id: string): Promise<ToolCallRecord | null> {
    const r = await this.prisma.db.toolCall.findFirst({
      where: { id, tenantId: this.tenant.tenantId },
    });
    return r ? { ...r, riskTier: r.riskTier as RiskTier } : null;
  }

  /** Atomically claims a WaitingApproval tool call so duplicate resumes cannot run it twice. */
  async claimToolCall(id: string): Promise<boolean> {
    const { count } = await this.prisma.db.toolCall.updateMany({
      where: { id, tenantId: this.tenant.tenantId, state: 'WaitingApproval' },
      data: { state: 'Running' },
    });
    return count === 1;
  }

  async finishToolCall(
    id: string,
    state: 'Succeeded' | 'Failed' | 'Rejected',
    output: unknown,
    error?: string,
  ) {
    await this.prisma.db.toolCall.updateMany({
      where: { id, tenantId: this.tenant.tenantId },
      data: { state, output: JSON.parse(JSON.stringify(output ?? null)), error: error ?? null },
    });
  }

  async openApprovalsOf(taskId: string): Promise<number> {
    return this.prisma.db.approval.count({
      where: {
        taskId,
        tenantId: this.tenant.tenantId,
        state: { in: ['Pending', 'Notified', 'Ringing', 'Confirming'] },
      },
    });
  }
}
