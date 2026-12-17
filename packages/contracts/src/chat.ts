import { z } from 'zod';
import { ApprovalDto, ApprovalState, MessageDto } from './api.js';
import { OnboardingProgressDto } from './onboarding.js';

/** WebSocket events between app/web clients and core (docs/architecture/flows.md §1). */
export const ClientToServer = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('message.send'),
    threadId: z.uuid(),
    clientMessageId: z.string().min(1).max(100),
    text: z.string().min(1).max(8000),
  }),
  z.object({ type: z.literal('message.cancel'), threadId: z.uuid() }),
  z.object({ type: z.literal('ping') }),
]);
export type ClientToServer = z.infer<typeof ClientToServer>;

export const ServerToClient = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), memberId: z.uuid() }),
  z.object({ type: z.literal('pong') }),
  /** The user's message was stored. */
  z.object({
    type: z.literal('message.accepted'),
    clientMessageId: z.string(),
    message: MessageDto,
  }),
  z.object({
    type: z.literal('message.delta'),
    threadId: z.uuid(),
    messageId: z.uuid(),
    text: z.string(),
  }),
  z.object({ type: z.literal('message.done'), threadId: z.uuid(), message: MessageDto }),
  /** A message Friday posted on its own: a result after an approval, a scheduled report, a notice. */
  z.object({ type: z.literal('message.created'), message: MessageDto }),
  z.object({ type: z.literal('approval.requested'), approval: ApprovalDto }),
  z.object({ type: z.literal('approval.updated'), approvalId: z.uuid(), state: ApprovalState }),
  /** During a call: show the Confirm button behind device unlock (ADR-0009). */
  z.object({
    type: z.literal('approval.confirm'),
    approval: ApprovalDto,
    callSessionId: z.uuid().nullable(),
  }),
  z.object({
    type: z.literal('call.incoming'),
    callSessionId: z.uuid(),
    reason: z.string(),
    approvalId: z.uuid().nullable(),
  }),
  z.object({
    type: z.literal('call.updated'),
    callSessionId: z.uuid(),
    state: z.enum(['Created', 'Ringing', 'Connected', 'Missed', 'Declined', 'Ended']),
  }),
  z.object({ type: z.literal('onboarding.updated'), progress: OnboardingProgressDto }),
  /** The stock list or its orders changed (by Friday or another member): refetch. */
  z.object({ type: z.literal('inventory.updated') }),
  z.object({ type: z.literal('market.updated') }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
]);
export type ServerToClient = z.infer<typeof ServerToClient>;
