import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Access, type Caller, CurrentCaller } from '../auth/access.js';
import { amount, phone, UuidPipe, ZodPipe } from '../platform/http.js';
import { CustomersService } from './customers.service.js';

const NewCustomer = z.object({
  name: z.string().trim().min(2).max(60),
  phone: phone.nullable().optional(),
  note: z.string().trim().max(300).nullable().optional(),
  tabLimit: z.coerce.number().min(0).max(100_000).nullable().optional(),
});
const Lookup = z.object({ phone });
const ListQuery = z.object({
  search: z.string().trim().max(60).optional(),
  owing: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});
const TabPayment = z.object({
  amount,
  method: z.enum(['cash', 'cliq']).default('cash'),
  note: z.string().trim().max(200).optional(),
});

@Controller('v1')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Post('kiosk/customers/lookup')
  @Access('kiosk')
  lookup(@Body(new ZodPipe(Lookup)) body: z.output<typeof Lookup>) {
    return this.customers.lookup(body.phone);
  }

  @Get('customers')
  @Access('manage')
  list(@Query(new ZodPipe(ListQuery)) q: z.output<typeof ListQuery>) {
    return this.customers.list(q.search, q.owing);
  }

  /** The debt ledger: everyone who owes, most first. */
  @Get('tabs')
  @Access('manage')
  tabs() {
    return this.customers.list(undefined, true);
  }

  @Get('customers/:id')
  @Access('manage')
  get(@Param('id', UuidPipe) id: string) {
    return this.customers.get(id);
  }

  @Post('customers')
  @Access('manage')
  create(
    @Body(new ZodPipe(NewCustomer)) body: z.output<typeof NewCustomer>,
    @CurrentCaller() c: Caller,
  ) {
    return this.customers.create(body, c);
  }

  @Patch('customers/:id')
  @Access('manage')
  update(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(NewCustomer.partial())) body: Partial<z.output<typeof NewCustomer>>,
    @CurrentCaller() c: Caller,
  ) {
    return this.customers.update(id, body, c);
  }

  @Post('customers/:id/tab/payments')
  @Access('manage')
  pay(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(TabPayment)) body: z.output<typeof TabPayment>,
    @CurrentCaller() c: Caller,
  ) {
    return this.customers.payTab(id, body.amount, body.method, body.note, c);
  }
}
