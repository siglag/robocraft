import { llm } from '@livekit/agents';
import { describe, expect, it } from 'vitest';
import { lastUserText } from './brain-llm.js';
import { buildConnectChimeWav } from './chime.js';
import { extractVoiceCues, synthesizeNonverbalText, VoiceCueTracker } from './emotion.js';
import {
  resolveDirectCartesiaVoice,
  selectSttMode,
  sttModelOptions,
  ttsModelOptions,
} from './main.js';
import { TextQueue, TurnQueues } from './queue.js';
import { smoothForSpeech, smoothSpeechStream } from './speech-format.js';

describe('TextQueue', () => {
  it('delivers pushed text in order, before and after the reader starts, until ended', async () => {
    const q = new TextQueue();
    q.push('Hi ');
    const read = (async () => {
      let all = '';
      for await (const t of q) all += t;
      return all;
    })();
    q.push('there');
    await Promise.resolve();
    q.push('.');
    q.end();
    q.push(' ignored');
    await expect(read).resolves.toBe('Hi there.');
  });
});

describe('lastUserText', () => {
  it('takes the newest thing the person said', () => {
    const ctx = llm.ChatContext.empty();
    ctx.addMessage({ role: 'user', content: 'first' });
    ctx.addMessage({ role: 'assistant', content: 'reply' });
    ctx.addMessage({ role: 'user', content: ' order more boxes ' });
    ctx.addMessage({ role: 'assistant', content: 'on it' });
    expect(lastUserText(ctx)).toBe('order more boxes');
    expect(lastUserText(llm.ChatContext.empty())).toBe('');
  });
});

describe('TurnQueues', () => {
  it('keeps a turn that finished before anyone read it (the greeting race)', async () => {
    const turns = new TurnQueues();
    turns.push('greeting', 'Hi ');
    turns.push('greeting', 'Omar.');
    turns.finish('greeting');
    let all = '';
    for await (const t of turns.take('greeting')) all += t;
    expect(all).toBe('Hi Omar.');
    expect(turns.size).toBe(0);
  });

  it('forgets a turn once it is both taken and finished', () => {
    const turns = new TurnQueues();
    turns.take('t1');
    turns.push('t1', 'x');
    expect(turns.size).toBe(1);
    turns.finish('t1');
    expect(turns.size).toBe(0);
  });
});

describe('speech-format', () => {
  it('removes unnatural commas in greetings and short openers while keeping real clauses', () => {
    expect(smoothForSpeech('Hi, Motch. How you doing?')).toBe('Hi Motch. How you doing?');
    expect(smoothForSpeech('Hey, Motch! Good morning, boss.')).toBe(
      'Hey Motch! Good morning boss.',
    );
    expect(smoothForSpeech('Sure, let me check. Yeah, got it.')).toBe(
      'Sure let me check. Yeah got it.',
    );
    expect(smoothForSpeech('We need cups, lids, and milk.')).toBe('We need cups, lids, and milk.');
    expect(smoothForSpeech('<expr type="expression" label="happy"/> Hi, Motch. How are you?')).toBe(
      '<expr type="expression" label="happy"/> Hi Motch. How are you?',
    );
  });

  it('smooths across arbitrary streaming chunk boundaries', async () => {
    async function* chunks() {
      for (const c of [
        '<expr type="expression" ',
        'label="happy"/> ',
        'Hi',
        ',',
        ' Motch',
        '. Sure',
        ', on it.',
      ])
        yield c;
    }
    let out = '';
    for await (const part of smoothSpeechStream(chunks())) out += part;
    expect(out).toBe('<expr type="expression" label="happy"/> Hi Motch. Sure on it.');
  });
});

describe('ttsModelOptions & sttModelOptions', () => {
  it('maps xAI, Cartesia, and Inworld options to each provider schema', () => {
    expect(ttsModelOptions('xai/tts-1', 1)).toEqual({ speed: 1 });
    expect(ttsModelOptions('cartesia/sonic-3.5', 1.1)).toMatchObject({
      speed: 1.1,
      emotion: 'enthusiastic',
      max_buffer_delay_ms: 150,
    });
    expect(ttsModelOptions('inworld/inworld-tts-2', 1.0)).toEqual({
      speaking_rate: 1.0,
      delivery_mode: 'BALANCED',
    });
    expect(sttModelOptions('inworld/inworld-stt-1')).toMatchObject({
      enable_voice_profile: true,
    });
    expect(sttModelOptions('deepgram/nova-3')).toMatchObject({
      smart_format: true,
      punctuate: true,
    });
  });
  it('selects direct Cartesia/Deepgram transports by default and maps non-Cartesia voices cleanly', () => {
    expect(
      selectSttMode({
        useLivekitInference: false,
        sttProvider: 'auto',
        hasCartesiaKey: true,
        hasDeepgramKey: true,
      }),
    ).toBe('cartesia');
    expect(
      selectSttMode({
        useLivekitInference: false,
        sttProvider: 'deepgram',
        hasCartesiaKey: true,
        hasDeepgramKey: true,
      }),
    ).toBe('deepgram');
    expect(
      selectSttMode({
        useLivekitInference: true,
        sttProvider: 'auto',
        hasCartesiaKey: true,
        hasDeepgramKey: true,
      }),
    ).toBe('livekit');

    expect(
      resolveDirectCartesiaVoice('cartesia/sonic-3.5', 'd79d2b77-9192-4e10-9407-5d43ca034803'),
    ).toEqual({
      model: 'sonic-3.5',
      voice: 'd79d2b77-9192-4e10-9407-5d43ca034803',
    });
    expect(resolveDirectCartesiaVoice('xai/tts-1', 'ara')).toEqual({
      model: 'sonic-3.5',
      voice: 'cbaf8084-f009-4838-a096-07ee2e6612b1',
    });
    expect(resolveDirectCartesiaVoice('xai/tts-1', 'eve')).toEqual({
      model: 'sonic-3.5',
      voice: '6ccbfb76-1fc6-48f7-b71d-91ac6298247b',
    });
  });
});

describe('emotion detection', () => {
  it('extracts clear laughing and crying cues while ignoring low-confidence late-night voice noise', () => {
    expect(
      extractVoiceCues({
        vocalStyle: [{ label: 'laughing', confidence: 0.92 }],
        emotion: [{ label: 'happy', confidence: 0.75 }],
      }),
    ).toEqual(['laughing/giggling', 'sounding happy/amused']);

    expect(
      extractVoiceCues({
        vocalStyle: [{ label: 'crying', confidence: 0.65 }],
        emotion: [{ label: 'sad', confidence: 0.88 }],
      }),
    ).toEqual(['crying/sobbing', 'sounding genuinely sad']);

    // Relaxed/quiet speech that scores mid-confidence sad/whispering must NOT trigger false alarms.
    expect(
      extractVoiceCues({
        vocalStyle: [
          { label: 'whispering', confidence: 0.58 },
          { label: 'crying', confidence: 0.12 },
        ],
        emotion: [{ label: 'sad', confidence: 0.55 }],
      }),
    ).toEqual([]);

    // Laughing never pairs with a contradictory "sad" label.
    expect(
      extractVoiceCues({
        vocalStyle: [{ label: 'laughing', confidence: 0.55 }],
        emotion: [{ label: 'sad', confidence: 0.82 }],
      }),
    ).toEqual(['laughing/giggling']);
  });

  it('synthesizes non-verbal text for clear wordless laughs and cries only', () => {
    expect(synthesizeNonverbalText({ vocalStyle: [{ label: 'laughing', confidence: 0.7 }] })).toBe(
      '(laughs)',
    );
    expect(synthesizeNonverbalText({ vocalStyle: [{ label: 'crying', confidence: 0.6 }] })).toBe(
      '(crying)',
    );
    expect(
      synthesizeNonverbalText({
        vocalStyle: [{ label: 'whispering', confidence: 0.5 }],
        emotion: [{ label: 'sad', confidence: 0.7 }],
      }),
    ).toBeNull();
  });

  it('accumulates and clears turn cues only when enabled', () => {
    const tracker = new VoiceCueTracker(false);
    tracker.observe({ vocalStyle: [{ label: 'laughing', confidence: 0.8 }] });
    expect(tracker.take()).toBeUndefined();

    tracker.setEnabled(true);
    tracker.observe({ vocalStyle: [{ label: 'laughing', confidence: 0.8 }] });
    tracker.observe({ emotion: [{ label: 'happy', confidence: 0.75 }] });
    expect(tracker.take()).toBe('laughing/giggling, sounding happy/amused');
    expect(tracker.take()).toBeUndefined();
  });
});

describe('connect chime', () => {
  it('generates a valid 48kHz 16-bit mono PCM WAV chime', () => {
    const wav = buildConnectChimeWav();
    expect(wav.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(wav.subarray(8, 12).toString('ascii')).toBe('WAVE');
    expect(wav.readUInt32LE(24)).toBe(48_000);
    expect(wav.readUInt16LE(22)).toBe(1);
    expect(wav.length).toBeGreaterThan(40_000);
  });
});
