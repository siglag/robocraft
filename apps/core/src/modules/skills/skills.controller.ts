import { type SkillDto, SkillInput, SkillPatch } from '@friday/contracts';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { UuidPipe, ZodPipe } from '../../platform/http.js';
import { AuthGuard, CurrentPrincipal, type Principal, Roles } from '../tenancy/auth.guard.js';
import { SkillsService } from './skills.service.js';

/** The owner's skills: what Friday knows how to do their way. */
@Controller('skills')
@UseGuards(AuthGuard)
export class SkillsController {
  constructor(private readonly skills: SkillsService) {}

  @Get()
  list(): Promise<SkillDto[]> {
    return this.skills.list();
  }

  @Post()
  @Roles('owner')
  add(
    @Body(new ZodPipe(SkillInput)) body: SkillInput,
    @CurrentPrincipal() p: Principal,
  ): Promise<SkillDto> {
    return this.skills.add(body, p.member.id);
  }

  @Patch(':id')
  @Roles('owner')
  patch(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(SkillPatch)) body: SkillPatch,
  ): Promise<SkillDto> {
    return this.skills.setEnabled(id, body.enabled);
  }

  @Delete(':id')
  @Roles('owner')
  @HttpCode(204)
  async remove(@Param('id', UuidPipe) id: string): Promise<void> {
    await this.skills.remove(id);
  }
}
