import { type TalkStyleDto, TalkStyleInput } from '@friday/contracts';
import { Body, Controller, Delete, Get, Post, Put, UseGuards } from '@nestjs/common';
import { ZodPipe } from '../../platform/http.js';
import { AuthGuard } from '../tenancy/auth.guard.js';
import { StyleService } from './style.service.js';

/** How Friday talks to the signed-in person: what it learned, and what they wrote themselves. */
@Controller('settings/style')
@UseGuards(AuthGuard)
export class StyleController {
  constructor(private readonly style: StyleService) {}

  @Get()
  get(): Promise<TalkStyleDto> {
    return this.style.get();
  }

  @Put()
  set(@Body(new ZodPipe(TalkStyleInput)) body: TalkStyleInput): Promise<TalkStyleDto> {
    return this.style.setCustom(body.custom);
  }

  /** Learn again now from their latest messages. */
  @Post('learn')
  learn(): Promise<TalkStyleDto> {
    return this.style.learnNow();
  }

  /** Forget what was learned (their own words stay). */
  @Delete('learned')
  forget(): Promise<TalkStyleDto> {
    return this.style.forgetLearned();
  }
}
