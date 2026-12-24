import { z } from 'zod';

/**
 * The brain protocol between voice-worker and core (docs/architecture/flows.md §2).
 * The worker turns speech into text and speaks what core streams back. It holds no business logic.
 */
export const BRAIN_PROTOCOL_VERSION = 1;

const Lang = z.enum(['en', 'ar']);

export const WorkerToCore = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('brain.open'),
    version: z.literal(BRAIN_PROTOCOL_VERSION),
    callSessionId: z.uuid(),
  }),
  z.object({
    type: z.literal('brain.turn'),
    turnId: z.string().min(1),
    text: z.string(),
    lang: Lang,
    /** Acoustic vocal/emotional cues heard in the caller's voice (e.g. "laughing/giggling, happy"). */
    cues: z.string().max(240).optional(),
  }),
  z.object({ type: z.literal('brain.cancel'), turnId: z.string().min(1) }),
  /** How the active voice can be shaped (pauses, pace, sounds): the TTS's own markup guide. */
  z.object({ type: z.literal('brain.markup'), instructions: z.string().max(20_000) }),
  z.object({ type: z.literal('brain.close'), reason: z.enum(['hangup', 'timeout', 'error']) }),
]);
export type WorkerToCore = z.infer<typeof WorkerToCore>;

export const CoreToWorker = z.discriminatedUnion('type', [
  z.object({ type: z.literal('brain.delta'), turnId: z.string(), text: z.string() }),
  z.object({ type: z.literal('brain.done'), turnId: z.string() }),
  z.object({
    type: z.literal('brain.action'),
    action: z.enum(['hangup', 'transfer', 'show-confirmation']),
    data: z.record(z.string(), z.unknown()).optional(),
  }),
  z.object({
    type: z.literal('brain.error'),
    code: z.string(),
    message: z.string(),
    retryable: z.boolean(),
  }),
  /** How fast to speak, sent when the call opens and whenever it changes. */
  z.object({
    type: z.literal('brain.voice'),
    speed: z.number().min(0.5).max(2),
    /** The TTS model and voice to speak with, e.g. "xai/tts-1". */
    model: z.string().optional(),
    voice: z.string().optional(),
    /** Whether to detect vocal emotion/non-verbals in the caller's audio. */
    senseEmotion: z.boolean().optional(),
  }),
]);
export type CoreToWorker = z.infer<typeof CoreToWorker>;
