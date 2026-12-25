import { AuthPort } from '@friday/adapter-kit';
import { MemberRole } from '@friday/contracts';
import {
  type CallHandler,
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  type NestInterceptor,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { Ports } from '../../platform/adapters.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { AccountsService } from './accounts.service.js';
import { type MemberRecord, type TenantRecord } from './tenancy.repository.js';
import { TenancyService } from './tenancy.service.js';

export interface Principal {
  tenant: TenantRecord;
  member: MemberRecord;
}

const ROLES = 'friday:roles';
/** Limits a route to some member roles. */
export const Roles = (...roles: MemberRole[]) => SetMetadata(ROLES, roles);

export function bearerFrom(header: string | undefined, query?: unknown): string | null {
  if (header?.startsWith('Bearer ')) return header.slice(7).trim() || null;
  return typeof query === 'string' && query.length > 0 ? query : null;
}

/** Verifies bearer tokens: account sessions, else AuthPort. */
@Injectable()
export class AuthService {
  constructor(
    private readonly ports: Ports,
    private readonly tenancy: TenancyService,
    private readonly accounts: AccountsService,
  ) {}

  /** Our own account sessions first, then the bound identity provider (dev sign-in locally). */
  async authenticate(token: string | null): Promise<Principal | null> {
    if (!token) return null;
    const direct = this.accounts.verify(token);
    if (direct) return this.tenancy.resolve(direct);
    const authPort = await this.ports.optional(AuthPort);
    const identity = authPort ? await authPort.verify(token) : null;
    return identity ? this.tenancy.resolve(identity) : null;
  }
}

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context
      .switchToHttp()
      .getRequest<{ headers: Record<string, string>; principal?: Principal }>();
    const principal = await this.auth.authenticate(bearerFrom(req.headers.authorization));
    if (!principal) throw new UnauthorizedException();
    const roles = this.reflector.getAllAndOverride<MemberRole[] | undefined>(ROLES, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (roles && !roles.includes(principal.member.role)) throw new ForbiddenException();
    req.principal = principal;
    return true;
  }
}

/**
 * Runs an authenticated route handler inside its tenant's context.
 * Guards can't do this: the handler doesn't continue the guard's async flow.
 */
@Injectable()
export class TenantScopeInterceptor implements NestInterceptor {
  constructor(private readonly tenant: TenantContext) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const principal = context.switchToHttp().getRequest<{ principal?: Principal }>().principal;
    if (!principal) return next.handle();
    const scope = { tenantId: principal.tenant.id, memberId: principal.member.id };
    return new Observable((subscriber) => {
      const subscription = this.tenant.run(scope, () => next.handle().subscribe(subscriber));
      return () => subscription.unsubscribe();
    });
  }
}

export const CurrentPrincipal = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Principal =>
    ctx.switchToHttp().getRequest<{ principal: Principal }>().principal,
);
