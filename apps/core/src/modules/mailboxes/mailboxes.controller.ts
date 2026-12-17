import { MailboxInput, MailboxPatch } from '@friday/contracts';
import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { UuidPipe, ZodPipe } from '../../platform/http.js';
import { AuthGuard, CurrentPrincipal, type Principal, Roles } from '../tenancy/auth.guard.js';
import { MailboxesService } from './mailboxes.service.js';

const actor = (p: Principal) => `member:${p.member.id}`;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** A small page for the browser tab Google sends back to. */
function page(title: string, body: string, ok: boolean): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0c;color:#ececf1;font:16px/1.5 system-ui,sans-serif}
main{max-width:26rem;padding:2rem;text-align:center}.dot{width:56px;height:56px;border-radius:50%;margin:0 auto 1rem;display:grid;place-items:center;font-size:28px;background:${ok ? 'rgba(52,199,89,.16);color:#34c759' : 'rgba(255,69,58,.16);color:#ff453a'}}
h1{font-size:1.25rem;margin:.25rem 0}p{color:#a1a1aa}</style></head>
<body><main><div class="dot">${ok ? '✓' : '!'}</div><h1>${esc(title)}</h1><p>${esc(body)}</p></main></body></html>`;
}

/** The owner's email addresses and their purposes; Gmail sign-in for each. */
@Controller('mailboxes')
export class MailboxesController {
  constructor(private readonly mailboxes: MailboxesService) {}

  /** Where Google sends the owner back. Public: the signed state identifies the mailbox. */
  @Get('oauth/callback')
  @Header('Content-Type', 'text/html; charset=utf-8')
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
  ): Promise<string> {
    if (error || !code || !state)
      return page(
        'Not connected',
        error === 'access_denied'
          ? 'You chose not to give Friday access. You can try again from Settings any time.'
          : 'Google did not finish the sign-in. Try again from Settings.',
        false,
      );
    try {
      const { address } = await this.mailboxes.finishConnect(code, state);
      return page(
        'Connected',
        `Friday can now read, draft and send from ${address}. You can close this tab.`,
        true,
      );
    } catch (e) {
      return page('Not connected', e instanceof Error ? e.message : String(e), false);
    }
  }

  @Get()
  @UseGuards(AuthGuard)
  list() {
    return this.mailboxes.list();
  }

  @Post()
  @UseGuards(AuthGuard)
  @Roles('owner', 'manager')
  add(@Body(new ZodPipe(MailboxInput)) body: MailboxInput, @CurrentPrincipal() p: Principal) {
    return this.mailboxes.add(body, actor(p));
  }

  @Patch(':id')
  @UseGuards(AuthGuard)
  @Roles('owner', 'manager')
  patch(
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(MailboxPatch)) body: MailboxPatch,
    @CurrentPrincipal() p: Principal,
  ) {
    return this.mailboxes.patch(id, body, actor(p));
  }

  @Delete(':id')
  @UseGuards(AuthGuard)
  @Roles('owner', 'manager')
  @HttpCode(204)
  async remove(@Param('id', UuidPipe) id: string, @CurrentPrincipal() p: Principal) {
    await this.mailboxes.remove(id, actor(p));
  }

  @Post(':id/connect')
  @UseGuards(AuthGuard)
  @Roles('owner', 'manager')
  connect(@Param('id', UuidPipe) id: string) {
    return this.mailboxes.connectUrl(id);
  }
}
