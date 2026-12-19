import { z } from 'zod';
import { RiskTier } from './policy.js';

/** REST shapes shared by core, web and mobile. */

export const MemberRole = z.enum(['owner', 'manager', 'staff']);
export type MemberRole = z.infer<typeof MemberRole>;

export const MeDto = z.object({
  tenant: z.object({ id: z.uuid(), name: z.string(), currency: z.string(), timezone: z.string() }),
  member: z.object({
    id: z.uuid(),
    role: MemberRole,
    displayName: z.string(),
    locale: z.string(),
    /** Profile picture as a data URL, or null for initials. */
    avatar: z.string().nullable(),
  }),
  defaultThreadId: z.uuid(),
});
export type MeDto = z.infer<typeof MeDto>;

/**
 * One step of Friday's work in a chat turn: a tool it used, shown live while it works and kept
 * on the reply afterwards ("Searched the web for …", "Ran ls -la").
 */
export const ActivityItem = z.object({
  id: z.string(),
  toolId: z.string(),
  /** What it did, in words: the tool's own description of the call when it has one. */
  title: z.string(),
  /** The key input (a command, a query, an address), shown smaller. */
  detail: z.string().nullable(),
  status: z.enum(['running', 'done', 'error', 'waiting', 'background', 'cancelled']),
  /** Why it failed, or what it is waiting for. */
  note: z.string().nullable(),
  startedAt: z.iso.datetime(),
  endedAt: z.iso.datetime().nullable(),
});
export type ActivityItem = z.infer<typeof ActivityItem>;

/**
 * A file on a message: a picture, a PDF, a recording. `url` is a signed path on the API
 * (prefix it with the API's address); it works in an <img> without a token.
 */
export const Attachment = z.object({
  id: z.uuid(),
  name: z.string(),
  mime: z.string(),
  size: z.number().int().nonnegative(),
  url: z.string(),
});
export type Attachment = z.infer<typeof Attachment>;

/** What kind of preview a file gets. */
export const mediaKind = (mime: string): 'image' | 'video' | 'audio' | 'file' =>
  /^image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml)$/.test(mime)
    ? 'image'
    : mime.startsWith('video/')
      ? 'video'
      : mime.startsWith('audio/')
        ? 'audio'
        : 'file';

export const MessageDto = z.object({
  id: z.uuid(),
  threadId: z.uuid(),
  role: z.enum(['user', 'assistant', 'notice']),
  text: z.string(),
  createdAt: z.iso.datetime(),
  /** Friday's replies: the steps it took to get there. */
  activity: z.array(ActivityItem).optional(),
  /** Friday's replies: how long the turn took. */
  durationMs: z.number().int().nonnegative().optional(),
  /** Friday's replies: the owner stopped it before it finished. */
  stopped: z.boolean().optional(),
  /** Pictures and files on the message, the owner's or Friday's. */
  attachments: z.array(Attachment).optional(),
});
export type MessageDto = z.infer<typeof MessageDto>;

export const ApprovalState = z.enum([
  'Pending',
  'Notified',
  'Ringing',
  'Confirming',
  'Approved',
  'Rejected',
  'Expired',
]);
export type ApprovalState = z.infer<typeof ApprovalState>;

export const ApprovalDto = z.object({
  id: z.uuid(),
  state: ApprovalState,
  riskTier: RiskTier,
  toolId: z.string(),
  summary: z.string(),
  amount: z.number().nullable(),
  currency: z.string().nullable(),
  /** True when approving needs on-screen confirmation (T2/T3, ADR-0009). */
  needsConfirmation: z.boolean(),
  createdAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
  /** Everything Friday asks to do, in full: each field of the action (To, Text, Files…). */
  details: z.array(z.object({ label: z.string(), value: z.string() })).optional(),
  /** Once decided: what happened when it ran (done, or the error). */
  outcome: z.string().nullable().optional(),
});
export type ApprovalDto = z.infer<typeof ApprovalDto>;

export const DecisionBody = z.object({
  decision: z.enum(['approve', 'reject']),
  channel: z.enum(['app', 'web']).default('web'),
});
export type DecisionBody = z.infer<typeof DecisionBody>;

export const CallMode = z.enum(['livekit', 'browser']);
export type CallMode = z.infer<typeof CallMode>;

export const CallJoinDto = z.object({
  callSessionId: z.uuid(),
  mode: CallMode,
  /** Present in livekit mode. */
  livekit: z.object({ url: z.string(), token: z.string(), room: z.string() }).optional(),
});
export type CallJoinDto = z.infer<typeof CallJoinDto>;

export const RegisterDeviceBody = z.object({
  platform: z.enum(['android', 'web']),
  pushToken: z.string().min(1).max(4096),
  appVersion: z.string().max(40).optional(),
});
export type RegisterDeviceBody = z.infer<typeof RegisterDeviceBody>;

/** The signed-in person's own profile: name and picture. */
export const UpdateProfileBody = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  /** A small image as a data URL; null removes it. The app shrinks it to about 256px first. */
  avatar: z
    .string()
    .max(90_000)
    .regex(/^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/)
    .nullable()
    .optional(),
});
export type UpdateProfileBody = z.infer<typeof UpdateProfileBody>;

export const OnboardingAnswerBody = z.object({
  questionId: z.string(),
  value: z.unknown(),
  channel: z.enum(['card', 'chat', 'voice']).default('card'),
});
export type OnboardingAnswerBody = z.infer<typeof OnboardingAnswerBody>;

export const OnboardingSkipBody = z.object({
  questionId: z.string(),
  /** "later" brings it back through nudges; "never" stops asking. */
  mode: z.enum(['later', 'never']).default('later'),
});
export type OnboardingSkipBody = z.infer<typeof OnboardingSkipBody>;
