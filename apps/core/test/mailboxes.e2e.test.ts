import type { MailboxDto, MailboxesDto } from '@friday/contracts';
import { say } from '@friday/test-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MailboxesService, pickMailbox } from '../src/modules/mailboxes/mailboxes.service.js';
import { type Harness, startHarness } from './harness.js';

describe('mailboxes: several addresses, each for a purpose', () => {
  let h: Harness;
  let token: string;

  beforeAll(async () => {
    h = await startHarness(() => say('Hello!'));
    token = h.fakes.auth.issue({
      userId: 'u-kim',
      orgId: 'org-mb',
      orgName: 'Test Co',
      name: 'Kim',
    });
    await h.http(token, 'GET', '/me');
  });
  afterAll(async () => {
    await h?.close();
  });

  it('adds, renames the purpose, refuses a duplicate, and removes', async () => {
    const added = await h.http<MailboxDto>(token, 'POST', '/mailboxes', {
      address: ' Sales@Example.com ',
      purpose: 'Quotes and new customers',
    });
    expect(added).toMatchObject({ address: 'sales@example.com', status: 'browser' });
    await expect(
      h.http(token, 'POST', '/mailboxes', { address: 'sales@example.com', purpose: 'x' }),
    ).rejects.toThrow(/409/);
    await h.http(token, 'PATCH', `/mailboxes/${added.id}`, { purpose: 'Sales' });
    const list = await h.http<MailboxesDto>(token, 'GET', '/mailboxes');
    expect(list.canConnect).toBe(false);
    expect(list.mailboxes.map((m) => m.purpose)).toEqual(['Sales']);
    // No Google client configured: connecting says so instead of half-working.
    await expect(h.http(token, 'POST', `/mailboxes/${added.id}/connect`)).rejects.toThrow(/503/);
    await h.http(token, 'DELETE', `/mailboxes/${added.id}`);
    expect((await h.http<MailboxesDto>(token, 'GET', '/mailboxes')).mailboxes).toEqual([]);
  });

  it('shows a page, not an error, when Google sends back a bad sign-in', async () => {
    const res = await fetch(`${h.baseUrl}/mailboxes/oauth/callback?code=abc&state=forged.x.1.sig`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('not valid');
    const denied = await fetch(`${h.baseUrl}/mailboxes/oauth/callback?error=access_denied`);
    expect(await denied.text()).toContain('chose not to');
  });

  it('signs the sign-in state so it cannot be forged or reused late', () => {
    const svc = h.app.get(MailboxesService);
    const state = svc.state('m1', 't1', 1_000);
    expect(svc.readState(state, 2_000)).toEqual({ mailboxId: 'm1', tenantId: 't1' });
    expect(() => svc.readState(state.replace('m1', 'm2'), 2_000)).toThrow(/not valid/);
    expect(() => svc.readState(state, 1_000 + 16 * 60_000)).toThrow(/expired/);
  });

  it('picks the mailbox by address or by its purpose', () => {
    const all = [
      { address: 'sales@example.com', purpose: 'Quotes and new customers' },
      { address: 'me@example.com', purpose: 'Personal and family' },
    ];
    expect(pickMailbox(all, 'ME@example.com').address).toBe('me@example.com');
    expect(pickMailbox(all, 'the customers one').address).toBe('sales@example.com');
    expect(() => pickMailbox(all, undefined)).toThrow(/Say which mailbox/);
    expect(() => pickMailbox(all, 'work')).toThrow(/No single mailbox/);
    expect(pickMailbox([all[1] as (typeof all)[number]], undefined).address).toBe('me@example.com');
  });
});
