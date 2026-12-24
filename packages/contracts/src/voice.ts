import { z } from 'zod';

/** How fast Friday speaks on calls, as a multiple of the voice's natural pace. */
export const VOICE_SPEED = { min: 0.7, max: 1.3, step: 0.1, default: 1 } as const;

/**
 * Voices Friday can speak with, tested on calls. Expressive ones can also laugh, sigh and breathe
 * and take free-form delivery ("slow and teasing"); the rest do pauses, pace and emotion.
 */
export const VOICES = [
  {
    id: 'ara',
    name: 'Ara',
    note: 'Warm, grounded and witty — chuckles, giggles, sighs and laugh-speaks',
    model: 'xai/tts-1',
    voice: 'ara',
    expressive: true,
  },
  {
    id: 'eve',
    name: 'Eve',
    note: 'Bright, lively and playful — laughs, giggles and sighs naturally',
    model: 'xai/tts-1',
    voice: 'eve',
    expressive: true,
  },
  {
    id: 'friday',
    name: 'Friday',
    note: 'Irish, quick and dry: the lab-assistant voice',
    model: 'cartesia/sonic-3.5',
    voice: 'd79d2b77-9192-4e10-9407-5d43ca034803',
    expressive: false,
  },
  {
    id: 'jacqueline',
    name: 'Jacqueline',
    note: 'Clear and calm',
    model: 'cartesia/sonic-3.5',
    voice: '9626c31c-bec5-4cca-baa8-f8ba9e84c8bc',
    expressive: false,
  },
  {
    id: 'tessa',
    name: 'Tessa',
    note: 'Warm, like a close friend',
    model: 'cartesia/sonic-3.5',
    voice: '6ccbfb76-1fc6-48f7-b71d-91ac6298247b',
    expressive: false,
  },
  {
    id: 'ariana',
    name: 'Ariana',
    note: 'Friendly and welcoming',
    model: 'cartesia/sonic-3.5',
    voice: 'ec1e269e-9ca0-402f-8a18-58e0e022355a',
    expressive: false,
  },
  {
    id: 'maya',
    name: 'Maya',
    note: 'Casual and easygoing',
    model: 'cartesia/sonic-3.5',
    voice: 'cbaf8084-f009-4838-a096-07ee2e6612b1',
    expressive: false,
  },
  {
    id: 'ashley',
    name: 'Ashley',
    note: 'Laughs, breathes, plays with how she says things',
    model: 'inworld/inworld-tts-2',
    voice: 'Ashley',
    expressive: true,
  },
  {
    id: 'olivia',
    name: 'Olivia',
    note: 'Laughs, breathes, plays with how she says things',
    model: 'inworld/inworld-tts-2',
    voice: 'Olivia',
    expressive: true,
  },
  {
    id: 'luna',
    name: 'Luna',
    note: 'Laughs, breathes, plays with how she says things',
    model: 'inworld/inworld-tts-2',
    voice: 'Luna',
    expressive: true,
  },
  {
    id: 'hana',
    name: 'Hana',
    note: 'Laughs, breathes, plays with how she says things',
    model: 'inworld/inworld-tts-2',
    voice: 'Hana',
    expressive: true,
  },
] as const;
export type VoiceId = (typeof VOICES)[number]['id'];
export const DEFAULT_VOICE: VoiceId = 'ara';
/** What each voice says in its preview sample. */
export const VOICE_SAMPLE_LINE: Partial<Record<string, string>> = {
  friday:
    "Morning, boss. Numbers are in, one supplier's running late, and I've already lined up a backup. Want me to make the call?",
};
export const sampleLine = (id: string, name: string) =>
  VOICE_SAMPLE_LINE[id] ??
  `Hi, I'm ${name}. I keep an eye on the business while you get on with your day, and I'll call you when something needs you.`;

export const voiceById = (id: string) =>
  VOICES.find((v) => v.id === id) ?? VOICES.find((v) => v.id === DEFAULT_VOICE) ?? VOICES[0];

const VoiceIdSchema = z.enum(VOICES.map((v) => v.id) as [VoiceId, ...VoiceId[]]);

export const VoiceSettings = z.object({
  speed: z.number().min(VOICE_SPEED.min).max(VOICE_SPEED.max),
  voice: VoiceIdSchema,
  /** When on, listen for laughs, sighs, and mood in the caller's voice (off by default). */
  senseEmotion: z.boolean().default(false),
});
export type VoiceSettings = z.infer<typeof VoiceSettings>;

/** A change to some of the voice settings. */
export const VoiceSettingsInput = VoiceSettings.partial().refine(
  (v) => v.speed !== undefined || v.voice !== undefined || v.senseEmotion !== undefined,
  'Set a speed, voice, or mood sensing option',
);
export type VoiceSettingsInput = z.infer<typeof VoiceSettingsInput>;
