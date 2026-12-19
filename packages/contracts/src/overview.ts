import { z } from 'zod';

/** A count today and on the day before, in the business's own timezone. */
const DayPair = z.object({ today: z.number().int(), yesterday: z.number().int() });

/** Activity on one calendar day (YYYY-MM-DD, business timezone). */
export const OverviewDay = z.object({
  date: z.string(),
  /** Tool steps Friday finished. */
  done: z.number().int(),
  /** Tool steps that failed. */
  failed: z.number().int(),
  /** Messages Friday sent for the owner (WhatsApp, email, Discord…). */
  sent: z.number().int(),
  /** Messages the owner wrote to Friday. */
  yours: z.number().int(),
});
export type OverviewDay = z.infer<typeof OverviewDay>;

/** One hour of the last day. `at` is the start of the hour (ISO). */
export const OverviewHour = z.object({
  at: z.iso.datetime(),
  done: z.number().int(),
  sent: z.number().int(),
  yours: z.number().int(),
});
export type OverviewHour = z.infer<typeof OverviewHour>;

/** The home dashboard: what Friday did and what is waiting, all from the account's own records. */
export const OverviewDto = z.object({
  timezone: z.string(),
  /** Today, YYYY-MM-DD in the business's timezone. */
  today: z.string(),
  done: DayPair.extend({
    /** Finished ÷ (finished + failed) over the last 7 days; null when nothing ran. */
    successRate: z.number().nullable(),
  }),
  sent: DayPair.extend({
    /** Approved ÷ (approved + rejected) over the last 7 days; null when nothing was decided. */
    approvedRate: z.number().nullable(),
  }),
  clients: DayPair.extend({
    total: z.number().int(),
    /** Share of clients with something logged in the last 7 days; null with no clients. */
    contactedRate: z.number().nullable(),
  }),
  /** The last 42 days, oldest first. */
  days: z.array(OverviewDay),
  /** The last 24 hours, oldest first. */
  hours: z.array(OverviewHour),
  /** The last 7 days by kind of work (the tool's family: whatsapp, gmail, market…), most first. */
  work: z.array(z.object({ family: z.string(), count: z.number().int() })),
  /** Approvals answered in the last 7 days. */
  decided: z.number().int(),
});
export type OverviewDto = z.infer<typeof OverviewDto>;
