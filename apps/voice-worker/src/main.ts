import { fileURLToPath } from 'node:url';
import { VOICE_SPEED } from '@friday/contracts';
import {
  cli,
  defineAgent,
  inference,
  type JobContext,
  ServerOptions,
  voice,
} from '@livekit/agents';
import { BackgroundVoiceCancellation, NoiseCancellation } from '@livekit/noise-cancellation-node';
import { BrainBridge } from './brain.js';
import { BrainLLM } from './brain-llm.js';
import { smoothSpeechStream } from './speech-format.js';

/**
 * Friday's voice worker (ADR-0003): joins each call's LiveKit room, hears the person through
 * Deepgram (after LiveKit Cloud Background Voice Cancellation strips room noise and background
 * speakers) and speaks with the voice the business chose (via LiveKit Inference), leaving every
 * decision to core over the brain protocol.
 */

const CORE_URL = process.env.FRIDAY_CORE_URL ?? 'http://localhost:3000';
const AGENT_NAME = process.env.FRIDAY_AGENT_NAME ?? 'friday';
const STT_MODEL = process.env.FRIDAY_STT_MODEL ?? 'deepgram/nova-3';
const TTS_MODEL = process.env.FRIDAY_TTS_MODEL ?? 'cartesia/sonic-3.5';
/** Cartesia "Jacqueline": a calm, clear voice that also speaks Arabic. */
const TTS_VOICE = process.env.FRIDAY_TTS_VOICE ?? '9626c31c-bec5-4cca-baa8-f8ba9e84c8bc';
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

/** Provider-specific TTS options so both Cartesia and Inworld honor pace, speed, and energy. */
export function ttsModelOptions(model: string, speed: number): Record<string, unknown> {
  if (model.startsWith('inworld/')) {
    return { speaking_rate: speed, delivery_mode: 'CREATIVE' };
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

interface CallMetadata {
  callSessionId?: string;
  lang?: string;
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
    const leave = () => {
      if (left) return;
      left = true;
      ctx.shutdown('friday hung up');
    };
    // Core sends the business's voice and pace on open and whenever they change (brain.voice).
    const tts = new inference.TTS({
      model: TTS_MODEL,
      voice: TTS_VOICE,
      language: lang,
      modelOptions: ttsModelOptions(TTS_MODEL, VOICE_SPEED.default),
    });
    let currentVoice = TTS_VOICE;
    const brain = new BrainBridge(CORE_URL, token, meta.callSessionId, lang, {
      onVoice: ({ speed, model, voice }) => {
        const nextModel = model ?? tts.model;
        if (model && voice && (model !== tts.model || voice !== currentVoice)) {
          tts.updateOptions({ model: model as typeof TTS_MODEL, voice });
          currentVoice = voice;
        }
        tts.updateOptions({ modelOptions: ttsModelOptions(nextModel, speed) });
        // Tell core how this voice can be shaped (pauses, pace, laughs), or that it can't.
        brain.markup(tts.markup.llmInstructions() ?? '');
        console.log(
          `[call ${meta.callSessionId?.slice(0, 8)}] ${tts.model} ${currentVoice} at ${speed}x`,
        );
      },
      // Friday ended the call: leave once the goodbye has been spoken (or after 15s at most).
      onHangup: () => {
        hangingUp = true;
        if (agentState !== 'speaking' && agentState !== 'thinking') leave();
        else setTimeout(leave, 15_000);
      },
      onError: (message) => console.warn(`[brain] ${message}`),
    });
    ctx.addShutdownCallback(async () => brain.close());

    const session = new voice.AgentSession({
      stt: new inference.STT({
        model: STT_MODEL,
        language: lang,
        modelOptions: { smart_format: true, punctuate: true, endpointing: 250 },
      }),
      // Higher activation threshold rejects quiet room noise and distant voices; 320 ms trailing
      // silence closes turns snappily once the caller stops talking.
      vad: new inference.VAD({
        activationThreshold: 0.65,
        minSpeechDuration: 100,
        minSilenceDuration: 320,
      }),
      tts,
      llm: new BrainLLM(brain),
      // Friday's voice markers become the TTS's own markup and never reach captions.
      expressive: true,
      turnHandling: {
        // Dynamic endpointing keeps turn handoff brisk (0.3s–1.6s) once BVC + VAD hear silence.
        endpointing: { mode: 'dynamic', minDelay: 300, maxDelay: 1600 },
        // Wait for the finished utterance instead of firing speculative mid-sentence LLM turns,
        // which would abort and reset the warm CLI session and its prompt cache.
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
      if (hangingUp && e.newState === 'listening') leave();
    });
    session.on(voice.AgentSessionEventTypes.Error, (e) => log(`error: ${String(e.error)}`));
    session.on(voice.AgentSessionEventTypes.Close, (e) => log(`closed: ${e.reason}`));
    const noiseCancellation = noiseCancellationOption();
    await session.start({
      agent: new voice.Agent({ instructions: 'Replies come from Friday core.' }),
      room: ctx.room,
      ...(noiseCancellation ? { inputOptions: { noiseCancellation } } : {}),
    });
    if (THINKING_SOUND === 'keyboard') {
      const background = new voice.BackgroundAudioPlayer({
        thinkingSound: { source: voice.BuiltinAudioClip.KEYBOARD_TYPING, volume: 0.25 },
      });
      await background.start({ room: ctx.room, agentSession: session });
      ctx.addShutdownCallback(async () => background.close());
    }
    await brain.ready;
    log(`brain ready (nc=${NOISE_CANCELLATION}, thinking=${THINKING_SOUND}), greeting`);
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
