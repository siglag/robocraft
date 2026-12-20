import { describe, expect, it } from 'vitest';
import { priceBasket, tabRoom } from './basket.js';

const p = (id: string, price: number, stock: number, active = true) => ({
  id,
  name: id.toUpperCase(),
  price,
  stock,
  active,
});

describe('priceBasket', () => {
  it('merges lines and totals from current prices', () => {
    const r = priceBasket(
      [
        { productId: 'a', qty: 1 },
        { productId: 'a', qty: 2 },
        { productId: 'b', qty: 1 },
      ],
      [p('a', 0.35, 10), p('b', 1.1, 3)],
    );
    expect(r.problems).toEqual([]);
    expect(r.items.map((i) => [i.product.id, i.qty])).toEqual([
      ['a', 3],
      ['b', 1],
    ]);
    expect(r.total).toBe(2.15);
  });

  it('flags stock and items off sale', () => {
    const r = priceBasket(
      [
        { productId: 'a', qty: 4 },
        { productId: 'b', qty: 1 },
        { productId: 'c', qty: 1 },
      ],
      [p('a', 1, 2), p('b', 1, 0), p('c', 1, 5, false)],
    );
    expect(r.problems).toEqual(['Only 2 A left', 'B is sold out', 'An item is no longer on sale']);
  });

  it('works out room left on a tab', () => {
    expect(tabRoom(12.5, 20)).toBe(7.5);
    expect(tabRoom(25, 20)).toBe(0);
  });
});
