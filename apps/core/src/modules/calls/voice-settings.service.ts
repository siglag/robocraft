import { defineTool } from '@friday/adapter-kit';
import {
  DEFAULT_VOICE,
  VOICE_SPEED,
  VOICES,
  type VoiceId,
  type VoiceSettings,
  type VoiceSettingsInput,
} from '@friday/contracts';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { z } from 'zod';
import { ToolCatalog } from '../../platform/agent-extensions.js';
import { PrismaService } from '../../platform/prisma.service.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { AuditService } from '../audit/audit.service.js';

/** Rounds to the 0.1 steps the apps show and keeps it in the range that still sounds natural. */
export function clampSpeed(speed: number): number {
  const stepped = Math.round(speed / VOICE_SPEED.step) * VOICE_SPEED.step;
  return Number(Math.min(VOICE_SPEED.max, Math.max(VOICE_SPEED.min, stepped)).toFixed(1));
}

type Listener = { tenantId: string; apply(settings: VoiceSettings): void };

/**
 * How Friday sounds on calls, set by each business (stored in its settings). Changes reach any
 * call in progress at once, so "slow down" is heard in the very next sentence.
 */
@Injectable()
export class VoiceSettingsService implements OnModuleInit {
  readonly #listeners = new Set<Listener>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContext,
    private readonly tools: ToolCatalog,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.tools.register(
      defineTool({
        id: 'voice.speed',
        description:
          'Change how fast you speak on calls, for this call and every call after. Use it right away when they say you talk too fast or too slow, then confirm in a few words.',
        risk: 'T1_REVERSIBLE',
        latency: 'fast',
        input: z.object({
          change: z.enum(['slower', 'faster', 'normal']).optional(),
          speed: z
            .number()
            .optional()
            .describe(`Exact speed, ${VOICE_SPEED.min} to ${VOICE_SPEED.max}; 1 is natural pace`),
        }),
        output: z.object({ speed: z.number() }),
        run: async ({ change, speed }) => {
          const now = (await this.get()).speed;
          const next =
            speed ??
            (change === 'slower'
              ? now - VOICE_SPEED.step
              : change === 'faster'
                ? now + VOICE_SPEED.step
                : 1);
          return { speed: (await this.set({ speed: next })).speed };
        },
        describe: async ({ change, speed }) =>
          `Speak ${speed ? `at ${speed}×` : (change ?? 'normally')}`,
      }),
    );
  }

  async get(): Promise<VoiceSettings> {
    const row = await this.prisma.db.tenant.findUnique({
      where: { id: this.tenant.tenantId },
      select: { settings: true },
    });
    const voice = (
      row?.settings as {
        voice?: { speed?: unknown; voice?: unknown; senseEmotion?: unknown };
      } | null
    )?.voice;
    return {
      speed: typeof voice?.speed === 'number' ? clampSpeed(voice.speed) : VOICE_SPEED.default,
      voice: VOICES.some((v) => v.id === voice?.voice) ? (voice?.voice as VoiceId) : DEFAULT_VOICE,
      senseEmotion: voice?.senseEmotion === true,
    };
  }

  async set(change: VoiceSettingsInput): Promise<VoiceSettings> {
    const tenantId = this.tenant.tenantId;
    const now = await this.get();
    const next: VoiceSettings = {
      speed: change.speed === undefined ? now.speed : clampSpeed(change.speed),
      voice: change.voice ?? now.voice,
      senseEmotion: change.senseEmotion ?? now.senseEmotion,
    };
    const row = await this.prisma.db.tenant.findUnique({
      where: { id: tenantId },
      select: { settings: true },
    });
    const settings = (row?.settings ?? {}) as Record<string, unknown>;
    await this.prisma.db.tenant.update({
      where: { id: tenantId },
      data: { settings: { ...settings, voice: next } },
    });
    await this.audit.record('voice.updated', next);
    for (const l of this.#listeners) if (l.tenantId === tenantId) l.apply(next);
    return next;
  }

  /** Calls in progress hear about changes; returns the unsubscribe. */
  listen(tenantId: string, apply: (settings: VoiceSettings) => void): () => void {
    const listener = { tenantId, apply };
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }
}
