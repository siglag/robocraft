import { existsSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SAMPLE_RATE = 48_000;
const CHIME_PATH = join(tmpdir(), 'friday-connect-chime-v1.wav');

/**
 * Generates a warm, mellow rising two-note connection chime (48 kHz 16-bit mono PCM WAV),
 * inspired by a soft marimba/bell interval (~480 ms) played right as a voice call connects.
 */
export function buildConnectChimeWav(): Buffer {
  const durationSec = 0.5;
  const numSamples = Math.floor(SAMPLE_RATE * durationSec);
  const pcm = Buffer.alloc(numSamples * 2);

  // Two overlapping warm harmonic notes: F4 (349.23 Hz) -> C5 (523.25 Hz) + soft A4 (440 Hz) bloom
  const notes = [
    { start: 0.0, freq: 349.23, gain: 0.42, decay: 9.5 },
    { start: 0.0, freq: 698.46, gain: 0.1, decay: 14.0 },
    { start: 0.105, freq: 523.25, gain: 0.48, decay: 7.5 },
    { start: 0.105, freq: 440.0, gain: 0.18, decay: 8.5 },
    { start: 0.105, freq: 1046.5, gain: 0.08, decay: 13.0 },
  ];

  for (let i = 0; i < numSamples; i++) {
    const t = i / SAMPLE_RATE;
    let sample = 0;
    for (const n of notes) {
      const dt = t - n.start;
      if (dt < 0) continue;
      // Soft 12 ms cosine attack prevents any click, followed by silky exponential decay.
      const attack = dt < 0.012 ? 0.5 - 0.5 * Math.cos((Math.PI * dt) / 0.012) : 1;
      const env = attack * Math.exp(-n.decay * dt);
      sample += Math.sin(2 * Math.PI * n.freq * dt) * n.gain * env;
    }
    // Gentle tail fade over the last 30 ms so the clip ends at zero cleanly.
    const remaining = durationSec - t;
    if (remaining < 0.03) sample *= remaining / 0.03;

    const clamped = Math.max(-1, Math.min(1, sample));
    pcm.writeInt16LE(Math.round(clamped * 32_767), i * 2);
  }

  // Standard 44-byte RIFF/WAVE PCM header.
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(SAMPLE_RATE * 2, 28); // byte rate
  header.writeUInt16LE(2, 32); // block align
  header.writeUInt16LE(16, 34); // bits per sample
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

let cachedPath: string | null = null;

/** Ensures the synthesized connect-chime WAV exists on disk and returns its path. */
export async function ensureConnectChime(): Promise<string> {
  if (cachedPath && existsSync(cachedPath)) return cachedPath;
  await writeFile(CHIME_PATH, buildConnectChimeWav());
  cachedPath = CHIME_PATH;
  return CHIME_PATH;
}
