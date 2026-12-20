import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Access, type Caller, CurrentCaller } from '../auth/access.js';
import { amount, period, phone, UuidPipe, ZodPipe } from '../platform/http.js';
import { StaffService } from './staff.service.js';

const NewEmployee = z.object({
  name: z.string().trim().min(2).max(60),
  role: z.string().trim().min(1).max(40).optional(),
  phone: phone.nullable().optional(),
  salary: z.coerce.number().min(0).max(1_000_000),
  payDay: z.coerce.number().int().min(1).max(28).optional(),
});
const EmployeePatch = NewEmployee.partial().extend({ active: z.boolean().optional() });
const Pay = z.object({
  period: period.optional(),
  amount: amount.optional(),
  method: z.enum(['cash', 'cliq', 'bank']).default('cash'),
  note: z.string().trim().max(200).optional(),
});
const NewExpense = z.object({
  category: z.string().trim().min(2).max(40),
  amount,
  note: z.string().trim().max(200).optional(),
});

@Controller('v1')
@Access('manage')
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  /** Everyone on staff and where this month's (or the given month's) salary stands. */
  @Get('salaries')
  salaries(
    @Query(new ZodPipe(z.object({ period: period.optional() }))) q: { period?: string | undefined },
  ) {
    return this.staff.salaries(q.period ?? this.staff.current());
  }

  @Post('staff')
  create(
    @Body(new ZodPipe(NewEmployee)) body: z.output<typeof NewEmployee>,
    @CurrentCaller() c: Caller,
  ) {
    return this.staff.create(body, c);
  }

  @Patch('staff/:id')
  update(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(EmployeePatch)) body: z.output<typeof EmployeePatch>,
    @CurrentCaller() c: Caller,
  ) {
    return this.staff.update(id, body, c);
  }

  @Post('staff/:id/salaries')
  pay(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(Pay)) body: z.output<typeof Pay>,
    @CurrentCaller() c: Caller,
  ) {
    return this.staff.pay(id, { ...body, period: body.period ?? this.staff.current() }, c);
  }

  @Get('expenses')
  expenses(
    @Query(new ZodPipe(z.object({ days: z.coerce.number().int().min(1).max(366).default(30) })))
    q: { days: number },
  ) {
    return this.staff.expenses(q.days);
  }

  @Post('expenses')
  addExpense(
    @Body(new ZodPipe(NewExpense)) body: z.output<typeof NewExpense>,
    @CurrentCaller() c: Caller,
  ) {
    return this.staff.addExpense(body, c);
  }
}
