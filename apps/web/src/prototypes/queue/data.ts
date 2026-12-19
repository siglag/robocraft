import type { ApprovalDto } from '@friday/contracts';
import { startTransition, useState } from 'react';

/**
 * Sample approvals for the prototype only: plausible, never sent anywhere. Deciding here changes
 * local state, so the real queue (and anything in it) is never touched.
 */
const min = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const base = {
  amount: null,
  currency: null,
  needsConfirmation: false,
  expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
  outcome: null,
} as const;

export const SAMPLE: ApprovalDto[] = [
  {
    ...base,
    id: '0193f1a0-0000-7000-8000-000000000001',
    state: 'Pending',
    riskTier: 'T1_MESSAGE',
    toolId: 'whatsapp.send',
    summary: 'Reply to Lina Haddad on WhatsApp',
    createdAt: min(4),
    details: [
      { label: 'To', value: 'Lina Haddad' },
      {
        label: 'Text',
        value:
          'Hi Lina, your order #1042 is ready. I can hold it for pickup until 6pm tomorrow, or send it with the courier on Sunday. Which suits you?',
      },
    ],
  },
  {
    ...base,
    id: '0193f1a0-0000-7000-8000-000000000002',
    state: 'Pending',
    riskTier: 'T1_MESSAGE',
    toolId: 'gmail.send',
    summary: 'Send the quote to Omar at Northwind',
    createdAt: min(22),
    details: [
      { label: 'To', value: 'omar@northwind.co' },
      { label: 'Subject', value: 'Quote for 40 units' },
      {
        label: 'Body',
        value:
          'Hi Omar, thanks for the call. For 40 units the price is 12.50 each, delivered within 5 working days. The quote is attached; it holds until the end of the month.',
      },
    ],
  },
  {
    ...base,
    id: '0193f1a0-0000-7000-8000-000000000003',
    state: 'Pending',
    riskTier: 'T2_FINANCIAL',
    toolId: 'browser.pay',
    summary: 'Pay supplier invoice INV-2291',
    amount: 185,
    currency: 'JOD',
    needsConfirmation: true,
    createdAt: min(58),
    details: [
      { label: 'To', value: 'Al-Noor Supplies' },
      { label: 'Text', value: 'Invoice INV-2291, due Monday. 185.00 JOD by card ending 4242.' },
    ],
  },
  {
    ...base,
    id: '0193f1a0-0000-7000-8000-000000000004',
    state: 'Pending',
    riskTier: 'T1_MESSAGE',
    toolId: 'discord.send',
    summary: 'Answer Karim in #orders',
    createdAt: min(140),
    details: [
      { label: 'To', value: 'Karim · #orders' },
      { label: 'Text', value: 'Yes, the restock lands Thursday. I put two aside for you.' },
    ],
  },
  {
    ...base,
    id: '0193f1a0-0000-7000-8000-000000000005',
    state: 'Approved',
    riskTier: 'T1_MESSAGE',
    toolId: 'whatsapp.send',
    summary: 'Thank Sami for the review',
    createdAt: min(300),
    outcome: 'Done',
    details: [
      { label: 'To', value: 'Sami Khoury' },
      { label: 'Text', value: 'Thank you Sami, that means a lot. See you next week!' },
    ],
  },
  {
    ...base,
    id: '0193f1a0-0000-7000-8000-000000000006',
    state: 'Rejected',
    riskTier: 'T1_MESSAGE',
    toolId: 'gmail.send',
    summary: 'Follow up with Dana about the late payment',
    createdAt: min(420),
    details: [
      { label: 'To', value: 'dana@brightside.io' },
      { label: 'Text', value: 'Hi Dana, a gentle reminder that invoice 88 is now 10 days late.' },
    ],
  },
];

export const CLOSED = new Set(['Approved', 'Rejected', 'Expired']);
export const signed = (a: ApprovalDto) =>
  a.riskTier === 'T2_FINANCIAL' || a.riskTier === 'T3_LEGAL_IRREVERSIBLE';

/** Same reading as the production queue: who it's for, what Friday wrote, and a subject if any. */
export function parts(a: ApprovalDto) {
  const d = a.details ?? [];
  const to = d.find((x) => /^(to|recipient|chat|contact|phone|email|name)$/i.test(x.label))?.value;
  const subject = d.find((x) => /^subject$/i.test(x.label))?.value;
  const body =
    d.find((x) => /^(text|message|body|content|caption)$/i.test(x.label))?.value ?? a.summary;
  return { to, subject, body };
}

/** The queue's state, locally: decide flips an item to Approved or Rejected after a beat. */
export function useSampleQueue() {
  const [items, setItems] = useState(SAMPLE);
  const [flash, setFlash] = useState<Record<string, 'Approved' | 'Rejected'>>({});
  const decide = (id: string, d: 'approve' | 'reject') => {
    const state = d === 'approve' ? 'Approved' : 'Rejected';
    setFlash((f) => ({ ...f, [id]: state }));
    window.setTimeout(() => {
      startTransition(() => {
        setItems((all) => {
          const it = all.find((a) => a.id === id);
          if (!it) return all;
          // Decided items go to the top of the done group, like the real list.
          const rest = all.filter((a) => a.id !== id);
          const firstDone = rest.findIndex((a) => CLOSED.has(a.state));
          const at = firstDone === -1 ? rest.length : firstDone;
          return [...rest.slice(0, at), { ...it, state, outcome: 'Done' }, ...rest.slice(at)];
        });
        setFlash((f) => {
          const { [id]: _, ...next } = f;
          return next;
        });
      });
    }, 700);
  };
  const waiting = items.filter((a) => !CLOSED.has(a.state));
  const done = items.filter((a) => CLOSED.has(a.state));
  return { waiting, done, flash, decide, reset: () => setItems(SAMPLE) };
}

export type Queue = ReturnType<typeof useSampleQueue>;
