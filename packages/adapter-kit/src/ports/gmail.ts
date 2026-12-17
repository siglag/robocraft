import { definePort } from '../port.js';

/** A Gmail account Friday was allowed into: its address, and the grant to keep (a secret). */
export interface GmailGrant {
  readonly address: string;
  readonly refreshToken: string;
}

/**
 * Gmail accounts the owner connected, one Google sign-in per address. Reading, searching and
 * drafting go through Google's Gmail MCP server; sending sends a draft. Each call takes the
 * account's refresh token, which core keeps sealed.
 */
export interface GmailPort {
  /** Google's sign-in page for one address. `state` comes back to the redirect untouched. */
  authUrl(o: { address: string; state: string; redirectUri: string }): string;
  /** Finishes sign-in with the code Google sent to the redirect. */
  connect(code: string, redirectUri: string): Promise<GmailGrant>;
  /** Calls one of the Gmail MCP server's tools (search_threads, get_thread, create_draft, …). */
  call(refreshToken: string, tool: string, input: Record<string, unknown>): Promise<unknown>;
  /** Sends a draft made with create_draft. */
  sendDraft(refreshToken: string, draftId: string): Promise<{ id: string; threadId: string }>;
}
export const GmailPort = definePort<GmailPort>('gmail');
