import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ActivityService } from '../activity/activity.service.js';
import type { Caller } from '../auth/access.js';
import type { Prisma, Product } from '../generated/prisma/client.js';
import { money, type Patch } from '../platform/http.js';
import { PrismaService } from '../platform/prisma.service.js';

export const productDto = (p: Product) => ({
  id: p.id,
  name: p.name,
  barcode: p.barcode,
  category: p.category,
  price: money(p.price),
  cost: p.cost === null ? null : money(p.cost),
  stock: p.stock,
  lowAt: p.lowAt,
  unit: p.unit,
  active: p.active,
  status: p.stock <= 0 ? 'out' : p.stock <= p.lowAt ? 'low' : 'ok',
  updatedAt: p.updatedAt.toISOString(),
});

export interface ProductInput {
  name: string;
  barcode?: string | null | undefined;
  category?: string | undefined;
  price: number;
  cost?: number | null | undefined;
  stock?: number | undefined;
  lowAt?: number | undefined;
  unit?: string | undefined;
}

@Injectable()
export class ProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
  ) {}

  async list(q: {
    search?: string | undefined;
    category?: string | undefined;
    status?: string | undefined;
    all?: boolean;
  }) {
    const where: Prisma.ProductWhereInput = {
      ...(q.all ? {} : { active: true }),
      ...(q.category ? { category: { equals: q.category, mode: 'insensitive' } } : {}),
      ...(q.search
        ? {
            OR: [
              { name: { contains: q.search, mode: 'insensitive' } },
              { barcode: q.search },
              { category: { contains: q.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const rows = await this.prisma.product.findMany({
      where,
      orderBy: [{ category: 'asc' }, { name: 'asc' }],
    });
    const list = rows.map(productDto);
    return q.status
      ? list.filter((p) => p.status === q.status || (q.status === 'low' && p.status === 'out'))
      : list;
  }

  async get(id: string) {
    const p = await this.prisma.product.findUnique({ where: { id } });
    if (!p) throw new NotFoundException('No such product');
    const moves = await this.prisma.stockMove.findMany({
      where: { productId: id },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    return {
      ...productDto(p),
      moves: moves.map((m) => ({
        delta: m.delta,
        after: m.after,
        reason: m.reason,
        note: m.note,
        actor: m.actor,
        at: m.createdAt.toISOString(),
      })),
    };
  }

  async create(input: ProductInput, caller: Caller) {
    const actor = ActivityService.actor(caller);
    const stock = input.stock ?? 0;
    const p = await this.#unique(() =>
      this.prisma.product.create({
        data: {
          name: input.name,
          barcode: input.barcode ?? null,
          category: input.category ?? 'Other',
          price: input.price,
          cost: input.cost ?? null,
          stock,
          lowAt: input.lowAt ?? 5,
          unit: input.unit ?? 'pcs',
          ...(stock
            ? {
                moves: {
                  create: {
                    delta: stock,
                    after: stock,
                    reason: 'restock',
                    note: 'Opening stock',
                    actor,
                  },
                },
              }
            : {}),
        },
      }),
    );
    await this.activity.record(caller, 'product.added', `Added ${p.name} at ${money(p.price)}`, [
      'products',
    ]);
    return productDto(p);
  }

  async update(
    id: string,
    patch: Patch<Omit<ProductInput, 'stock'> & { active: boolean }>,
    caller: Caller,
  ) {
    const before = await this.prisma.product.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('No such product');
    const data = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const p = await this.#unique(() => this.prisma.product.update({ where: { id }, data }));
    const changes: string[] = [];
    if (patch.price !== undefined && money(before.price) !== money(p.price))
      changes.push(`price ${money(before.price)} → ${money(p.price)}`);
    if (patch.name && patch.name !== before.name) changes.push(`renamed from ${before.name}`);
    if (patch.active === false) changes.push('removed from sale');
    if (patch.active === true && !before.active) changes.push('back on sale');
    await this.activity.record(
      caller,
      'product.updated',
      `Updated ${p.name}${changes.length ? `: ${changes.join(', ')}` : ''}`,
      ['products'],
    );
    return productDto(p);
  }

  /** Adds stock (a delivery) or sets it to a counted number (a stock count). */
  async changeStock(
    id: string,
    change: { add: number } | { set: number },
    note: string | undefined,
    caller: Caller,
  ) {
    const actor = ActivityService.actor(caller);
    const p = await this.prisma.$transaction(async (tx) => {
      // Lock the product row so a concurrent checkout cannot be overwritten by a restock or count.
      await tx.$queryRaw`SELECT id FROM "product" WHERE id = ${id}::uuid FOR UPDATE`;
      const cur = await tx.product.findUnique({ where: { id } });
      if (!cur) throw new NotFoundException('No such product');
      const delta = 'add' in change ? change.add : change.set - cur.stock;
      const after = cur.stock + delta;
      if (after < 0) throw new ConflictException(`Only ${cur.stock} in stock`);
      const updated = await tx.product.update({ where: { id }, data: { stock: after } });
      await tx.stockMove.create({
        data: {
          productId: id,
          delta,
          after,
          reason: 'add' in change ? 'restock' : 'adjust',
          note: note ?? null,
          actor,
        },
      });
      return updated;
    });
    const summary =
      'add' in change
        ? `Restocked ${p.name} +${change.add} (now ${p.stock})`
        : `Counted ${p.name}: ${p.stock} in stock`;
    await this.activity.record(caller, 'product.stock', summary, ['products']);
    return productDto(p);
  }

  async categories(): Promise<string[]> {
    const rows = await this.prisma.product.findMany({
      where: { active: true },
      distinct: ['category'],
      select: { category: true },
      orderBy: { category: 'asc' },
    });
    return rows.map((r) => r.category);
  }

  async #unique<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002')
        throw new ConflictException('Another product already has that barcode');
      throw e;
    }
  }
}
