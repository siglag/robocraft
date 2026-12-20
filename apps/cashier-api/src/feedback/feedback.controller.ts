import {
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { z } from 'zod';
import { ActivityService } from '../activity/activity.service.js';
import { Access, type Caller, CurrentCaller } from '../auth/access.js';
import { UuidPipe, ZodPipe } from '../platform/http.js';
import { PrismaService } from '../platform/prisma.service.js';

const NewFeedback = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(500).optional(),
  saleId: z.uuid().optional(),
});
const FeedbackPatch = z.object({
  resolved: z.boolean().optional(),
  reply: z.string().trim().max(500).optional(),
});
const ListQuery = z.object({
  open: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

/** What customers say after they pay, and what the shop did about it. */
@Controller('v1')
export class FeedbackController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
  ) {}

  @Post('kiosk/feedback')
  @Access('kiosk')
  async create(
    @Body(new ZodPipe(NewFeedback)) body: z.output<typeof NewFeedback>,
    @CurrentCaller() c: Caller,
  ) {
    const sale = body.saleId
      ? await this.prisma.sale.findUnique({ where: { id: body.saleId } })
      : null;
    const f = await this.prisma.feedback.create({
      data: {
        rating: body.rating,
        comment: body.comment || null,
        saleId: sale?.id ?? null,
        customerId: sale?.customerId ?? null,
      },
    });
    await this.activity.record(
      c,
      'feedback.added',
      `${'★'.repeat(body.rating)}${body.comment ? ` "${body.comment.slice(0, 80)}"` : ''}`,
      ['feedback'],
    );
    return { id: f.id };
  }

  @Get('feedback')
  @Access('manage')
  async list(@Query(new ZodPipe(ListQuery)) q: z.output<typeof ListQuery>) {
    const rows = await this.prisma.feedback.findMany({
      where: q.open ? { resolvedAt: null } : {},
      include: { customer: true },
      orderBy: { createdAt: 'desc' },
      take: q.limit,
    });
    return rows.map((f) => ({
      id: f.id,
      rating: f.rating,
      comment: f.comment,
      reply: f.reply,
      customer: f.customer ? { id: f.customer.id, name: f.customer.name } : null,
      saleId: f.saleId,
      resolved: f.resolvedAt !== null,
      at: f.createdAt.toISOString(),
    }));
  }

  @Patch('feedback/:id')
  @Access('manage')
  async update(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(FeedbackPatch)) body: z.output<typeof FeedbackPatch>,
    @CurrentCaller() c: Caller,
  ) {
    const f = await this.prisma.feedback.findUnique({ where: { id } });
    if (!f) throw new NotFoundException('No such feedback');
    await this.prisma.feedback.update({
      where: { id },
      data: {
        ...(body.reply !== undefined ? { reply: body.reply } : {}),
        ...(body.resolved !== undefined ? { resolvedAt: body.resolved ? new Date() : null } : {}),
      },
    });
    await this.activity.record(
      c,
      'feedback.updated',
      body.resolved ? 'Marked feedback as handled' : 'Replied to feedback',
      ['feedback'],
    );
    return { id };
  }
}
