import { defineAdapter, definePlugin, type GmailGrant, GmailPort } from '@friday/adapter-kit';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { z } from 'zod';

/**
 * Gmail through Google's own Gmail MCP server (gmailmcp.googleapis.com), one Google sign-in per
 * address. Needs an OAuth client of type "Web application" in the owner's Google Cloud project,
 * marked "for an AI-powered agent", with the Gmail API and Gmail MCP API turned on.
 *
 * Friday uses the server's "self" toolset (search, read, labels, drafts: no send, so the server
 * never stops to ask a question Friday can't show). Sending sends a draft through the Gmail API,
 * after Friday's own approval rules.
 */

export const SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.compose',
  'https://www.googleapis.com/auth/gmail.modify',
];

export const gmailConfig = z.object({
  clientId: z.string().min(1),
  clientSecret: z.string().min(1),
  mcpUrl: z.string().url().default('https://gmailmcp.googleapis.com/mcp/v1self'),
  apiUrl: z.string().url().default('https://gmail.googleapis.com/gmail/v1'),
  tokenUrl: z.string().url().default('https://oauth2.googleapis.com/token'),
});
export type GmailConfig = z.infer<typeof gmailConfig>;

/** Calls one MCP tool with an access token. Injectable for tests. */
export type McpCall = (
  url: string,
  accessToken: string,
  tool: string,
  input: Record<string, unknown>,
) => Promise<unknown>;

/** Connects, calls one tool, and closes: Friday's calls are few, and tokens change hourly. */
export const mcpCall: McpCall = async (url, accessToken, tool, input) => {
  const client = new Client({ name: 'friday', version: '0.1.0' });
  const transport = new StreamableHTTPClientTransport(new URL(url), {
    requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  await client.connect(transport);
  try {
    const res = await client.callTool({ name: tool, arguments: input });
    const text = res.content
      .map((c) => (c.type === 'text' ? c.text : ''))
      .join('\n')
      .trim();
    if (res.isError) throw new Error(`Gmail: ${text || 'the request failed'}`);
    if (res.structuredContent) return res.structuredContent;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  } finally {
    await client.close().catch(() => {});
  }
};

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

export class GoogleGmail implements GmailPort {
  readonly #tokens = new Map<string, { token: string; until: number }>();

  constructor(
    private readonly cfg: GmailConfig,
    private readonly http: typeof fetch = fetch,
    private readonly mcp: McpCall = mcpCall,
  ) {}

  authUrl(o: { address: string; state: string; redirectUri: string }): string {
    const p = new URLSearchParams({
      client_id: this.cfg.clientId,
      redirect_uri: o.redirectUri,
      response_type: 'code',
      scope: SCOPES.join(' '),
      access_type: 'offline',
      // Always ask, so Google always hands back a refresh token.
      prompt: 'consent',
      login_hint: o.address,
      state: o.state,
    });
    return `https://accounts.google.com/o/oauth2/v2/auth?${p}`;
  }

  async connect(code: string, redirectUri: string): Promise<GmailGrant> {
    const t = await this.#token({
      code,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
    });
    if (!t.refresh_token)
      throw new Error(
        "Google didn't give Friday lasting access. Remove Friday's access in your Google account and connect again.",
      );
    if (t.access_token)
      this.#tokens.set(t.refresh_token, {
        token: t.access_token,
        until: Date.now() + ((t.expires_in ?? 3600) - 60) * 1000,
      });
    const profile = (await this.#api(t.refresh_token, 'GET', '/users/me/profile')) as {
      emailAddress?: string;
    };
    if (!profile.emailAddress) throw new Error("Couldn't read the account's address");
    return { address: profile.emailAddress.toLowerCase(), refreshToken: t.refresh_token };
  }

  async call(refreshToken: string, tool: string, input: Record<string, unknown>) {
    return this.mcp(this.cfg.mcpUrl, await this.#access(refreshToken), tool, input);
  }

  async sendDraft(refreshToken: string, draftId: string) {
    const r = (await this.#api(refreshToken, 'POST', '/users/me/drafts/send', {
      id: draftId,
    })) as { id: string; threadId: string };
    return { id: r.id, threadId: r.threadId };
  }

  async #token(form: Record<string, string>): Promise<TokenResponse> {
    const res = await this.http(this.cfg.tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: this.cfg.clientId,
        client_secret: this.cfg.clientSecret,
        ...form,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as TokenResponse;
    if (!res.ok || body.error) {
      const why = body.error_description ?? body.error ?? `HTTP ${res.status}`;
      throw new Error(
        body.error === 'invalid_grant'
          ? 'Friday lost access to this Gmail account. Connect it again in Settings.'
          : `Google sign-in failed: ${why}`,
      );
    }
    return body;
  }

  async #access(refreshToken: string): Promise<string> {
    const cached = this.#tokens.get(refreshToken);
    if (cached && cached.until > Date.now()) return cached.token;
    const t = await this.#token({ refresh_token: refreshToken, grant_type: 'refresh_token' });
    if (!t.access_token) throw new Error('Google sent no access token');
    this.#tokens.set(refreshToken, {
      token: t.access_token,
      until: Date.now() + ((t.expires_in ?? 3600) - 60) * 1000,
    });
    return t.access_token;
  }

  async #api(refreshToken: string, method: string, path: string, body?: unknown) {
    const res = await this.http(`${this.cfg.apiUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${await this.#access(refreshToken)}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (!res.ok) throw new Error(`Gmail: ${json.error?.message ?? `HTTP ${res.status}`}`);
    return json;
  }
}

export default definePlugin({
  id: 'gmail',
  version: '0.1.0',
  factories: [
    defineAdapter({
      port: GmailPort,
      id: 'google',
      decorate: false,
      configSchema: gmailConfig,
      create: (cfg) => new GoogleGmail(cfg),
    }),
  ],
});
