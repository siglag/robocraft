import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActivityService } from '../activity/activity.service.js';
import type { Caller } from '../auth/access.js';
import type { Prisma } from '../generated/prisma/client.js';
import { money } from '../platform/http.js';
import { PrismaService } from '../platform/prisma.service.js';
import { type Line, priceBasket, tabRoom } from './basket.js';

export type Method = 'cash' | 'cliq' | 'tab';
export interface CheckoutInput {
  items: Line[];
  method: Method;
  customer?: { id: string } | { phone: string; name?: string | undefined } | undefined;
  reference?: string | undefined;
}

const saleInclude = { items: true, customer: true } satisfies Prisma.SaleInclude;
type SaleRow = Prisma.SaleGetPayload<{ include: typeof saleInclude }>;

export const saleDto = (s: SaleRow) => ({
  id: s.id,
  number: s.number,
  method: s.method,
  total: money(s.total),
  status: s.status,
  reference: s.reference,
  customer: s.customer ? { id: s.customer.id, name: s.customer.name } : null,
  items: s.items.map((i) => ({
    productId: i.productId,
    name: i.name,
    price: money(i.price),
    qty: i.qty,
  })),
  at: s.createdAt.toISOString(),
  refundedAt: s.refundedAt?.toISOString() ?? null,
});

@Injectable()
export class SalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
  ) {}

  async tabBalance(
    customerId: string,
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<number> {
    const agg = await tx.tabEntry.aggregate({ where: { customerId }, _sum: { amount: true } });
    return money(agg._sum.amount);
  }

  /** The customer rings up their own basket. Stock, prices and the tab limit are checked here. */
  async checkout(input: CheckoutInput, caller: Caller) {
    const actor = ActivityService.actor(caller);
    const sale = await this.prisma.$transaction(async (tx) => {
      const ids = [...new Set(input.items.map((i) => i.productId))].sort();
      if (ids.length) {
        // Lock product rows in deterministic order so concurrent checkouts/restocks serialize.
        await tx.$queryRaw`SELECT id FROM "product" WHERE id = ANY(${ids}::text[]) ORDER BY id FOR UPDATE`;
      }
      const products = await tx.product.findMany({ where: { id: { in: ids } } });
      const basket = priceBasket(
        input.items,
        products.map((p) => ({
          id: p.id,
          name: p.name,
          price: money(p.price),
          stock: p.stock,
          active: p.active,
        })),
      );
      if (basket.problems.length) throw new ConflictException(basket.problems.join('. '));
      if (!basket.items.length) throw new BadRequestException('The basket is empty');

      let customerId: string | null = null;
      if (input.customer) {
        if ('id' in input.customer) {
          const c = await tx.customer.findUnique({ where: { id: input.customer.id } });
          if (!c) throw new NotFoundException('No such customer');
          customerId = c.id;
        } else {
          const found = await tx.customer.findUnique({ where: { phone: input.customer.phone } });
          if (found) customerId = found.id;
          else if (input.customer.name) {
            try {
              customerId = (
                await tx.customer.create({
                  data: { phone: input.customer.phone, name: input.customer.name },
                })
              ).id;
            } catch (e) {
              if ((e as { code?: string }).code !== 'P2002') throw e;
              const race = await tx.customer.findUniqueOrThrow({
                where: { phone: input.customer.phone },
              });
              customerId = race.id;
            }
          } else {
            throw new NotFoundException('No customer with that number. Add a name to sign up.');
          }
        }
      }
      if (input.method === 'tab') {
        if (!customerId)
          throw new BadRequestException('Putting it on the tab needs your phone number');
        // Lock customer row so concurrent tab checkouts cannot bypass the tab limit.
        await tx.$queryRaw`SELECT id FROM "customer" WHERE id = ${customerId} FOR UPDATE`;
        const shop = await tx.shop.findUniqueOrThrow({ where: { id: 1 } });
        const c = await tx.customer.findUniqueOrThrow({ where: { id: customerId } });
        const limit = money(c.tabLimit ?? shop.tabLimit);
        const room = tabRoom(await this.tabBalance(customerId, tx), limit);
        if (basket.total > room)
          throw new ConflictException(
            room > 0
              ? `Your tab has ${room} left. Pay part of it, or pay by cash or CliQ.`
              : 'Your tab is full. Please pay by cash or CliQ.',
          );
      }

      const created = await tx.sale.create({
        data: {
          customerId,
          method: input.method,
          total: basket.total,
          reference: input.reference ?? null,
          items: {
            create: basket.items.map((i) => {
              const p = products.find((x) => x.id === i.product.id);
              return {
                productId: i.product.id,
                name: i.product.name,
                price: i.product.price,
                cost: p?.cost ?? null,
                qty: i.qty,
              };
            }),
          },
        },
        include: saleInclude,
      });
      for (const i of basket.items) {
        const updated = await tx.product.update({
          where: { id: i.product.id },
          data: { stock: { decrement: i.qty } },
        });
        await tx.stockMove.create({
          data: {
            productId: i.product.id,
            delta: -i.qty,
            after: updated.stock,
            reason: 'sale',
            saleId: created.id,
            actor,
          },
        });
      }
      if (input.method === 'tab' && customerId)
        await tx.tabEntry.create({
          data: {
            customerId,
            amount: basket.total,
            saleId: created.id,
            note: `Sale #${created.number}`,
            actor,
          },
        });
      return created;
    });
    const how = { cash: 'cash', cliq: 'CliQ', tab: 'the tab' }[input.method];
    const who = sale.customer ? ` by ${sale.customer.name}` : '';
    await this.activity.record(
      caller,
      'sale.paid',
      `Sale #${sale.number}${who}: ${money(sale.total)} on ${how}`,
      ['sales', 'products', ...(sale.customerId ? (['customers'] as const) : [])],
    );
    return saleDto(sale);
  }

  async list(q: {
    from?: Date | undefined;
    to?: Date | undefined;
    method?: string | undefined;
    customerId?: string | undefined;
    limit: number;
  }) {
    const rows = await this.prisma.sale.findMany({
      where: {
        ...(q.from || q.to
          ? { createdAt: { ...(q.from ? { gte: q.from } : {}), ...(q.to ? { lt: q.to } : {}) } }
          : {}),
        ...(q.method ? { method: q.method } : {}),
        ...(q.customerId ? { customerId: q.customerId } : {}),
      },
      include: saleInclude,
      orderBy: { createdAt: 'desc' },
      take: q.limit,
    });
    return rows.map(saleDto);
  }

  async get(id: string) {
    const s = await this.prisma.sale.findUnique({ where: { id }, include: saleInclude });
    if (!s) throw new NotFoundException('No such sale');
    return saleDto(s);
  }

  /** Puts the items back on the shelf and takes a tab sale off the tab. */
  async refund(id: string, note: string | undefined, caller: Caller) {
    const actor = ActivityService.actor(caller);
    const sale = await this.prisma.$transaction(async (tx) => {
      // Atomically claim the refund first so concurrent refund requests cannot restock or credit twice.
      const claimed = await tx.sale.updateMany({
        where: { id, status: 'paid' },
        data: { status: 'refunded', refundedAt: new Date() },
      });
      const s = await tx.sale.findUnique({ where: { id }, include: saleInclude });
      if (!s) throw new NotFoundException('No such sale');
      if (claimed.count === 0) throw new ConflictException('Already refunded');
      for (const i of s.items) {
        const p = await tx.product.update({
          where: { id: i.productId },
          data: { stock: { increment: i.qty } },
        });
        await tx.stockMove.create({
          data: {
            productId: i.productId,
            delta: i.qty,
            after: p.stock,
            reason: 'refund',
            saleId: s.id,
            note: note ?? null,
            actor,
          },
        });
      }
      if (s.method === 'tab' && s.customerId)
        await tx.tabEntry.create({
          data: {
            customerId: s.customerId,
            amount: -money(s.total),
            saleId: s.id,
            note: `Refund of sale #${s.number}`,
            actor,
          },
        });
      return s;
    });
    await this.activity.record(
      caller,
      'sale.refunded',
      `Refunded sale #${sale.number} (${money(sale.total)})`,
      ['sales', 'products', 'customers'],
    );
    return saleDto(sale);
  }
}
