import { timingSafeEqual } from 'node:crypto';
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
  type OnModuleInit,
  UnauthorizedException,
} from '@nestjs/common';
import { ActivityService } from '../activity/activity.service.js';
import { CONFIG, type Config } from '../platform/config.js';
import { PrismaService } from '../platform/prisma.service.js';
import { RateLimit } from '../platform/rate-limit.js';
import type { Caller, KeyKind } from './access.js';
import { checkPin, hashKey, hashPin, newCode, newKey } from './keys.js';

const OWNER_HOURS = 12;
const CODE_MINUTES = 10;
const CODE_TRIES = 5;

@Injectable()
export class AuthService implements OnModuleInit {
  readonly #pinTries = new RateLimit(5, 60_000);
  readonly #pairTries = new RateLimit(10, 60_000);

  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** First start: the shop row, with the owner PIN from the environment. */
  async onModuleInit(): Promise<void> {
    const shop = await this.prisma.shop.findUnique({ where: { id: 1 } });
    if (!shop)
      await this.prisma.shop.create({
        data: { id: 1, pinHash: await hashPin(this.config.OWNER_PIN) },
      });
  }

  async #pinOk(pin: string, who: string): Promise<void> {
    this.#pinTries.check(who);
    const shop = await this.prisma.shop.findUniqueOrThrow({ where: { id: 1 } });
    if (!(await checkPin(pin, shop.pinHash))) throw new UnauthorizedException('Wrong PIN');
  }

  async #issue(kind: KeyKind, name: string, hours?: number) {
    const key = newKey();
    const expiresAt = hours ? new Date(Date.now() + hours * 3_600_000) : null;
    const row = await this.prisma.apiKey.create({
      data: { kind, name, hash: key.hash, prefix: key.prefix, expiresAt },
    });
    return { token: key.token, keyId: row.id, expiresAt: expiresAt?.toISOString() ?? null };
  }

  /** A tablet joins the shop with the owner PIN. */
  async pairDevice(pin: string, name: string, who: string) {
    await this.#pinOk(pin, who);
    const key = await this.#issue('device', name);
    const caller: Caller = { keyId: key.keyId, kind: 'owner', name: 'Owner' };
    await this.activity.record(caller, 'device.paired', `Added the tablet "${name}"`, ['keys']);
    return { token: key.token, shop: await this.shopName() };
  }

  /** The owner unlocks the tablet's back office for a few hours. */
  async unlock(pin: string, who: string) {
    await this.#pinOk(pin, who);
    return this.#issue('owner', 'Owner', OWNER_HOURS);
  }

  async changePin(current: string, next: string, who: string) {
    await this.#pinOk(current, who);
    await this.prisma.shop.update({ where: { id: 1 }, data: { pinHash: await hashPin(next) } });
  }

  /** A one-time code the owner reads to Friday (or types into another system). */
  async newPairingCode() {
    await this.prisma.pairingCode.updateMany({
      where: { usedAt: null, expiresAt: { gt: new Date() } },
      data: { expiresAt: new Date() },
    });
    const code = newCode();
    const expiresAt = new Date(Date.now() + CODE_MINUTES * 60_000);
    await this.prisma.pairingCode.create({ data: { codeHash: hashKey(code), expiresAt } });
    const base = this.config.PUBLIC_URL.replace(/\/+$/, '');
    return {
      code,
      expiresAt: expiresAt.toISOString(),
      baseUrl: base,
      pairPath: '/v1/integrations/pair',
      skillUrl: `${base}/skill.md`,
    };
  }

  /** Another system trades a pairing code for its own key. Codes work once, for 10 minutes. */
  async pairIntegration(code: string, client: string, who: string) {
    this.#pairTries.check(who);
    const live = await this.prisma.pairingCode.findFirst({
      where: { usedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
    });
    if (!live) throw new BadRequestException('No pairing code is open. Make one on the tablet.');
    const expected = Buffer.from(live.codeHash, 'utf8');
    const actual = Buffer.from(hashKey(code.replace(/\D/g, '')), 'utf8');
    const match = expected.length === actual.length && timingSafeEqual(expected, actual);
    if (!match) {
      const updated = await this.prisma.pairingCode.update({
        where: { id: live.id },
        data: { attempts: { increment: 1 } },
        select: { attempts: true },
      });
      if (updated.attempts >= CODE_TRIES) {
        await this.prisma.pairingCode.update({
          where: { id: live.id },
          data: { expiresAt: new Date() },
        });
      }
      throw new UnauthorizedException(
        updated.attempts >= CODE_TRIES ? 'Too many wrong codes. Make a new one.' : 'Wrong code',
      );
    }
    const claimed = await this.prisma.pairingCode.updateMany({
      where: { id: live.id, usedAt: null, expiresAt: { gt: new Date() } },
      data: { usedAt: new Date() },
    });
    if (claimed.count !== 1)
      throw new BadRequestException('That pairing code has already been used or expired.');
    const name = client.trim().slice(0, 40) || 'Integration';
    const key = await this.#issue('integration', name);
    await this.activity.record(
      { keyId: key.keyId, kind: 'integration', name },
      'integration.paired',
      `${name} connected to the till`,
      ['keys'],
    );
    return { token: key.token, shop: await this.shopName() };
  }

  async keys() {
    const rows = await this.prisma.apiKey.findMany({
      where: { revokedAt: null, kind: { in: ['device', 'integration'] } },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map((k) => ({
      id: k.id,
      kind: k.kind,
      name: k.name,
      prefix: k.prefix,
      createdAt: k.createdAt.toISOString(),
      lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
    }));
  }

  async revoke(id: string, caller: Caller) {
    const key = await this.prisma.apiKey.findFirst({ where: { id, revokedAt: null } });
    if (!key) throw new NotFoundException('No such key');
    await this.prisma.apiKey.update({ where: { id }, data: { revokedAt: new Date() } });
    await this.activity.record(caller, 'key.revoked', `Disconnected ${key.name}`, ['keys']);
  }

  async shopName(): Promise<string> {
    return (await this.prisma.shop.findUniqueOrThrow({ where: { id: 1 } })).name;
  }
}
