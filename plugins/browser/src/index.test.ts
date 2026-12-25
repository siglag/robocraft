import { describe, expect, it } from 'vitest';
import { composeUrl, gmailBase, isWrongGmailAccount } from './apps.js';
import { localProfileDir, parsePidList, safeTenantSegment } from './browser.js';
import { looksLikeCard, spendsMoney } from './index.js';

describe('spendsMoney', () => {
  it('flags buttons that complete a payment', () => {
    for (const label of [
      'Pay $12.00',
      'Place your order',
      'Buy now',
      'Confirm payment',
      'ادفع الآن',
    ])
      expect(spendsMoney(label), label).toBe(true);
  });

  it('lets ordinary navigation through', () => {
    for (const label of ['Proceed to checkout', 'Add to cart', 'Payment methods', 'Search', 'Next'])
      expect(spendsMoney(label), label).toBe(false);
  });
});

describe('looksLikeCard', () => {
  it('spots card numbers however they are spaced', () => {
    expect(looksLikeCard('4242 4242 4242 4242')).toBe(true);
    expect(looksLikeCard('card: 5555-5555-5555-4444')).toBe(true);
  });

  it('leaves phone numbers, order numbers and prices alone', () => {
    expect(looksLikeCard('+962 79 123 4567')).toBe(false);
    expect(looksLikeCard('Order 1234567890123 is late')).toBe(false);
    expect(looksLikeCard('Total 104.50 JOD')).toBe(false);
  });
});

describe('discord inbox', () => {
  it('keeps only servers and messages with mentions', async () => {
    const { discordInbox } = await import('./apps.js');
    const fake = {
      texts: async () => ['Direct Messages', '1 mention, Team', 'Quiet server', '12 mentions, Ali'],
    } as unknown as Parameters<typeof discordInbox>[0];
    expect(await discordInbox(fake, 10)).toEqual(['1 mention, Team', '12 mentions, Ali']);
  });
});

describe('Gmail with several accounts', () => {
  it('opens the account by address, or the first account', () => {
    expect(gmailBase()).toBe('https://mail.google.com/mail/u/0/');
    expect(gmailBase(' sales@shop.example ')).toBe(
      'https://mail.google.com/mail/u/sales%40shop.example/',
    );
    expect(
      composeUrl('gmail', {
        to: 'a@b.example',
        subject: 'Hi',
        body: 'x',
        from: 'sales@shop.example',
      }),
    ).toMatch(
      /^https:\/\/mail\.google\.com\/mail\/u\/sales%40shop\.example\/\?view=cm&fs=1&to=a%40b\.example/,
    );
  });
});

describe('parsePidList', () => {
  it('parses, deduplicates, and ignores non-PID tokens', () => {
    expect(parsePidList('18816 15164 18816\r\n0 -5 foo 27536')).toEqual([18816, 15164, 27536]);
    expect(parsePidList('')).toEqual([]);
  });
});

describe('multi-tenant browser isolation helpers', () => {
  it('isolates local Chromium profile directory per tenant', () => {
    expect(localProfileDir(undefined, 'tenant-a', '/home/u')).toBe(
      '/home/u/.friday/browsers/tenant-a',
    );
    expect(localProfileDir('/var/friday', 'tenant/b:1', '/home/u')).toBe('/var/friday/tenant_b_1');
    expect(localProfileDir(undefined, null, '/home/u')).toBe('/home/u/.friday/browser');
    expect(safeTenantSegment('01a2af36-b6bf')).toBe('01a2af36-b6bf');
  });

  it('detects when Gmail opened a different account than requested', () => {
    expect(isWrongGmailAccount('Inbox (9) - abomeezo2@gmail.com - Gmail', 'abdul@gmail.com')).toBe(
      true,
    );
    expect(isWrongGmailAccount('Inbox (2) - abdul@gmail.com - Gmail', 'ABDUL@gmail.com')).toBe(
      false,
    );
    expect(isWrongGmailAccount('Inbox (9) - abomeezo2@gmail.com - Gmail', undefined)).toBe(false);
  });
});
