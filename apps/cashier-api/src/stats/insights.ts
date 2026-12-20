export interface Move {
  readonly productId: string;
  readonly delta: number;
  readonly after: number;
  readonly reason: string;
  readonly at: Date;
}
export interface Stocked {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly stock: number;
  readonly lowAt: number;
}

/** Days of sales a restock should cover. */
export const COVER_DAYS = 14;

/**
 * Per product, over the last `days`: how much sold, how fast, how many times it ran out, how long
 * the stock left will last, and how much to order to cover the next two weeks.
 */
export function stockInsights(products: readonly Stocked[], moves: readonly Move[], days: number) {
  return products
    .map((p) => {
      const mine = moves.filter((m) => m.productId === p.id);
      const sold =
        mine.filter((m) => m.reason === 'sale').reduce((s, m) => s - m.delta, 0) -
        mine.filter((m) => m.reason === 'refund').reduce((s, m) => s + m.delta, 0);
      const outs = mine.filter((m) => m.delta < 0 && m.after <= 0);
      const perDay = Math.max(0, sold) / days;
      const daysLeft = perDay > 0 ? Math.round((p.stock / perDay) * 10) / 10 : null;
      const restock = perDay > 0 ? Math.max(0, Math.ceil(perDay * COVER_DAYS - p.stock)) : 0;
      const lastOut = outs.reduce<Date | null>((d, m) => (!d || m.at > d ? m.at : d), null);
      return {
        id: p.id,
        name: p.name,
        category: p.category,
        stock: p.stock,
        sold: Math.max(0, sold),
        perDay: Math.round(perDay * 100) / 100,
        daysLeft,
        runOuts: outs.length,
        lastRanOut: lastOut?.toISOString() ?? null,
        suggestedRestock: restock,
        status: p.stock <= 0 ? 'out' : p.stock <= p.lowAt ? 'low' : 'ok',
      };
    })
    .sort(
      (a, b) =>
        b.runOuts - a.runOuts || (a.daysLeft ?? 1e9) - (b.daysLeft ?? 1e9) || b.sold - a.sold,
    );
}
