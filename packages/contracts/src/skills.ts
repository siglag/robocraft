import { z } from 'zod';

/**
 * Skills: how-tos the owner gives Friday ("how to run the shop's till", "how we answer refunds").
 * A skill is a Markdown document with a name and a one-line description in its front matter, like
 * an agent skill (SKILL.md). Friday sees every skill's description and reads the whole skill when
 * a task needs it, so teaching Friday something new needs no new code.
 */
export const SkillDto = z.object({
  id: z.uuid(),
  /** Short, lowercase, with dashes: "shop-till". */
  name: z.string(),
  /** When to use it, in one or two sentences. Friday always sees this. */
  description: z.string(),
  /** The whole how-to, in Markdown. */
  body: z.string(),
  /** Where it was installed from, if it came from a link. */
  sourceUrl: z.string().nullable(),
  enabled: z.boolean(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type SkillDto = z.infer<typeof SkillDto>;

/** Add a skill from a link to its SKILL.md, or from the Markdown itself. */
export const SkillInput = z.union([
  z.object({ url: z.url({ protocol: /^https?$/ }).max(2000) }),
  z.object({ markdown: z.string().min(20, 'Paste the whole skill').max(100_000) }),
]);
export type SkillInput = z.infer<typeof SkillInput>;

export const SkillPatch = z.object({ enabled: z.boolean() });
export type SkillPatch = z.infer<typeof SkillPatch>;

/**
 * Connections: other systems Friday can use through their API (a till, a booking system).
 * The key is stored sealed: Friday's tools add it to each request, and it never comes back out.
 */
export const ConnectionDto = z.object({
  id: z.uuid(),
  /** Short, lowercase, with dashes; Friday names the connection by it. */
  name: z.string(),
  baseUrl: z.string(),
  /** "pairing" when Friday paired with a code, "manual" when the owner pasted a key. */
  via: z.enum(['pairing', 'manual']),
  lastUsedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type ConnectionDto = z.infer<typeof ConnectionDto>;

export const connectionName = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,39}$/, 'Use 2 to 40 letters, numbers or dashes');

export const ConnectionInput = z.object({
  name: connectionName,
  baseUrl: z.url({ protocol: /^https?$/ }).max(500),
  token: z.string().trim().min(8, 'Paste the whole key').max(2000),
});
export type ConnectionInput = z.infer<typeof ConnectionInput>;
