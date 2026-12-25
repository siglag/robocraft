import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ActivityService } from '../activity/activity.service.js';
import type { Caller } from '../auth/access.js';
import { CONFIG, type Config } from '../platform/config.js';
import { money, type Patch, round3 } from '../platform/http.js';
import { PrismaService } from '../platform/prisma.service.js';

export interface EmployeeInput {
  name: string;
  role?: string | undefined;
  phone?: string | null | undefined;
  salary: number;
  payDay?: number | undefined;
}

/** This month, as YYYY-MM, in the shop's time zone. */
export const thisPeriod = (tz: string, now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' })
    .format(now)
    .slice(0, 7);

/** Where a salary stands for a month. */
export function salaryStatus(
  salary: number,
  paid: number,
  payDay: number,
  period: string,
  today: string,
) {
  const due = round3(Math.max(0, salary - paid));
  if (due === 0) return { due, status: 'paid' as const };
  if (paid > 0) return { due, status: 'partly' as const };
  const dueDate = `${period}-${String(payDay).padStart(2, '0')}`;
  return { due, status: today >= dueDate ? ('due' as const) : ('upcoming' as const) };
}

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  get tz(): string {
    return this.config.TIMEZONE;
  }

  async salaries(period: string) {
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: this.tz }).format(new Date());
    const staff = await this.prisma.employee.findMany({
      where: { active: true },
      include: { payments: { where: { period }, orderBy: { paidAt: 'asc' } } },
      orderBy: { name: 'asc' },
    });
    const rows = staff.map((e) => {
      const salary = money(e.salary);
      const paid = round3(e.payments.reduce((s, p) => s + money(p.amount), 0));
      return {
        id: e.id,
        name: e.name,
        role: e.role,
        phone: e.phone,
        salary,
        payDay: e.payDay,
        paid,
        ...salaryStatus(salary, paid, e.payDay, period, today),
        payments: e.payments.map((p) => ({
          amount: money(p.amount),
          method: p.method,
          note: p.note,
          actor: p.actor,
          at: p.paidAt.toISOString(),
        })),
      };
    });
    return {
      period,
      total: round3(rows.reduce((s, r) => s + r.salary, 0)),
      paid: round3(rows.reduce((s, r) => s + r.paid, 0)),
      due: round3(rows.reduce((s, r) => s + r.due, 0)),
      staff: rows,
    };
  }

  current(): string {
    return thisPeriod(this.tz);
  }

  async create(input: EmployeeInput, caller: Caller) {
    const e = await this.prisma.employee.create({
      data: {
        name: input.name,
        role: input.role ?? 'Staff',
        phone: input.phone ?? null,
        salary: input.salary,
        payDay: input.payDay ?? 1,
      },
    });
    await this.activity.record(
      caller,
      'staff.added',
      `Added ${e.name} (${e.role}) at ${money(e.salary)} a month`,
      ['staff'],
    );
    return { id: e.id };
  }

  async update(id: string, patch: Patch<EmployeeInput & { active: boolean }>, caller: Caller) {
    const data = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined));
    const e = await this.prisma.employee.update({ where: { id }, data }).catch(() => {
      throw new NotFoundException('No such employee');
    });
    await this.activity.record(
      caller,
      'staff.updated',
      `Updated ${e.name}${patch.active === false ? ': no longer on staff' : ''}`,
      ['staff'],
    );
    return { id: e.id };
  }

  /** Pays (part of) a month's salary. Never more than what is left for that month. */
  async pay(
    id: string,
    p: { period: string; amount?: number | undefined; method: string; note?: string | undefined },
    caller: Caller,
  ) {
    const actor = ActivityService.actor(caller);
    const { name, amount } = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "employee" WHERE id = ${id}::uuid FOR UPDATE`;
      const e = await tx.employee.findUnique({
        where: { id },
        include: { payments: { where: { period: p.period } } },
      });
      if (!e?.active) throw new NotFoundException('No such employee');
      const left = round3(money(e.salary) - e.payments.reduce((s, x) => s + money(x.amount), 0));
      const paidAmount = p.amount ?? left;
      if (left <= 0)
        throw new ConflictException(`${e.name}'s salary for ${p.period} is already paid`);
      if (paidAmount > left + 0.0005)
        throw new ConflictException(`Only ${left} is left of ${e.name}'s salary for ${p.period}`);
      await tx.salaryPayment.create({
        data: {
          employeeId: id,
          period: p.period,
          amount: paidAmount,
          method: p.method,
          note: p.note ?? null,
          actor,
        },
      });
      return { name: e.name, amount: paidAmount };
    });
    await this.activity.record(
      caller,
      'salary.paid',
      `Paid ${name} ${amount} for ${p.period} (${p.method})`,
      ['staff'],
    );
    return (await this.salaries(p.period)).staff.find((s) => s.id === id);
  }

  async expenses(days: number) {
    const since = new Date(Date.now() - days * 86_400_000);
    const rows = await this.prisma.expense.findMany({
      where: { createdAt: { gte: since } },
      orderBy: { createdAt: 'desc' },
    });
    return {
      total: round3(rows.reduce((s, r) => s + money(r.amount), 0)),
      expenses: rows.map((r) => ({
        id: r.id,
        category: r.category,
        amount: money(r.amount),
        note: r.note,
        actor: r.actor,
        at: r.createdAt.toISOString(),
      })),
    };
  }

  async addExpense(
    input: { category: string; amount: number; note?: string | undefined },
    caller: Caller,
  ) {
    const r = await this.prisma.expense.create({
      data: {
        category: input.category,
        amount: input.amount,
        note: input.note ?? null,
        actor: ActivityService.actor(caller),
      },
    });
    await this.activity.record(
      caller,
      'expense.added',
      `Spent ${input.amount} on ${input.category}`,
      ['expenses'],
    );
    return { id: r.id };
  }
}
