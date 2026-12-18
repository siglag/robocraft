import { z } from 'zod';

/** One thing Friday remembers, in plain words: "Prefers updates in Arabic". */
export const MemoryInput = z.object({
  text: z.string().trim().min(3, 'Write a little more').max(500, 'Keep it under 500 characters'),
});
export type MemoryInput = z.input<typeof MemoryInput>;

export const MemoryDto = z.object({
  id: z.string(),
  text: z.string(),
  /** "friday" when learned in conversation, "owner" when added in the app. */
  source: z.enum(['friday', 'owner']),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type MemoryDto = z.infer<typeof MemoryDto>;

/**
 * How one person talks and wants to be talked to, in their account: what Friday learned from their
 * messages, and what they wrote themselves. Friday talks to them, and writes in their name, this way.
 */
export const TalkStyleDto = z.object({
  /** Friday's notes from their own messages, one per line. */
  learned: z.string(),
  /** In their own words (Settings). Wins over what was learned. */
  custom: z.string(),
  learnedAt: z.iso.datetime().nullable(),
  /** Their messages Friday has seen since it last learned; it learns again every so often. */
  newMessages: z.number(),
});
export type TalkStyleDto = z.infer<typeof TalkStyleDto>;

export const TalkStyleInput = z.object({ custom: z.string().trim().max(2000) });
export type TalkStyleInput = z.infer<typeof TalkStyleInput>;
