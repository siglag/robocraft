import { Body, Controller, Get, Patch } from '@nestjs/common';
import { z } from 'zod';
import { ActivityService } from '../activity/activity.service.js';
import { Access, type Caller, CurrentCaller } from '../auth/access.js';
import { money, ZodPipe } from '../platform/http.js';
import { PrismaService } from '../platform/prisma.service.js';

const ShopPatch = z.object({
  name: z.string().trim().min(1).max(60).optional(),
  currency: z.string().trim().toUpperCase().length(3).optional(),
  cliqAlias: z.string().trim().max(40).nullable().optional(),
  cliqName: z.string().trim().max(60).nullable().optional(),
  tabLimit: z.coerce.number().min(0).max(100_000).optional(),
});

/** The shop's name, currency, CliQ details and default tab limit. */
@Controller('v1/shop')
export class ShopController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
  ) {}

  @Get()
  @Access('kiosk')
  async get() {
    const s = await this.prisma.shop.findUniqueOrThrow({ where: { id: 1 } });
    return {
      name: s.name,
      currency: s.currency,
      cliqAlias: s.cliqAlias,
      cliqName: s.cliqName,
      tabLimit: money(s.tabLimit),
    };
  }

  @Patch()
  @Access('owner')
  async patch(
    @Body(new ZodPipe(ShopPatch)) body: z.output<typeof ShopPatch>,
    @CurrentCaller() caller: Caller,
  ) {
    await this.prisma.shop.update({
      where: { id: 1 },
      data: Object.fromEntries(Object.entries(body).filter(([, v]) => v !== undefined)),
    });
    await this.activity.record(caller, 'shop.updated', 'Updated the shop settings', ['shop']);
    return this.get();
  }
}
