/** Totals for a basket, from the products' current prices (never from what the client says). */
export interface Line {
  readonly productId: string;
  readonly qty: number;
}
export interface Priced {
  readonly id: string;
  readonly name: string;
  readonly price: number;
  readonly stock: number;
  readonly active: boolean;
}

export function priceBasket(lines: readonly Line[], products: readonly Priced[]) {
  const merged = new Map<string, number>();
  for (const l of lines) merged.set(l.productId, (merged.get(l.productId) ?? 0) + l.qty);
  const byId = new Map(products.map((p) => [p.id, p]));
  const problems: string[] = [];
  const items = [...merged].map(([id, qty]) => {
    const p = byId.get(id);
    if (!p?.active) {
      problems.push('An item is no longer on sale');
      return null;
    }
    if (qty > p.stock)
      problems.push(p.stock > 0 ? `Only ${p.stock} ${p.name} left` : `${p.name} is sold out`);
    return { product: p, qty, lineTotal: Math.round(p.price * qty * 1000) / 1000 };
  });
  const ok = items.filter((i): i is NonNullable<typeof i> => i !== null);
  const total = Math.round(ok.reduce((s, i) => s + i.lineTotal, 0) * 1000) / 1000;
  return { items: ok, total, problems };
}

/** What a customer may still put on their tab. */
export function tabRoom(balance: number, limit: number): number {
  return Math.max(0, Math.round((limit - balance) * 1000) / 1000);
}
