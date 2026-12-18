import {
  MarketDiscoverInput,
  MarketEntryInput,
  MarketEntryPatch,
  MarketEventInput,
  MarketKind,
} from '@friday/contracts';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { UuidPipe, ZodPipe } from '../../platform/http.js';
import { AuthGuard, CurrentPrincipal, type Principal, Roles } from '../tenancy/auth.guard.js';
import { MarketService } from './market.service.js';

const ListQuery = z.object({
  kind: MarketKind.optional(),
  q: z.string().max(200).optional(),
});

const actor = (p: Principal) => `member:${p.member.id}`;

/** The Market screen: clients, leads and competitors. Owners and managers edit. */
@Controller('market')
@UseGuards(AuthGuard)
export class MarketController {
  constructor(private readonly market: MarketService) {}

  @Get()
  list(@Query(new ZodPipe(ListQuery)) q: z.infer<typeof ListQuery>) {
    return this.market.list(q.kind, q.q);
  }

  @Get(':id')
  get(@Param('id', UuidPipe) id: string) {
    return this.market.get(id);
  }

  /** What happened with them, newest first. */
  @Get(':id/events')
  events(@Param('id', UuidPipe) id: string) {
    return this.market.events(id);
  }

  @Post(':id/events')
  @Roles('owner', 'manager')
  addEvent(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(MarketEventInput)) body: MarketEventInput,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.market.addEvent(id, body, actor(p));
  }

  @Post()
  @Roles('owner', 'manager')
  create(
    @Body(new ZodPipe(MarketEntryInput)) body: MarketEntryInput,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.market.create(body, actor(p));
  }

  @Patch(':id')
  @Roles('owner', 'manager')
  patch(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(MarketEntryPatch)) body: MarketEntryPatch,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.market.patch(id, body, actor(p));
  }

  @Delete(':id')
  @Roles('owner', 'manager')
  @HttpCode(204)
  async remove(@Param('id', UuidPipe) id: string, @CurrentPrincipal() p: Principal) {
    await this.market.remove(id, actor(p));
  }

  @Post(':id/research')
  @Roles('owner', 'manager')
  research(@Param('id', UuidPipe) id: string, @CurrentPrincipal() p: Principal) {
    return this.market.research(id, p.member.id);
  }

  @Post('discover')
  @Roles('owner', 'manager')
  @HttpCode(202)
  async discover(
    @Body(new ZodPipe(MarketDiscoverInput)) body: MarketDiscoverInput,
    @CurrentPrincipal() p: Principal,
  ) {
    await this.market.discover(body, p.member.id);
    return { started: true };
  }
}
