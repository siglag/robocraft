import { describe, expect, it } from 'vitest';
import { buildUrl, pairedKey, readReply } from './request.js';

describe('buildUrl', () => {
  it('joins the base path and the request path', () => {
    expect(buildUrl('https://a.example/api/', '/v1/items', { q: 'x', n: 2 }).toString()).toBe(
      'https://a.example/api/v1/items?q=x&n=2',
    );
    expect(buildUrl('http://localhost:3100', '/health').toString()).toBe(
      'http://localhost:3100/health',
    );
  });

  it('never leaves the connected server', () => {
    for (const bad of ['v1', '//evil.example/x', '/../admin', '/a/../../b', '/a\\b', '/a#b'])
      expect(() => buildUrl('https://a.example/api', bad)).toThrow();
  });
});

describe('replies', () => {
  it('parses small JSON and trims large text', async () => {
    const small = await readReply(
      new Response('{"a":1}', { headers: { 'content-type': 'application/json' } }),
    );
    expect(small).toEqual({ status: 200, ok: true, body: { a: 1 }, truncated: false });
    const big = await readReply(new Response('x'.repeat(30_000), { status: 500 }));
    expect(big.ok).toBe(false);
    expect(big.truncated).toBe(true);
    expect((big.body as string).length).toBe(20_000);
  });

  it('finds the key in a pairing reply', () => {
    expect(pairedKey({ token: 't1' })).toBe('t1');
    expect(pairedKey({ data: { apiKey: 't2' } })).toBe('t2');
    expect(pairedKey({ ok: true })).toBeNull();
  });
});
