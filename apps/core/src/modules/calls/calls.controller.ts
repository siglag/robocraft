import { Controller, HttpCode, Param, Post, UseGuards } from '@nestjs/common';
import { UuidPipe } from '../../platform/http.js';
import { AuthGuard, CurrentPrincipal, type Principal } from '../tenancy/auth.guard.js';
import { CallsService } from './calls.service.js';

@Controller('calls')
@UseGuards(AuthGuard)
export class CallsController {
  constructor(private readonly calls: CallsService) {}

  /** The member calls Friday. */
  @Post()
  start(@CurrentPrincipal() p: Principal) {
    return this.calls.startInbound(p.member.id);
  }

  @Post(':id/answer')
  answer(@Param('id', UuidPipe) id: string, @CurrentPrincipal() p: Principal) {
    return this.calls.answer(id, p.member.id);
  }

  @Post(':id/decline')
  @HttpCode(204)
  async decline(@Param('id', UuidPipe) id: string, @CurrentPrincipal() p: Principal) {
    await this.calls.decline(id, p.member.id);
  }

  @Post(':id/end')
  @HttpCode(204)
  async end(@Param('id', UuidPipe) id: string, @CurrentPrincipal() p: Principal) {
    await this.calls.endForMember(id, p.member.id);
  }
}
