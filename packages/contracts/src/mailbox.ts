import { z } from 'zod';

/**
 * The owner's email addresses, each with what it's for ("quotes and orders", "personal").
 * Friday picks the right one by purpose. A connected address goes through Google's Gmail
 * server; the others through Gmail in Friday's browser.
 */
export const MailboxDto = z.object({
  id: z.uuid(),
  address: z.string(),
  purpose: z.string(),
  /** connected: Gmail sign-in done. browser: used through Friday's browser. reconnect: access lost. */
  status: z.enum(['connected', 'browser', 'reconnect']),
  lastError: z.string().nullable(),
  connectedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type MailboxDto = z.infer<typeof MailboxDto>;

export const MailboxesDto = z.object({
  mailboxes: z.array(MailboxDto),
  /** Google sign-in is set up on the server, so addresses can be connected. */
  canConnect: z.boolean(),
});
export type MailboxesDto = z.infer<typeof MailboxesDto>;

export const MailboxInput = z.object({
  address: z.string().trim().toLowerCase().pipe(z.email()),
  purpose: z.string().trim().min(1).max(200),
});
export type MailboxInput = z.infer<typeof MailboxInput>;

export const MailboxPatch = z.object({ purpose: z.string().trim().min(1).max(200) });
export type MailboxPatch = z.infer<typeof MailboxPatch>;
