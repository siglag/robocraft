import { z } from 'zod';
import { ActivityItem, ApprovalDto, ApprovalState, MessageDto } from './api.js';
import { OnboardingProgressDto } from './onboarding.js';

export const SendMode = z.enum(['steer', 'queue', 'restart']);
export type SendMode = z.infer<typeof SendMode>;

/** WebSocket events between app/web clients and core (docs/architecture/flows.md §1). */
export const ClientToServer = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('message.send'),
      threadId: z.uuid(),
      clientMessageId: z.string().min(1).max(100),
      text: z.string().max(8000),
      /** Files uploaded first with POST /files, by id. */
      attachments: z.array(z.uuid()).max(10).optional(),
      /**
       * While Friday works: `steer` (default) reads it before its next step; `queue` answers it
       * after this turn; `restart` stops the turn and starts over with it.
       */
      mode: SendMode.optional(),
    })
    .refine((m) => m.text.trim().length > 0 || (m.attachments?.length ?? 0) > 0, {
      message: 'Write something or attach a file',
    }),
  z.object({ type: z.literal('message.cancel'), threadId: z.uuid() }),
  z.object({ type: z.literal('ping') }),
]);
export type ClientToServer = z.infer<typeof ClientToServer>;

export const ServerToClient = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready'), memberId: z.uuid() }),
  z.object({ type: z.literal('pong') }),
  /**
   * The user's message was stored. `queued`: Friday is mid-turn, so it reads this between its
   * steps (steering) or right after, instead of starting over.
   */
  z.object({
    type: z.literal('message.accepted'),
    clientMessageId: z.string(),
    message: MessageDto,
    queued: z.boolean().optional(),
    mode: SendMode.optional(),
  }),
  /** Friday started working on the thread; `turnId` is also the id its reply will have. */
  z.object({
    type: z.literal('turn.started'),
    threadId: z.uuid(),
    turnId: z.uuid(),
    startedAt: z.iso.datetime(),
  }),
  /** A step started or changed (upsert by item id). */
  z.object({
    type: z.literal('turn.activity'),
    threadId: z.uuid(),
    turnId: z.uuid(),
    item: ActivityItem,
  }),
  /** Friday read messages sent while it worked, and carries on with them in mind. */
  z.object({
    type: z.literal('turn.steered'),
    threadId: z.uuid(),
    turnId: z.uuid(),
    messageIds: z.array(z.uuid()),
  }),
  /** A turn in progress, for a client that just (re)connected. */
  z.object({
    type: z.literal('turn.snapshot'),
    threadId: z.uuid(),
    turnId: z.uuid(),
    startedAt: z.iso.datetime(),
    text: z.string(),
    activity: z.array(ActivityItem),
    queued: z.array(z.uuid()),
    /** How each queued message waits, by id (missing: steer). */
    queuedModes: z.record(z.string(), SendMode).optional(),
  }),
  z.object({
    type: z.literal('message.delta'),
    threadId: z.uuid(),
    messageId: z.uuid(),
    text: z.string(),
  }),
  /** The turn ended: Friday's stored reply (`stopped` when the owner interrupted it). */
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
