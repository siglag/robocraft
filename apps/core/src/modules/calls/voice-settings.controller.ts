import { type VoiceSettings, VoiceSettingsInput } from '@friday/contracts';
import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { ZodPipe } from '../../platform/http.js';
import { AuthGuard, Roles } from '../tenancy/auth.guard.js';
import { VoiceSettingsService } from './voice-settings.service.js';

/** How Friday sounds on calls. */
@Controller('settings/voice')
@UseGuards(AuthGuard)
export class VoiceSettingsController {
  constructor(private readonly voice: VoiceSettingsService) {}

  @Get()
  get(): Promise<VoiceSettings> {
    return this.voice.get();
  }

  @Put()
  @Roles('owner', 'manager')
  set(@Body(new ZodPipe(VoiceSettingsInput)) body: VoiceSettingsInput): Promise<VoiceSettings> {
    return this.voice.set(body);
  }
}
