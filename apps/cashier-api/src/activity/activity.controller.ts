import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { Access } from '../auth/access.js';
import { ZodPipe } from '../platform/http.js';
import { ActivityService } from './activity.service.js';

@Controller('v1/activity')
@Access('manage')
export class ActivityController {
  constructor(private readonly activity: ActivityService) {}

  /** Who did what, newest first: the self checkout, the owner, Friday. */
  @Get()
  list(
    @Query(new ZodPipe(z.object({ limit: z.coerce.number().int().min(1).max(200).default(50) })))
    q: { limit: number },
  ) {
    return this.activity.list(q.limit);
  }
}
