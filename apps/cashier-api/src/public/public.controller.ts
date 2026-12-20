import { readFileSync } from 'node:fs';
import { Controller, Get, Header, Inject } from '@nestjs/common';
import { Access } from '../auth/access.js';
import { CONFIG, type Config } from '../platform/config.js';

const SKILL = readFileSync(new URL('../../skill/SKILL.md', import.meta.url), 'utf8');

@Controller()
@Access('public')
export class PublicController {
  constructor(@Inject(CONFIG) private readonly config: Config) {}

  @Get('health')
  health() {
    return { ok: true };
  }

  /** The skill that teaches an agent (Friday) to use this API. No secrets in it. */
  @Get('skill.md')
  @Header('Content-Type', 'text/markdown; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  skill(): string {
    return SKILL.replaceAll('{{BASE_URL}}', this.config.PUBLIC_URL.replace(/\/+$/, ''));
  }
}
