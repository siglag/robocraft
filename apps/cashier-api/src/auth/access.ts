import {
  type CanActivate,
  createParamDecorator,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PrismaService } from '../platform/prisma.service.js';
import { hashKey } from './keys.js';

export type KeyKind = 'device' | 'owner' | 'integration';

/** Who is calling: the tablet, the owner (tablet unlocked with the PIN) or a paired system. */
export interface Caller {
  readonly keyId: string;
  readonly kind: KeyKind;
  readonly name: string;
}

/**
 * kiosk: any key (the self-serve screen). manage: the owner or a paired system (stock, sales,
 * customers, staff…). owner: the owner only (PIN, pairing codes, keys).
 */
export type Level = 'public' | 'kiosk' | 'manage' | 'owner';
const ACCESS = 'access';
export const Access = (level: Level) => SetMetadata(ACCESS, level);

const allowed: Record<Exclude<Level, 'public'>, KeyKind[]> = {
  kiosk: ['device', 'owner', 'integration'],
  manage: ['owner', 'integration'],
  owner: ['owner'],
};

export const CurrentCaller = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): Caller => ctx.switchToHttp().getRequest().caller,
);

/** Every route says who may call it; a route that doesn't is closed. */
@Injectable()
export class AccessGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const level = this.reflector.getAllAndOverride<Level | undefined>(ACCESS, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
    if (level === 'public') return true;
    if (!level) throw new ForbiddenException('Closed');
    const req = ctx
      .switchToHttp()
      .getRequest<{ headers: Record<string, string | undefined>; caller?: Caller }>();
    const header = req.headers.authorization ?? '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const caller = token ? await this.resolve(token) : null;
    if (!caller) throw new UnauthorizedException('Missing or expired key');
    if (!allowed[level].includes(caller.kind))
      throw new ForbiddenException(
        level === 'owner' ? 'Only the owner can do this' : 'This key cannot do this',
      );
    req.caller = caller;
    return true;
  }

  async resolve(token: string): Promise<Caller | null> {
    const key = await this.prisma.apiKey.findUnique({ where: { hash: hashKey(token) } });
    const now = new Date();
    if (!key || key.revokedAt || (key.expiresAt && key.expiresAt < now)) return null;
    // Note when it was last used, at most once a minute.
    if (!key.lastUsedAt || now.getTime() - key.lastUsedAt.getTime() > 60_000)
      await this.prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: now } });
    return { keyId: key.id, kind: key.kind as KeyKind, name: key.name };
  }
}
