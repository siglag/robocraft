import { fileURLToPath } from 'node:url';
import { VOICE_SPEED } from '@friday/contracts';
import {
  cli,
  defineAgent,
  inference,
  type JobContext,
  ServerOptions,
  type stt as sttBase,
  type tts as ttsBase,
  voice,
} from '@livekit/agents';
import * as cartesia from '@livekit/agents-plugin-cartesia';
import * as deepgram from '@livekit/agents-plugin-deepgram';
import { BackgroundVoiceCancellation, NoiseCancellation } from '@livekit/noise-cancellation-node';
import { BrainBridge } from './brain.js';
import { BrainLLM } from './brain-llm.js';
import { ensureConnectChime } from './chime.js';
import { trackVoiceCues, VoiceCueTracker } from './emotion.js';
import { smoothSpeechStream } from './speech-format.js';

/**
 * Friday's voice worker (ADR-0003): joins each call's LiveKit room, hears the person through
 * Deepgram Nova-3 by default (or Inworld STT-1 with Voice Profile when mood sensing is enabled in
 * Settings, after LiveKit Cloud Background Voice Cancellation strips room noise and background
 * speakers), plays a warm connection chime, and speaks with the expressive voice the business
 * chose — leaving every decision to core over the brain protocol.
 */

const CORE_URL = process.env.FRIDAY_CORE_URL ?? 'http://localhost:3000';
const AGENT_NAME = process.env.FRIDAY_AGENT_NAME ?? 'friday';
/** Deepgram Nova-3 is the sharp, low-latency default STT; Inworld STT-1 is used when mood sensing is toggled on. */
const STT_MODEL = process.env.FRIDAY_STT_MODEL ?? 'deepgram/nova-3';
const EMOTION_STT_MODEL = process.env.FRIDAY_EMOTION_STT_MODEL ?? 'inworld/inworld-stt-1';
const TTS_MODEL = process.env.FRIDAY_TTS_MODEL ?? 'xai/tts-1';
/** xAI "Ara": warm, grounded, natural voice with chuckles, giggles, laughs, sighs, and EN + AR. */
const TTS_VOICE = process.env.FRIDAY_TTS_VOICE ?? 'ara';
/**
 * When direct provider API keys (CARTESIA_API_KEY / DEEPGRAM_API_KEY) are set, bypass LiveKit
 * Cloud Inference Gateway by default (lower latency and zero LiveKit Inference gateway credits).
 * Set FRIDAY_VOICE_USE_LIVEKIT_INFERENCE=true to force LiveKit Cloud Inference for xAI/Inworld.
 */
const USE_LIVEKIT_INFERENCE =
  (process.env.FRIDAY_VOICE_USE_LIVEKIT_INFERENCE ?? 'false').toLowerCase() === 'true' ||
  process.env.FRIDAY_VOICE_USE_LIVEKIT_INFERENCE === '1';
/** Direct STT provider when bypassing LiveKit Inference: 'auto' (cartesia -> deepgram), 'cartesia', 'deepgram', or 'livekit'. */
const STT_PROVIDER = (process.env.FRIDAY_STT_PROVIDER ?? 'auto').toLowerCase();
/** Direct Cartesia STT model: 'ink-whisper' handles accented English & Arabic/multilingual cleanly. */
const DIRECT_CARTESIA_STT_MODEL = process.env.FRIDAY_CARTESIA_STT_MODEL ?? 'ink-whisper';
/** Direct Cartesia TTS model when bypassing LiveKit Inference. */
const DIRECT_CARTESIA_TTS_MODEL = process.env.FRIDAY_CARTESIA_TTS_MODEL ?? 'sonic-3.5';
/** Direct Cartesia fallback voice IDs when a LiveKit-Inference-only voice (xAI/Inworld) is selected. */
const CARTESIA_MAYA_VOICE = 'cbaf8084-f009-4838-a096-07ee2e6612b1';
const CARTESIA_TESSA_VOICE = '6ccbfb76-1fc6-48f7-b71d-91ac6298247b';
/** Play a gentle warm chime right when the call connects ("on" by default; set "off" to disable). */
const CONNECT_CHIME = (process.env.FRIDAY_CONNECT_CHIME ?? 'on').toLowerCase() !== 'off';
/** Keep non-verbals focused on genuine laughs, sighs, and breaths — skip humming, mouth clicks, and coughs. */
const MARKUP_STEERING = {
  nonverbalSounds: {
    laughing: true,
    sighing: true,
    breathing: true,
    crying: true,
    vocalizing: false,
    mouthSounds: false,
    reflexSounds: false,
  },
} as const;
/**
 * Server-side audio filtering on LiveKit Cloud:
 * - "bvc" (default): Background Voice Cancellation — isolates the primary caller from both room
 *   noise and other people talking in the background.
 * - "nc": standard noise cancellation (non-speech noise only).
 * - "off": disable server-side noise cancellation.
 */
const NOISE_CANCELLATION = (process.env.FRIDAY_NOISE_CANCELLATION ?? 'bvc').toLowerCase();
/** Baseline emotion for Cartesia voices (inline `<expr>` tags still override per sentence). */
const DEFAULT_CARTESIA_EMOTION = process.env.FRIDAY_TTS_EMOTION ?? 'enthusiastic';
/** Max ms Cartesia buffers text before synthesizing; lower starts audio noticeably faster. */
const CARTESIA_BUFFER_DELAY_MS = 150;
/** Optional thinking sound while Friday works ("off" by default; set "keyboard" to re-enable). */
const THINKING_SOUND = (process.env.FRIDAY_THINKING_SOUND ?? 'off').toLowerCase();

/** Provider-specific TTS options so xAI, Inworld, and Cartesia each sound natural and responsive. */
export function ttsModelOptions(model: string, speed: number): Record<string, unknown> {
  if (model.startsWith('xai/')) {
    return { speed };
  }
  if (model.startsWith('inworld/')) {
    return { speaking_rate: speed, delivery_mode: 'BALANCED' };
  }
  if (model.startsWith('cartesia/')) {
    return {
      speed,
      ...(DEFAULT_CARTESIA_EMOTION ? { emotion: DEFAULT_CARTESIA_EMOTION } : {}),
      max_buffer_delay_ms: CARTESIA_BUFFER_DELAY_MS,
    };
  }
  return { speed };
}

/**
 * Subclass of Cartesia's direct LiveKit TTS plugin that opts into LiveKit's expressive markup
 * table (`cartesia`) so `<expr>` laughter/pauses/emotion tags work identically to LiveKit Inference.
 */
class ExpressiveCartesiaTTS extends cartesia.TTS {
  protected override markupProviderKey(): string {
    return 'cartesia';
  }
}

/**
 * Resolves a model/voice pair from core settings into a direct Cartesia `{ model, voice }` tuple.
 * Cartesia voices pass through directly; LiveKit-Inference-only voices (xAI/Inworld) map cleanly
 * to a matching warm Cartesia Sonic voice so calls never fail when LiveKit gateway credits are 0.
 */
export function resolveDirectCartesiaVoice(
  model?: string,
  voiceId?: string,
): { model: string; voice: string } {
  if (model?.startsWith('cartesia/') && voiceId) {
    return { model: model.slice('cartesia/'.length) || DIRECT_CARTESIA_TTS_MODEL, voice: voiceId };
  }
  const lively = voiceId === 'eve' || voiceId === 'Olivia' || voiceId === 'Luna';
  return {
    model: DIRECT_CARTESIA_TTS_MODEL,
    voice: lively ? CARTESIA_TESSA_VOICE : CARTESIA_MAYA_VOICE,
  };
}

/** Chooses which STT transport to use given env flags and available direct provider keys. */
export function selectSttMode(env: {
  useLivekitInference: boolean;
  sttProvider: string;
  hasCartesiaKey: boolean;
  hasDeepgramKey: boolean;
}): 'cartesia' | 'deepgram' | 'livekit' {
  if (env.sttProvider === 'livekit' || (env.useLivekitInference && env.sttProvider === 'auto')) {
    return 'livekit';
  }
  if (env.sttProvider === 'cartesia' && env.hasCartesiaKey) return 'cartesia';
  if (env.sttProvider === 'deepgram' && env.hasDeepgramKey) return 'deepgram';
  if (env.hasCartesiaKey) return 'cartesia';
  if (env.hasDeepgramKey) return 'deepgram';
  return 'livekit';
}

interface CallMetadata {
  callSessionId?: string;
  lang?: string;
}

/** Provider-specific STT options so Inworld emits real-time voice_profile cues and Deepgram stays fast. */
export function sttModelOptions(model: string): Record<string, unknown> {
  if (model.startsWith('inworld/')) {
    return {
      enable_voice_profile: true,
      voice_profile_top_n: 6,
      include_word_timestamps: true,
      end_of_turn_confidence_threshold: 0.45,
      min_end_of_turn_silence_when_confident: 220,
    };
  }
  if (model.startsWith('deepgram/')) {
    return { smart_format: true, punctuate: true, endpointing: 250 };
  }
  return {};
}

class EmotionAwareAgent extends voice.Agent {
  constructor(private readonly cues: VoiceCueTracker) {
    super({ instructions: 'Replies come from Friday core.' });
  }

  override async sttNode(
    audio: Parameters<voice.Agent['sttNode']>[0],
    modelSettings: Parameters<voice.Agent['sttNode']>[1],
  ) {
    const upstream = await voice.Agent.default.sttNode(this, audio, modelSettings);
    if (!upstream) return null;
    return trackVoiceCues(upstream, this.cues);
  }
}

function noiseCancellationOption() {
  if (NOISE_CANCELLATION === 'off') return undefined;
  if (NOISE_CANCELLATION === 'nc') return NoiseCancellation();
  return BackgroundVoiceCancellation();
}

export default defineAgent({
  entry: async (ctx: JobContext) => {
    const token = process.env.BRAIN_SERVICE_TOKEN;
    if (!token) throw new Error('Set BRAIN_SERVICE_TOKEN (the same value as in core)');
    const meta = JSON.parse(ctx.job.metadata || '{}') as CallMetadata;
    if (!meta.callSessionId) throw new Error('Dispatched without a callSessionId');
    const lang = meta.lang === 'ar' ? 'ar' : 'en';

    await ctx.connect();
    let hangingUp = false;
    let agentState = 'initializing';
    let left = false;
    let sttModel = STT_MODEL;
    const cues = new VoiceCueTracker(false);

    const sttMode = selectSttMode({
      useLivekitInference: USE_LIVEKIT_INFERENCE,
      sttProvider: STT_PROVIDER,
      hasCartesiaKey: Boolean(process.env.CARTESIA_API_KEY),
      hasDeepgramKey: Boolean(process.env.DEEPGRAM_API_KEY),
    });
    let stt: sttBase.STT;
    let inferenceStt: inference.STT<inference.STTModels> | null = null;
    if (sttMode === 'cartesia') {
      sttModel = `cartesia/${DIRECT_CARTESIA_STT_MODEL} (direct)`;
      stt = new cartesia.STT({
        model: DIRECT_CARTESIA_STT_MODEL,
        language: lang,
      });
    } else if (sttMode === 'deepgram') {
      sttModel = 'deepgram/nova-3 (direct)';
      stt = new deepgram.STT({
        model: 'nova-3',
        language: lang,
        smartFormat: true,
        punctuate: true,
        endpointing: 250,
        noDelay: true,
      });
    } else {
      inferenceStt = new inference.STT({
        model: sttModel,
        language: lang,
        modelOptions: sttModelOptions(sttModel),
      });
      stt = inferenceStt;
    }

    // Core sends the business's voice, pace, and mood-sensing toggle on open and whenever they change.
    const useDirectCartesiaTts = !USE_LIVEKIT_INFERENCE && Boolean(process.env.CARTESIA_API_KEY);
    let tts: ttsBase.TTS;
    let directCartesiaTts: ExpressiveCartesiaTTS | null = null;
    let inferenceTts: inference.TTS<inference.TTSModels> | null = null;
    let currentVoice = TTS_VOICE;
    if (useDirectCartesiaTts) {
      const initial = resolveDirectCartesiaVoice(TTS_MODEL, TTS_VOICE);
      directCartesiaTts = new ExpressiveCartesiaTTS({
        model: initial.model,
        voice: initial.voice,
        speed: VOICE_SPEED.default,
        language: lang,
      });
      directCartesiaTts.prewarm();
      tts = directCartesiaTts;
      currentVoice = initial.voice;
    } else {
      inferenceTts = new inference.TTS({
        model: TTS_MODEL,
        voice: TTS_VOICE,
        language: lang,
        modelOptions: ttsModelOptions(TTS_MODEL, VOICE_SPEED.default),
      });
      tts = inferenceTts;
    }

    let brainRef: BrainBridge | null = null;
    const leave = () => {
      if (left) return;
      left = true;
      // Tell core immediately so it marks the call Ended and closes the LiveKit room for all clients.
      brainRef?.close();
      ctx.shutdown('friday hung up');
    };
    const brain = new BrainBridge(CORE_URL, token, meta.callSessionId, lang, {
      onVoice: ({ speed, model, voice, senseEmotion }) => {
        if (directCartesiaTts) {
          const resolved = resolveDirectCartesiaVoice(model, voice);
          directCartesiaTts.updateOptions({
            model: resolved.model,
            voice: resolved.voice,
            speed,
          });
          currentVoice = resolved.voice;
        } else if (inferenceTts) {
          const nextModel = model ?? inferenceTts.model;
          if (model && voice && (model !== inferenceTts.model || voice !== currentVoice)) {
            inferenceTts.updateOptions({ model: model as typeof TTS_MODEL, voice });
            currentVoice = voice;
          }
          inferenceTts.updateOptions({ modelOptions: ttsModelOptions(nextModel, speed) });
        }
        const wantEmotion = senseEmotion === true;
        cues.setEnabled(wantEmotion && inferenceStt !== null);
        if (inferenceStt) {
          const nextStt = wantEmotion ? EMOTION_STT_MODEL : STT_MODEL;
          if (nextStt !== sttModel) {
            sttModel = nextStt;
            inferenceStt.updateOptions({
              model: sttModel as typeof STT_MODEL,
              modelOptions: sttModelOptions(sttModel),
            });
          }
        }
        // Tell core how this voice can be shaped (pauses, pace, laughs), or that it can't.
        brain.markup(tts.markup.llmInstructions({ speechSteering: MARKUP_STEERING }) ?? '');
        const ttsLabel = directCartesiaTts
          ? `cartesia/${directCartesiaTts.model} (direct)`
          : tts.model;
        console.log(
          `[call ${meta.callSessionId?.slice(0, 8)}] ${ttsLabel} ${currentVoice} at ${speed}x (stt=${sttModel}, emotion=${wantEmotion && inferenceStt ? 'on' : 'off'})`,
        );
      },
      // Friday ended the call: leave right after the goodbye finishes playing (or after 12s at most).
      onHangup: () => {
        hangingUp = true;
        if (agentState !== 'speaking' && agentState !== 'thinking') setTimeout(leave, 350);
        else setTimeout(leave, 12_000);
      },
      onError: (message) => console.warn(`[brain] ${message}`),
    });
    brainRef = brain;
    ctx.addShutdownCallback(async () => brain.close());

    const session = new voice.AgentSession({
      stt,
      // 0.60 rejects background noise (after BVC) while still picking up soft giggles, sighs, and
      // whispers; 260 ms trailing silence meets TurnDetector's 250 ms floor while staying snappy.
      vad: new inference.VAD({
        activationThreshold: 0.6,
        minSpeechDuration: 80,
        minSilenceDuration: 260,
      }),
      tts,
      llm: new BrainLLM(brain, cues),
      // Friday's voice markers become the TTS's own markup and never reach captions.
      expressive: { speechSteering: MARKUP_STEERING },
      turnHandling: {
        // Dynamic endpointing keeps turn handoff snappy (0.25s–1.2s) once BVC + VAD hear silence.
        endpointing: { mode: 'dynamic', minDelay: 250, maxDelay: 1200 },
        // Wait for the finished utterance instead of firing speculative mid-sentence LLM turns.
        preemptiveGeneration: { enabled: false },
        // Require two real words to cut in; if stray noise pauses Friday with no speech following,
        // resume automatically after 1.2s instead of dropping the reply.
        interruption: {
          minWords: 2,
          minDuration: 450,
          falseInterruptionTimeout: 1200,
          resumeFalseInterruption: true,
        },
      },
    });
    const started = Date.now();
    const log = (msg: string) =>
      console.log(
        `[call ${meta.callSessionId?.slice(0, 8)} +${((Date.now() - started) / 1000).toFixed(1)}s] ${msg}`,
      );
    session.on(voice.AgentSessionEventTypes.AgentStateChanged, (e) => {
      agentState = e.newState;
      log(`agent ${e.newState}`);
      if (hangingUp && e.newState === 'listening') setTimeout(leave, 350);
    });
    session.on(voice.AgentSessionEventTypes.Error, (e) => {
      const detail =
        e.error instanceof Error
          ? e.error.message
          : typeof e.error === 'object' && e.error !== null
            ? JSON.stringify(e.error)
            : String(e.error);
      log(`error: ${detail}`);
    });
    session.on(voice.AgentSessionEventTypes.Close, (e) => log(`closed: ${e.reason}`));
    const noiseCancellation = noiseCancellationOption();
    await session.start({
      agent: new EmotionAwareAgent(cues),
      room: ctx.room,
      ...(noiseCancellation ? { inputOptions: { noiseCancellation } } : {}),
    });
    if (THINKING_SOUND === 'keyboard' || CONNECT_CHIME) {
      const background = new voice.BackgroundAudioPlayer({
        ...(THINKING_SOUND === 'keyboard'
          ? { thinkingSound: { source: voice.BuiltinAudioClip.KEYBOARD_TYPING, volume: 0.25 } }
          : {}),
      });
      await background.start({ room: ctx.room, agentSession: session });
      ctx.addShutdownCallback(async () => background.close());
      if (CONNECT_CHIME) {
        try {
          const chimePath = await ensureConnectChime();
          const handle = background.play({ source: chimePath, volume: 0.45 }, false);
          await Promise.race([handle.waitForPlayout(), new Promise((r) => setTimeout(r, 900))]);
        } catch (err) {
          log(`connect chime skipped: ${String(err)}`);
        }
      }
    }
    await brain.ready;
    log(
      `brain ready (nc=${NOISE_CANCELLATION}, thinking=${THINKING_SOUND}, chime=${CONNECT_CHIME}), greeting`,
    );
    // The opening line plays whole: a "Hello?" while it starts shouldn't cut it off.
    session.say(ReadableStream.from(smoothSpeechStream(brain.greeting())), {
      allowInterruptions: false,
    });
  },
});

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (!process.env.LIVEKIT_URL || !process.env.BRAIN_SERVICE_TOKEN) {
    // Optional piece: without LiveKit, calls use the browser's own speech.
    console.log('Voice worker off: set LIVEKIT_* and BRAIN_SERVICE_TOKEN to run calls on LiveKit.');
  } else {
    cli.runApp(
      new ServerOptions({
        agent: fileURLToPath(import.meta.url),
        agentName: AGENT_NAME,
        // One warm process is plenty for a business; loading can be slow on network drives.
        numIdleProcesses: 1,
        initializeProcessTimeout: 60_000,
      }),
    );
  }
}
