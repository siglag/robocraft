import type { OverviewDto } from '@friday/contracts';
import { Controller, Get, UseGuards } from '@nestjs/common';
import { AuthGuard } from '../tenancy/auth.guard.js';
import { OverviewService } from './overview.service.js';

/** The home dashboard's numbers. */
@Controller('overview')
@UseGuards(AuthGuard)
export class OverviewController {
  constructor(private readonly overview: OverviewService) {}

  @Get()
  get(): Promise<OverviewDto> {
    return this.overview.get();
  }
}
