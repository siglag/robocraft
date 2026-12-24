import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import { UuidPipe, ZodPipe } from '../platform/http.js';
import { Access, type Caller, CurrentCaller } from './access.js';
import { AuthService } from './auth.service.js';

const pin = z.string().regex(/^\d{4,8}$/, 'The PIN is 4 to 8 digits');
const PairDevice = z.object({ pin, name: z.string().trim().min(1).max(40).default('Tablet') });
const Unlock = z.object({ pin });
const ChangePin = z.object({ current: pin, next: pin });
const PairIntegration = z.object({
  code: z.string().trim().min(6).max(12),
  client: z.string().trim().max(40).default('Integration'),
});

type Incoming = { ip?: string; headers: Record<string, string | undefined> };
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
/** Behind the Cloudflare tunnel requests arrive from loopback; only then trust cf-connecting-ip. */
const who = (req: Incoming) => {
  const ip = req.ip ?? 'local';
  if (LOOPBACK.has(ip) && req.headers['cf-connecting-ip']) return req.headers['cf-connecting-ip'];
  return ip;
};

@Controller()
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('v1/devices/pair')
  @Access('public')
  pairDevice(
    @Body(new ZodPipe(PairDevice)) body: z.output<typeof PairDevice>,
    @Req() req: Incoming,
  ) {
    return this.auth.pairDevice(body.pin, body.name, who(req));
  }

  @Post('v1/owner/unlock')
  @Access('kiosk')
  unlock(@Body(new ZodPipe(Unlock)) body: z.output<typeof Unlock>, @Req() req: Incoming) {
    return this.auth.unlock(body.pin, who(req));
  }

  @Post('v1/owner/pin')
  @Access('owner')
  @HttpCode(204)
  async changePin(
    @Body(new ZodPipe(ChangePin)) body: z.output<typeof ChangePin>,
    @Req() req: Incoming,
  ) {
    await this.auth.changePin(body.current, body.next, who(req));
  }

  @Post('v1/integrations/codes')
  @Access('owner')
  code() {
    return this.auth.newPairingCode();
  }

  @Post('v1/integrations/pair')
  @Access('public')
  pair(
    @Body(new ZodPipe(PairIntegration)) body: z.output<typeof PairIntegration>,
    @Req() req: Incoming,
  ) {
    return this.auth.pairIntegration(body.code, body.client, who(req));
  }

  @Get('v1/keys')
  @Access('owner')
  keys() {
    return this.auth.keys();
  }

  @Delete('v1/keys/:id')
  @Access('owner')
  @HttpCode(204)
  async revoke(@Param('id', UuidPipe) id: string, @CurrentCaller() caller: Caller) {
    await this.auth.revoke(id, caller);
  }

  @Get('v1/whoami')
  @Access('kiosk')
  async whoami(@CurrentCaller() caller: Caller) {
    return { kind: caller.kind, name: caller.name, shop: await this.auth.shopName() };
  }
}
