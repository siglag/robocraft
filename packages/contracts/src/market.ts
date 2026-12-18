import { z } from 'zod';

/**
 * The business's market: its clients, the leads it could win, and its competitors. The owner adds
 * and searches them; Friday researches each one on the web and finds new ones on request.
 */

export const MarketKind = z.enum(['client', 'lead', 'competitor']);
export type MarketKind = z.infer<typeof MarketKind>;

export const MARKET_KINDS: readonly { kind: MarketKind; label: string; plural: string }[] = [
  { kind: 'client', label: 'Client', plural: 'Clients' },
  { kind: 'lead', label: 'Lead', plural: 'Leads' },
  { kind: 'competitor', label: 'Competitor', plural: 'Competitors' },
];

/** One finding, e.g. { label: "Prices", value: "From 15 JOD a month" }. */
export const MarketFact = z.object({
  label: z.string().trim().min(1).max(60),
  value: z.string().trim().min(1).max(600),
});
export type MarketFact = z.infer<typeof MarketFact>;

export const MarketEntryDto = z.object({
  id: z.uuid(),
  kind: MarketKind,
  name: z.string(),
  website: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  location: z.string().nullable(),
  /** Friday's short write-up from its research. */
  summary: z.string().nullable(),
  facts: z.array(MarketFact),
  /** The owner's own notes. */
  notes: z.string().nullable(),
  /** Where things stand, in the owner's words ("talking", "signed", "lost"). */
  stage: z.string().nullable(),
  tags: z.array(z.string()),
  source: z.enum(['owner', 'friday']),
  /** A research or discovery task is running for it. */
  researching: z.boolean(),
  researchedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type MarketEntryDto = z.infer<typeof MarketEntryDto>;

const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) => text(max).nullable().optional();

export const MarketEntryInput = z.object({
  kind: MarketKind,
  name: text(120).min(1),
  website: optional(300),
  phone: optional(60),
  email: optional(200),
  location: optional(200),
  summary: optional(4000),
  facts: z.array(MarketFact).max(40).optional(),
  notes: optional(4000),
  stage: optional(60),
  tags: z.array(text(40).min(1)).max(20).optional(),
});
export type MarketEntryInput = z.infer<typeof MarketEntryInput>;

export const MarketEntryPatch = MarketEntryInput.partial();
export type MarketEntryPatch = z.infer<typeof MarketEntryPatch>;

/** "Find new …": what kind, and in the owner's words what to look for. */
export const MarketDiscoverInput = z.object({
  kind: MarketKind,
  brief: text(1000).optional(),
  count: z.number().int().min(1).max(20).default(5),
});
export type MarketDiscoverInput = z.input<typeof MarketDiscoverInput>;

/** What kind of thing happened with a client, lead or competitor. */
export const MarketEventKind = z.enum([
  'note',
  'message',
  'call',
  'order',
  'payment',
  'meeting',
  'other',
]);
export type MarketEventKind = z.infer<typeof MarketEventKind>;

/** One line of a client's history: what was done with them, when, and who wrote it down. */
export const MarketEventDto = z.object({
  id: z.uuid(),
  kind: MarketEventKind,
  text: z.string(),
  /** friday: Friday logged it; owner: written by a person; auto: Friday messaged them. */
  source: z.enum(['friday', 'owner', 'auto']),
  at: z.iso.datetime(),
});
export type MarketEventDto = z.infer<typeof MarketEventDto>;

export const MarketEventInput = z.object({
  kind: MarketEventKind.default('note'),
  text: z.string().trim().min(1).max(4000),
});
export type MarketEventInput = z.infer<typeof MarketEventInput>;
