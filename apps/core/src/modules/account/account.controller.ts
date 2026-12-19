import { MeDto, RegisterDeviceBody, UpdateProfileBody } from '@friday/contracts';
import { Body, Controller, Get, HttpCode, Patch, Post, UseGuards } from '@nestjs/common';
import { ZodPipe } from '../../platform/http.js';
import { AuditService } from '../audit/audit.service.js';
import { ConversationService } from '../conversation/conversation.service.js';
import { AuthGuard, CurrentPrincipal, type Principal, Roles } from '../tenancy/auth.guard.js';
import { TenancyService } from '../tenancy/tenancy.service.js';

@Controller()
@UseGuards(AuthGuard)
export class AccountController {
  constructor(
    private readonly tenancy: TenancyService,
    private readonly conversation: ConversationService,
    private readonly audit: AuditService,
  ) {}

  @Get('me')
  async me(@CurrentPrincipal() p: Principal): Promise<MeDto> {
    const [member, avatar] = await Promise.all([
      this.tenancy.member(p.tenant.id, p.member.id),
      this.tenancy.avatar(p.tenant.id, p.member.id),
    ]);
    return {
      tenant: p.tenant,
      member: {
        id: member.id,
        role: member.role,
        displayName: member.displayName,
        locale: member.locale,
        avatar,
      },
      defaultThreadId: await this.conversation.defaultThread(p.member.id),
    };
  }

  /** The person's own name and picture. Anyone may change their own. */
  @Patch('me')
  async profile(
    @Body(new ZodPipe(UpdateProfileBody)) body: UpdateProfileBody,
    @CurrentPrincipal() p: Principal,
  ): Promise<MeDto> {
    await this.tenancy.updateMember(p.tenant.id, p.member.id, {
      ...(body.displayName === undefined ? {} : { displayName: body.displayName }),
      ...(body.avatar === undefined ? {} : { avatar: body.avatar }),
    });
    return this.me(p);
  }

  /** The app registers its FCM token so Friday can ring it (flows.md §3). */
  @Post('me/devices')
  @HttpCode(204)
  async device(
    @Body(new ZodPipe(RegisterDeviceBody)) body: RegisterDeviceBody,
    @CurrentPrincipal() p: Principal,
  ) {
    await this.tenancy.registerDevice(p.tenant.id, p.member.id, body);
  }

  @Get('audit')
  @Roles('owner', 'manager')
  recent() {
    return this.audit.recent(100);
  }
}
