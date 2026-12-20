import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Access, type Caller, CurrentCaller } from '../auth/access.js';
import { phone, UuidPipe, ZodPipe } from '../platform/http.js';
import { SalesService } from './sales.service.js';

const Checkout = z.object({
  items: z
    .array(z.object({ productId: z.uuid(), qty: z.coerce.number().int().min(1).max(999) }))
    .min(1, 'The basket is empty')
    .max(100),
  method: z.enum(['cash', 'cliq', 'tab']),
  customer: z
    .union([
      z.object({ id: z.uuid() }),
      z.object({ phone, name: z.string().trim().min(2).max(60).optional() }),
    ])
    .optional(),
  reference: z.string().trim().max(60).optional(),
});
const day = z.coerce.date();
const ListQuery = z.object({
  from: day.optional(),
  to: day.optional(),
  method: z.enum(['cash', 'cliq', 'tab']).optional(),
  customerId: z.uuid().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(50),
});
const Refund = z.object({ note: z.string().trim().max(200).optional() });

@Controller('v1')
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @Post('checkout')
  @Access('kiosk')
  checkout(
    @Body(new ZodPipe(Checkout)) body: z.output<typeof Checkout>,
    @CurrentCaller() c: Caller,
  ) {
    return this.sales.checkout(body, c);
  }

  @Get('sales')
  @Access('manage')
  list(@Query(new ZodPipe(ListQuery)) q: z.output<typeof ListQuery>) {
    return this.sales.list(q);
  }

  @Get('sales/:id')
  @Access('manage')
  get(@Param('id', UuidPipe) id: string) {
    return this.sales.get(id);
  }

  @Post('sales/:id/refund')
  @Access('manage')
  refund(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(Refund)) body: z.output<typeof Refund>,
    @CurrentCaller() c: Caller,
  ) {
    return this.sales.refund(id, body.note, c);
  }
}
