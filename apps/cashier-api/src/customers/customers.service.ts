import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ActivityService } from '../activity/activity.service.js';
import type { Caller } from '../auth/access.js';
import { money } from '../platform/http.js';
import { PrismaService } from '../platform/prisma.service.js';
import { tabRoom } from '../sales/basket.js';

export interface CustomerInput {
  name: string;
  phone?: string | null | undefined;
  note?: string | null | undefined;
  tabLimit?: number | null | undefined;
}

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
  ) {}

  async #balances(ids?: string[]): Promise<Map<string, number>> {
    const rows = await this.prisma.tabEntry.groupBy({
      by: ['customerId'],
      ...(ids ? { where: { customerId: { in: ids } } } : {}),
      _sum: { amount: true },
    });
    return new Map(rows.map((r) => [r.customerId, money(r._sum.amount)]));
  }

  async #limit(own: { toString(): string } | null): Promise<number> {
    if (own !== null) return money(own);
    return money((await this.prisma.shop.findUniqueOrThrow({ where: { id: 1 } })).tabLimit);
  }

  /** The self-serve screen finds a customer by phone: first name and room on the tab only. */
  async lookup(phone: string) {
    const c = await this.prisma.customer.findUnique({ where: { phone } });
    if (!c) return { found: false as const };
    const balance = (await this.#balances([c.id])).get(c.id) ?? 0;
    return {
      found: true as const,
      id: c.id,
      firstName: c.name.split(/\s+/)[0] ?? c.name,
      tabRoom: tabRoom(balance, await this.#limit(c.tabLimit)),
    };
  }

  async list(search?: string, owing?: boolean) {
    const rows = await this.prisma.customer.findMany({
      where: search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search.replace(/\s/g, '') } },
            ],
          }
        : {},
      include: {
        _count: { select: { sales: true } },
        sales: { orderBy: { createdAt: 'desc' }, take: 1, select: { createdAt: true } },
      },
      orderBy: { name: 'asc' },
    });
    const balances = await this.#balances(rows.map((r) => r.id));
    const list = rows.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      visits: c._count.sales,
      lastVisit: c.sales[0]?.createdAt.toISOString() ?? null,
      tabBalance: balances.get(c.id) ?? 0,
    }));
    return owing
      ? list.filter((c) => c.tabBalance > 0).sort((a, b) => b.tabBalance - a.tabBalance)
      : list;
  }

  /** A customer and everything they did: purchases, tab charges and payments, feedback. */
  async get(id: string) {
    const [c, totals] = await Promise.all([
      this.prisma.customer.findUnique({
        where: { id },
        include: {
          _count: { select: { sales: true } },
          sales: { orderBy: { createdAt: 'desc' }, take: 50, include: { items: true } },
          tab: { orderBy: { createdAt: 'desc' }, take: 100 },
          feedback: { orderBy: { createdAt: 'desc' }, take: 20 },
        },
      }),
      this.prisma.sale.aggregate({
        where: { customerId: id, status: 'paid' },
        _sum: { total: true },
      }),
    ]);
    if (!c) throw new NotFoundException('No such customer');
    const balance = (await this.#balances([id])).get(id) ?? 0;
    const paid = c.sales.filter((s) => s.status === 'paid');
    const counts = new Map<string, number>();
    for (const s of paid)
      for (const i of s.items) counts.set(i.name, (counts.get(i.name) ?? 0) + i.qty);
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      note: c.note,
      since: c.createdAt.toISOString(),
      tabBalance: balance,
      tabLimit: await this.#limit(c.tabLimit),
      ownTabLimit: c.tabLimit === null ? null : money(c.tabLimit),
      spent: money(totals._sum.total),
      visits: c._count.sales,
      favourites: [...counts]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, qty]) => ({ name, qty })),
      sales: c.sales.map((s) => ({
        id: s.id,
        number: s.number,
        total: money(s.total),
        method: s.method,
        status: s.status,
        items: s.items.map((i) => ({ name: i.name, qty: i.qty, price: money(i.price) })),
        at: s.createdAt.toISOString(),
      })),
      tab: c.tab.map((t) => ({
        id: t.id,
        amount: money(t.amount),
        method: t.method,
        note: t.note,
        actor: t.actor,
        at: t.createdAt.toISOString(),
      })),
      feedback: c.feedback.map((f) => ({
        id: f.id,
        rating: f.rating,
        comment: f.comment,
        at: f.createdAt.toISOString(),
      })),
    };
  }

  async create(input: CustomerInput, caller: Caller) {
    const c = await this.#unique(() =>
      this.prisma.customer.create({
        data: {
          name: input.name,
          phone: input.phone ?? null,
          note: input.note ?? null,
          tabLimit: input.tabLimit ?? null,
        },
      }),
    );
    await this.activity.record(caller, 'customer.added', `Added customer ${c.name}`, ['customers']);
    return this.get(c.id);
  }

  async update(id: string, patch: Partial<CustomerInput>, caller: Caller) {
    const data = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const c = await this.#unique(() => this.prisma.customer.update({ where: { id }, data }));
    await this.activity.record(caller, 'customer.updated', `Updated customer ${c.name}`, [
      'customers',
    ]);
    return this.get(id);
  }

  /** The customer paid back (part of) their tab. */
  async payTab(
    id: string,
    amount: number,
    method: 'cash' | 'cliq',
    note: string | undefined,
    caller: Caller,
  ) {
    const actor = ActivityService.actor(caller);
    const name = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "customer" WHERE id = ${id}::uuid FOR UPDATE`;
      const c = await tx.customer.findUnique({ where: { id } });
      if (!c) throw new NotFoundException('No such customer');
      const agg = await tx.tabEntry.aggregate({
        where: { customerId: id },
        _sum: { amount: true },
      });
      const balance = money(agg._sum.amount);
      if (amount > balance + 0.0005)
        throw new ConflictException(
          balance > 0
            ? `${c.name} owes ${balance}; that is more than the tab`
            : `${c.name} owes nothing`,
        );
      await tx.tabEntry.create({
        data: { customerId: id, amount: -amount, method, note: note ?? null, actor },
      });
      return c.name;
    });
    await this.activity.record(
      caller,
      'tab.paid',
      `${name} paid ${amount} off their tab by ${method === 'cliq' ? 'CliQ' : 'cash'}`,
      ['customers'],
    );
    return this.get(id);
  }

  async #unique<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'P2002') throw new ConflictException('Another customer has that phone number');
      if (code === 'P2025') throw new NotFoundException('No such customer');
      throw e;
    }
  }
}
