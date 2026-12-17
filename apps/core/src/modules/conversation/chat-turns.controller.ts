import { Controller, ForbiddenException, Get, Param, UseGuards } from '@nestjs/common';
import { UuidPipe } from '../../platform/http.js';
import { AuthGuard, CurrentPrincipal, type Principal } from '../tenancy/auth.guard.js';
import { ChatTurns } from './chat-turns.js';
import { ConversationRepository } from './conversation.repository.js';

@Controller('threads')
@UseGuards(AuthGuard)
export class ChatTurnsController {
  constructor(
    private readonly turns: ChatTurns,
    private readonly repo: ConversationRepository,
  ) {}

  /** Friday's turn in progress on the thread (null when idle), for a chat screen just opened. */
  @Get(':id/turn')
  async turn(@Param('id', UuidPipe) id: string, @CurrentPrincipal() p: Principal) {
    const owner = await this.repo.threadOwner(id);
    if (!owner || owner.memberId !== p.member.id) throw new ForbiddenException();
    return { turn: this.turns.snapshot(id) };
  }
}
