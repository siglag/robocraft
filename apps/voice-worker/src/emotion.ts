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

function topNonNeutralEmotion(list: readonly ScoredLabel[] | undefined): ScoredLabel | null {
  if (!list) return null;
  let best: ScoredLabel | null = null;
  for (const item of list) {
    const label = item.label?.toLowerCase();
    if (!label || label === 'neutral' || label === 'calm' || label === 'unclear') continue;
    if (!best || (item.confidence ?? 0) > (best.confidence ?? 0)) best = item;
  }
  return best;
}

/**
 * Turns a raw `voice_profile` into concise human cues (e.g. `["laughing/giggling", "happy"]`),
 * or an empty list when the caller sounds neutral/ordinary.
 */
export function extractVoiceCues(profile: VoiceProfile | undefined | null): string[] {
  if (!profile) return [];
  const cues: string[] = [];

  const laughing = scoreOf(profile.vocalStyle, 'laughing');
  const crying = scoreOf(profile.vocalStyle, 'crying');
  const whispering = scoreOf(profile.vocalStyle, 'whispering');
  const shouting = scoreOf(profile.vocalStyle, 'shouting');
  const singing = scoreOf(profile.vocalStyle, 'singing');
  const sad = scoreOf(profile.emotion, 'sad');
  const fearful = scoreOf(profile.emotion, 'fearful');

  if (laughing >= 0.18) cues.push('laughing/giggling');
  if (crying >= 0.1) cues.push('crying/sobbing');
  if (shouting >= 0.28) cues.push('raising their voice');
  if (singing >= 0.35) cues.push('singing');
  if (whispering >= 0.35) {
    if (sad >= 0.45 && crying < 0.1) cues.push('sighing or speaking softly');
    else cues.push('speaking softly/whispering');
  }

  const topEmotion = topNonNeutralEmotion(profile.emotion);
  const topLabel = topEmotion?.label?.toLowerCase();
  const topConf = topEmotion?.confidence ?? 0;
  const emotionThreshold = crying >= 0.1 || whispering >= 0.35 ? 0.22 : 0.34;
  if (topLabel && topConf >= emotionThreshold) {
    const friendly: Record<string, string> = {
      happy: 'sounding happy/warm',
      sad: 'sounding sad/down',
      angry: 'sounding frustrated/angry',
      fearful: 'sounding anxious/scared',
      surprised: 'sounding surprised',
      tender: 'sounding tender/affectionate',
      disgusted: 'sounding disgusted/annoyed',
    };
    const desc = friendly[topLabel];
    if (desc) cues.push(desc);
  } else if (sad >= 0.45 && !cues.some((c) => c.includes('sad') || c.includes('crying'))) {
    cues.push('sounding sad/down');
  } else if (fearful >= 0.45 && !cues.some((c) => c.includes('anxious'))) {
    cues.push('sounding anxious');
  }

  return cues;
}

/**
 * When a caller laughs, cries, or sighs with no spoken words (empty transcript), synthesizes a
 * short non-verbal marker so the voice session still hears them and lets Friday respond.
 */
export function synthesizeNonverbalText(profile: VoiceProfile | undefined | null): string | null {
  if (!profile) return null;
  if (scoreOf(profile.vocalStyle, 'crying') >= 0.15) return '(crying)';
  if (scoreOf(profile.vocalStyle, 'laughing') >= 0.28) return '(laughs)';
  if (scoreOf(profile.vocalStyle, 'whispering') >= 0.45 && scoreOf(profile.emotion, 'sad') >= 0.5) {
    return '(sighs)';
  }
  return null;
}

/** Collects vocal/emotional cues across the final STT chunks of one caller turn. */
export class VoiceCueTracker {
  readonly #cues = new Set<string>();

  observe(profile: VoiceProfile | undefined | null): void {
    for (const cue of extractVoiceCues(profile)) this.#cues.add(cue);
  }

  /** Returns the accumulated cues for this turn and clears the buffer for the next turn. */
  take(): string | undefined {
    if (this.#cues.size === 0) return undefined;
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
      if (typeof value !== 'string' && value.type === stt.SpeechEventType.FINAL_TRANSCRIPT) {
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
