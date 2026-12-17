/**
 * Makes the voice previews shown in Settings: each voice says its sample line through LiveKit
 * Inference, exactly as it sounds on calls, saved as an MP3 that core serves.
 *
 *   node --env-file=../../.env dist/samples.js [outDir] [voiceId…]
 *
 * Needs LIVEKIT_API_KEY / LIVEKIT_API_SECRET, and ffmpeg on PATH.
 */
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { sampleLine, VOICE_SPEED, VOICES } from '@friday/contracts';
import { inference, initializeLogger, tts as ttsKit } from '@livekit/agents';

const { SynthesizeStream } = ttsKit;

initializeLogger({ pretty: false, level: 'warn' });

const out = resolve(process.argv[2] ?? '../core/assets/voice-samples');
const only = new Set(process.argv.slice(3));
await mkdir(out, { recursive: true });

/** Raw 16-bit PCM to MP3 through ffmpeg. */
function encode(pcm: Buffer, sampleRate: number, channels: number, file: string): Promise<void> {
  return new Promise((ok, fail) => {
    const ff = spawn('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-f',
      's16le',
      '-ar',
      String(sampleRate),
      '-ac',
      String(channels),
      '-i',
      'pipe:0',
      '-codec:a',
      'libmp3lame',
      '-b:a',
      '64k',
      file,
    ]);
    ff.on('error', fail);
    ff.on('close', (code) => (code === 0 ? ok() : fail(new Error(`ffmpeg exited ${code}`))));
    ff.stdin.end(pcm);
  });
}

for (const v of VOICES) {
  if (only.size && !only.has(v.id)) continue;
  const tts = new inference.TTS({
    model: v.model as ConstructorParameters<typeof inference.TTS>[0]['model'],
    voice: v.voice,
    language: 'en',
    modelOptions: { speed: VOICE_SPEED.default },
  });
  const chunks: Buffer[] = [];
  let rate = 24_000;
  let channels = 1;
  // Inference voices only stream: push the line, end the input, read until the end marker.
  const stream = tts.stream();
  stream.pushText(sampleLine(v.id, v.name));
  stream.endInput();
  for await (const audio of stream) {
    if (audio === SynthesizeStream.END_OF_STREAM) break;
    const f = audio.frame;
    rate = f.sampleRate;
    channels = f.channels;
    chunks.push(Buffer.from(f.data.buffer, f.data.byteOffset, f.data.byteLength));
  }
  const file = join(out, `${v.id}.mp3`);
  await encode(Buffer.concat(chunks), rate, channels, file);
  console.log(`${v.id}: ${file}`);
  await tts.close();
}
process.exit(0);
