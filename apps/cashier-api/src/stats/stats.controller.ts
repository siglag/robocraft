import { Controller, Get, Inject, Query } from '@nestjs/common';
import { z } from 'zod';
import { Access } from '../auth/access.js';
import { CONFIG, type Config } from '../platform/config.js';
import { money, round3, ZodPipe } from '../platform/http.js';
import { PrismaService } from '../platform/prisma.service.js';
import { thisPeriod } from '../staff/staff.service.js';
import { stockInsights } from './insights.js';

const Days = z.object({ days: z.coerce.number().int().min(1).max(366).default(7) });

/** Numbers for the owner and for Friday: sales, money owed, stock, staff, feedback. */
@Controller('v1/stats')
@Access('manage')
export class StatsController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  #day(d: Date): string {
    return new Intl.DateTimeFormat('en-CA', { timeZone: this.config.TIMEZONE }).format(d);
  }

  @Get('overview')
  async overview(@Query(new ZodPipe(Days)) q: { days: number }) {
    const now = new Date();
    const since = new Date(now.getTime() - q.days * 86_400_000);
    const today = this.#day(now);
    const [sales, tabs, products, feedback, expenses, staff] = await Promise.all([
      this.prisma.sale.findMany({
        where: { createdAt: { gte: since }, status: 'paid' },
        include: { items: true },
      }),
      this.prisma.tabEntry.groupBy({ by: ['customerId'], _sum: { amount: true } }),
      this.prisma.product.findMany({ where: { active: true } }),
      this.prisma.feedback.findMany({ where: { createdAt: { gte: since } } }),
      this.prisma.expense.aggregate({
        where: { createdAt: { gte: since } },
        _sum: { amount: true },
      }),
      this.prisma.employee.findMany({
        where: { active: true },
        include: { payments: { where: { period: thisPeriod(this.config.TIMEZONE) } } },
      }),
    ]);

    const revenue = round3(sales.reduce((s, x) => s + money(x.total), 0));
    const cost = round3(
      sales
        .flatMap((s) => s.items)
        .reduce((s, i) => s + (i.cost === null ? 0 : money(i.cost) * i.qty), 0),
    );
    const todays = sales.filter((s) => this.#day(s.createdAt) === today);
    const byMethod = { cash: 0, cliq: 0, tab: 0 } as Record<string, number>;
    for (const s of sales) byMethod[s.method] = round3((byMethod[s.method] ?? 0) + money(s.total));
    const byDay = new Map<string, { revenue: number; sales: number }>();
    for (let i = q.days - 1; i >= 0; i--)
      byDay.set(this.#day(new Date(now.getTime() - i * 86_400_000)), { revenue: 0, sales: 0 });
    for (const s of sales) {
      const d = byDay.get(this.#day(s.createdAt));
      if (d) {
        d.revenue = round3(d.revenue + money(s.total));
        d.sales++;
      }
    }
    const top = new Map<
      string,
      { productId: string; name: string; qty: number; revenue: number }
    >();
    for (const i of sales.flatMap((s) => s.items)) {
      const t = top.get(i.productId) ?? {
        productId: i.productId,
        name: i.name,
        qty: 0,
        revenue: 0,
      };
      t.qty += i.qty;
      t.revenue = round3(t.revenue + money(i.price) * i.qty);
      top.set(i.productId, t);
    }
    const owing = tabs.map((t) => money(t._sum.amount)).filter((b) => b > 0);
    const salaryTotal = round3(staff.reduce((s, e) => s + money(e.salary), 0));
    const salaryPaid = round3(
      staff.flatMap((e) => e.payments).reduce((s, p) => s + money(p.amount), 0),
    );
    const salaryDue = round3(
      staff.reduce((s, e) => {
        const paid = e.payments.reduce((a, p) => a + money(p.amount), 0);
        return s + Math.max(0, money(e.salary) - paid);
      }, 0),
    );

    return {
      days: q.days,
      today: {
        revenue: round3(todays.reduce((s, x) => s + money(x.total), 0)),
        sales: todays.length,
      },
      period: {
        revenue,
        sales: sales.length,
        averageBasket: sales.length ? round3(revenue / sales.length) : 0,
        grossProfit: round3(revenue - cost),
        expenses: money(expenses._sum.amount),
        byMethod,
        byDay: [...byDay].map(([date, v]) => ({ date, ...v })),
      },
      topSellers: [...top.values()].sort((a, b) => b.qty - a.qty).slice(0, 5),
      tabs: { owed: round3(owing.reduce((s, b) => s + b, 0)), customers: owing.length },
      stock: {
        products: products.length,
        low: products.filter((p) => p.stock > 0 && p.stock <= p.lowAt).length,
        out: products.filter((p) => p.stock <= 0).length,
        value: round3(
          products.reduce(
            (s, p) => s + (p.cost === null ? 0 : money(p.cost) * Math.max(0, p.stock)),
            0,
          ),
        ),
      },
      salaries: {
        total: salaryTotal,
        paid: salaryPaid,
        due: salaryDue,
      },
      feedback: {
        count: feedback.length,
        average: feedback.length
          ? Math.round((feedback.reduce((s, f) => s + f.rating, 0) / feedback.length) * 10) / 10
          : null,
        open: feedback.filter((f) => !f.resolvedAt && f.rating <= 3).length,
      },
    };
  }

  /** Per product: what sells, what runs out most, how long stock lasts, what to reorder. */
  @Get('stock')
  async stock(
    @Query(new ZodPipe(Days.extend({ days: z.coerce.number().int().min(1).max(366).default(30) })))
    q: { days: number },
  ) {
    const since = new Date(Date.now() - q.days * 86_400_000);
    const [products, moves] = await Promise.all([
      this.prisma.product.findMany({ where: { active: true } }),
      this.prisma.stockMove.findMany({ where: { createdAt: { gte: since } } }),
    ]);
    return {
      days: q.days,
      products: stockInsights(
        products,
        moves.map((m) => ({
          productId: m.productId,
          delta: m.delta,
          after: m.after,
          reason: m.reason,
          at: m.createdAt,
        })),
        q.days,
      ),
    };
  }
}
