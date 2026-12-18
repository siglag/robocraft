import { describe, expect, it } from 'vitest';
import { detailsOf } from './approvals.repository.js';

describe('approval details', () => {
  it('lists every field of the action in full, named as a person would say it', () => {
    const long = 'word '.repeat(400).trim();
    expect(
      detailsOf({ to: '+962700000000', text: long, files: ['a.pdf', 'b.png'], fromAddress: '' }),
    ).toEqual([
      { label: 'To', value: '+962700000000' },
      { label: 'Text', value: long },
      { label: 'Files', value: 'a.pdf, b.png' },
    ]);
  });

  it('shows nested parts as readable JSON', () => {
    expect(detailsOf({ order_lines: [{ item: 'x', qty: 2 }] })).toEqual([
      { label: 'Order lines', value: JSON.stringify([{ item: 'x', qty: 2 }], null, 2) },
    ]);
  });
});
