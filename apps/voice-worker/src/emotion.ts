import { stt } from '@livekit/agents';

/**
 * Extracts paralinguistic vocal styles and emotions from Inworld STT's `voice_profile` metadata
 * (laughing, crying, whispering, shouting, happy, sad, angry, fearful, surprised, tender) so
 * Friday can hear how the caller feels — not just the literal words.
 */

export interface ScoredLabel {
  readonly label?: string;
  readonly confidence?: number;
}

export interface VoiceProfile {
  readonly emotion?: readonly ScoredLabel[];
  readonly vocalStyle?: readonly ScoredLabel[];
}

function scoreOf(list: readonly ScoredLabel[] | undefined, name: string): number {
  if (!list) return 0;
  for (const item of list) {
    if (item.label?.toLowerCase() === name) return item.confidence ?? 0;
  }
  return 0;
}

function topEmotion(list: readonly ScoredLabel[] | undefined): ScoredLabel | null {
  if (!list) return null;
  let best: ScoredLabel | null = null;
  for (const item of list) {
    const label = item.label?.toLowerCase();
    if (!label || label === 'unclear') continue;
    if (!best || (item.confidence ?? 0) > (best.confidence ?? 0)) best = item;
  }
  return best;
}

/**
 * Turns a raw `voice_profile` into concise human cues (e.g. `["laughing/giggling"]`),
 * or an empty list when the caller sounds ordinary. Thresholds are deliberately strict so relaxed
 * or quiet late-night speech never falsely triggers sadness/crying.
 */
export function extractVoiceCues(profile: VoiceProfile | undefined | null): string[] {
  if (!profile) return [];
  const cues: string[] = [];

  const laughing = scoreOf(profile.vocalStyle, 'laughing');
  const crying = scoreOf(profile.vocalStyle, 'crying');
  const shouting = scoreOf(profile.vocalStyle, 'shouting');
  const singing = scoreOf(profile.vocalStyle, 'singing');

  if (laughing >= 0.42) cues.push('laughing/giggling');
  if (crying >= 0.45 && laughing < 0.2) cues.push('crying/sobbing');
  if (shouting >= 0.55) cues.push('raising their voice');
  if (singing >= 0.6) cues.push('singing');

  const top = topEmotion(profile.emotion);
  const topLabel = top?.label?.toLowerCase();
  const topConf = top?.confidence ?? 0;
  // Only report an emotion when it is genuinely dominant (strictly beats neutral/calm) and high-confidence.
  if (topLabel && topLabel !== 'neutral' && topLabel !== 'calm') {
    const minConf = topLabel === 'sad' ? 0.78 : 0.7;
    const contradictsLaugh = topLabel === 'sad' && laughing >= 0.15;
    if (topConf >= minConf && !contradictsLaugh) {
      const friendly: Record<string, string> = {
        happy: 'sounding happy/amused',
        sad: 'sounding genuinely sad',
        angry: 'sounding frustrated/angry',
        fearful: 'sounding anxious/scared',
        surprised: 'sounding surprised',
        tender: 'sounding warm/tender',
        disgusted: 'sounding annoyed',
      };
      const desc = friendly[topLabel];
      if (desc) cues.push(desc);
    }
  }

  return cues;
}

/**
 * When a caller laughs or cries with no spoken words (empty transcript), synthesizes a short
 * non-verbal marker so the voice session still hears them and lets Friday respond.
 */
export function synthesizeNonverbalText(profile: VoiceProfile | undefined | null): string | null {
  if (!profile) return null;
  if (scoreOf(profile.vocalStyle, 'crying') >= 0.5 && scoreOf(profile.vocalStyle, 'laughing') < 0.2)
    return '(crying)';
  if (scoreOf(profile.vocalStyle, 'laughing') >= 0.5) return '(laughs)';
  return null;
}

/** Collects vocal/emotional cues across the final STT chunks of one caller turn. */
export class VoiceCueTracker {
  readonly #cues = new Set<string>();
  #enabled: boolean;

  constructor(enabled = false) {
    this.#enabled = enabled;
  }

  get enabled(): boolean {
    return this.#enabled;
  }

  setEnabled(on: boolean): void {
    this.#enabled = on;
    if (!on) this.#cues.clear();
  }

  observe(profile: VoiceProfile | undefined | null): void {
    if (!this.#enabled) return;
    for (const cue of extractVoiceCues(profile)) this.#cues.add(cue);
  }

  /** Returns the accumulated cues for this turn and clears the buffer for the next turn. */
  take(): string | undefined {
    if (!this.#enabled || this.#cues.size === 0) return undefined;
    const summary = [...this.#cues].join(', ');
    this.#cues.clear();
    return summary;
  }
}

function profileOf(ev: stt.SpeechEvent): VoiceProfile | undefined {
  const meta = ev.alternatives?.[0]?.metadata;
  if (!meta || typeof meta !== 'object') return undefined;
  const vp =
    (meta as { voice_profile?: unknown; voiceProfile?: unknown }).voice_profile ??
    (meta as { voiceProfile?: unknown }).voiceProfile;
  return vp && typeof vp === 'object' ? (vp as VoiceProfile) : undefined;
}

/**
 * Wraps the output stream of `Agent.default.sttNode` without touching the upstream audio stream
 * (preserving `manualFlush` ordering), capturing caller emotions and non-verbal vocalizations.
 */
export function trackVoiceCues(
  source: ReadableStream<stt.SpeechEvent | string>,
  tracker: VoiceCueTracker,
): ReadableStream<stt.SpeechEvent | string> {
  const reader = source.getReader();
  return new ReadableStream<stt.SpeechEvent | string>({
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
        return;
      }
      if (
        tracker.enabled &&
        typeof value !== 'string' &&
        value.type === stt.SpeechEventType.FINAL_TRANSCRIPT
      ) {
        const profile = profileOf(value);
        tracker.observe(profile);
        const first = value.alternatives?.[0];
        if (first && !first.text.trim()) {
          const nonverbal = synthesizeNonverbalText(profile);
          if (nonverbal && value.alternatives) {
            const patched: stt.SpeechEvent = {
              ...value,
              alternatives: [{ ...first, text: nonverbal }, ...value.alternatives.slice(1)],
            };
            controller.enqueue(patched);
            return;
          }
        }
      }
      controller.enqueue(value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}
