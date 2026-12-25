import { createReadStream, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { VOICES } from '@friday/contracts';
import { Controller, Get, Header, NotFoundException, Param, StreamableFile } from '@nestjs/common';

/** Made by the voice worker's samples script (apps/voice-worker/src/samples.ts). */
const DIR = fileURLToPath(new URL('../../../assets/voice-samples/', import.meta.url));

/**
 * How each voice sounds, for the pickers in Settings. Public: the same short line for everyone, so
 * an audio player can fetch it without a token.
 */
@Controller('voices')
export class VoiceSamplesController {
  @Get(':id/sample.mp3')
  @Header('Content-Type', 'audio/mpeg')
  @Header('Cache-Control', 'public, max-age=86400')
  sample(@Param('id') id: string): StreamableFile {
    if (!VOICES.some((v) => v.id === id)) throw new NotFoundException();
    const file = `${DIR}${id}.mp3`;
    if (!existsSync(file)) throw new NotFoundException();
    return new StreamableFile(createReadStream(file));
  }
}
