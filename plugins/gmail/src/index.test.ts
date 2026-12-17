import { describe, expect, it } from 'vitest';
import { GoogleGmail, gmailConfig, type McpCall, SCOPES } from './index.js';

const cfg = gmailConfig.parse({ clientId: 'cid', clientSecret: 'secret' });

/** A fake Google: token endpoint, Gmail profile and drafts.send. */
function fakeGoogle() {
  const calls: { url: string; body: string; auth: string | null }[] = [];
  let issued = 0;
  const http = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? String(init.body) : '';
    const auth = new Headers(init?.headers).get('authorization');
    calls.push({ url, body, auth });
    const json = (status: number, b: unknown) =>
      new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
    if (url === cfg.tokenUrl) {
      const form = new URLSearchParams(body);
      if (form.get('refresh_token') === 'revoked') return json(400, { error: 'invalid_grant' });
      issued++;
      return json(200, {
        access_token: `at-${issued}`,
        expires_in: 3600,
        ...(form.get('grant_type') === 'authorization_code' ? { refresh_token: 'rt-1' } : {}),
      });
    }
    if (url.endsWith('/users/me/profile')) return json(200, { emailAddress: 'Sales@Shop.example' });
    if (url.endsWith('/users/me/drafts/send')) return json(200, { id: 'm1', threadId: 't1' });
    return json(404, { error: { message: 'not found' } });
  }) as typeof fetch;
  return { http, calls, issued: () => issued };
}

describe('GoogleGmail', () => {
  it('asks Google for offline Gmail access for one address', () => {
    const url = new URL(
      new GoogleGmail(cfg).authUrl({
        address: 'sales@shop.example',
        state: 'st',
        redirectUri: 'https://api.example/mailboxes/oauth/callback',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth');
    expect(url.searchParams.get('access_type')).toBe('offline');
    expect(url.searchParams.get('prompt')).toBe('consent');
    expect(url.searchParams.get('login_hint')).toBe('sales@shop.example');
    expect(url.searchParams.get('scope')?.split(' ')).toEqual(SCOPES);
  });

  it('connects: keeps the refresh token and reads the real address', async () => {
    const g = fakeGoogle();
    const grant = await new GoogleGmail(cfg, g.http).connect('code-1', 'https://r.example');
    expect(grant).toEqual({ address: 'sales@shop.example', refreshToken: 'rt-1' });
    expect(g.calls[1]?.auth).toBe('Bearer at-1');
  });

  it('calls MCP tools with a fresh token, reusing it until it expires', async () => {
    const g = fakeGoogle();
    const seen: string[] = [];
    const mcp: McpCall = async (url, token, tool, input) => {
      seen.push(`${url} ${token} ${tool} ${JSON.stringify(input)}`);
      return { threads: [] };
    };
    const gmail = new GoogleGmail(cfg, g.http, mcp);
    await gmail.call('rt-9', 'search_threads', { query: 'is:unread' });
    await gmail.call('rt-9', 'get_thread', { threadId: 'x' });
    expect(g.issued()).toBe(1);
    expect(seen[0]).toBe(
      'https://gmailmcp.googleapis.com/mcp/v1self at-1 search_threads {"query":"is:unread"}',
    );
  });

  it('sends a draft, and explains a revoked grant', async () => {
    const g = fakeGoogle();
    const gmail = new GoogleGmail(cfg, g.http);
    await expect(gmail.sendDraft('rt-1', 'd1')).resolves.toEqual({ id: 'm1', threadId: 't1' });
    expect(g.calls.at(-1)?.body).toBe('{"id":"d1"}');
    await expect(gmail.call('revoked', 'search_threads', {})).rejects.toThrow(/Connect it again/);
  });
});
