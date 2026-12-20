import { describe, expect, it } from 'vitest';
import { stockInsights } from './insights.js';

const at = new Date('2026-12-10T10:00:00Z');
const mv = (productId: string, delta: number, after: number, reason = 'sale') => ({
  productId,
  delta,
  after,
  reason,
  at,
});

describe('stockInsights', () => {
  it('ranks what runs out most, then what runs out soonest (empty first)', () => {
    const r = stockInsights(
      [
        { id: 'a', name: 'A', category: 'X', stock: 4, lowAt: 5 },
        { id: 'b', name: 'B', category: 'X', stock: 0, lowAt: 5 },
        { id: 'c', name: 'C', category: 'X', stock: 50, lowAt: 5 },
      ],
      [
        mv('a', -10, 6),
        mv('a', -6, 0),
        mv('a', 10, 10, 'restock'),
        mv('a', -6, 4),
        mv('b', -3, 0),
        mv('c', -1, 50),
        mv('c', 1, 51, 'refund'),
      ],
      7,
    );
    expect(r.map((x) => x.id)).toEqual(['b', 'a', 'c']);
    expect(r[1]).toMatchObject({
      sold: 22,
      runOuts: 1,
      perDay: 3.14,
      daysLeft: 1.3,
      suggestedRestock: 40,
      status: 'low',
    });
    expect(r[0]).toMatchObject({ runOuts: 1, daysLeft: 0, status: 'out' });
    expect(r[2]).toMatchObject({ sold: 0, daysLeft: null, suggestedRestock: 0 });
  });
});
