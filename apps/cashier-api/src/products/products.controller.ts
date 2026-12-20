import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { Access, type Caller, CurrentCaller } from '../auth/access.js';
import { UuidPipe, ZodPipe } from '../platform/http.js';
import { ProductsService } from './products.service.js';

const price = z.coerce.number().min(0).max(1_000_000);
const NewProduct = z.object({
  name: z.string().trim().min(1).max(80),
  barcode: z.string().trim().min(3).max(40).nullable().optional(),
  category: z.string().trim().min(1).max(40).optional(),
  price,
  cost: price.nullable().optional(),
  stock: z.coerce.number().int().min(0).max(1_000_000).optional(),
  lowAt: z.coerce.number().int().min(0).max(100_000).optional(),
  unit: z.string().trim().min(1).max(12).optional(),
});
const ProductPatch = NewProduct.partial()
  .omit({ stock: true })
  .extend({ active: z.boolean().optional() });
const Restock = z.object({
  qty: z.coerce.number().int().min(1).max(100_000),
  note: z.string().trim().max(200).optional(),
});
const Count = z.object({
  stock: z.coerce.number().int().min(0).max(1_000_000),
  note: z.string().trim().max(200).optional(),
});
const ListQuery = z.object({
  search: z.string().trim().max(80).optional(),
  category: z.string().trim().max(40).optional(),
  status: z.enum(['ok', 'low', 'out']).optional(),
  all: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

@Controller('v1')
export class ProductsController {
  constructor(private readonly products: ProductsService) {}

  /** What the self-serve screen shows: everything on sale, out-of-stock items included. */
  @Get('catalog')
  @Access('kiosk')
  async catalog() {
    const items = await this.products.list({});
    return {
      categories: await this.products.categories(),
      products: items.map(({ cost: _c, lowAt: _l, ...p }) => p),
    };
  }

  @Get('products')
  @Access('manage')
  list(@Query(new ZodPipe(ListQuery)) q: z.output<typeof ListQuery>) {
    return this.products.list({ ...q, all: q.all ?? false });
  }

  @Get('products/:id')
  @Access('manage')
  get(@Param('id', UuidPipe) id: string) {
    return this.products.get(id);
  }

  @Post('products')
  @Access('manage')
  create(
    @Body(new ZodPipe(NewProduct)) body: z.output<typeof NewProduct>,
    @CurrentCaller() c: Caller,
  ) {
    return this.products.create(body, c);
  }

  @Patch('products/:id')
  @Access('manage')
  update(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(ProductPatch)) body: z.output<typeof ProductPatch>,
    @CurrentCaller() c: Caller,
  ) {
    return this.products.update(id, body, c);
  }

  @Post('products/:id/restock')
  @Access('manage')
  restock(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(Restock)) body: z.output<typeof Restock>,
    @CurrentCaller() c: Caller,
  ) {
    return this.products.changeStock(id, { add: body.qty }, body.note, c);
  }

  @Post('products/:id/count')
  @Access('manage')
  count(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(Count)) body: z.output<typeof Count>,
    @CurrentCaller() c: Caller,
  ) {
    return this.products.changeStock(id, { set: body.stock }, body.note, c);
  }
}
