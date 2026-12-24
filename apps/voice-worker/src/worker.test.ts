import { llm } from '@livekit/agents';
import { describe, expect, it } from 'vitest';
import { lastUserText } from './brain-llm.js';
import { extractVoiceCues, synthesizeNonverbalText, VoiceCueTracker } from './emotion.js';
import { sttModelOptions, ttsModelOptions } from './main.js';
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
  it('maps Cartesia and Inworld speed/energy options to each provider schema', () => {
    expect(ttsModelOptions('cartesia/sonic-3.5', 1.1)).toMatchObject({
      speed: 1.1,
      emotion: 'enthusiastic',
      max_buffer_delay_ms: 150,
    });
    expect(ttsModelOptions('inworld/inworld-tts-2', 1.1)).toEqual({
      speaking_rate: 1.1,
      delivery_mode: 'CREATIVE',
    });
    expect(sttModelOptions('inworld/inworld-stt-1')).toMatchObject({
      enable_voice_profile: true,
    });
    expect(sttModelOptions('deepgram/nova-3')).toMatchObject({
      smart_format: true,
      punctuate: true,
    });
  });
});

describe('emotion detection', () => {
  it('extracts laughing, crying, sighing, and emotional cues from voice_profile', () => {
    expect(
      extractVoiceCues({
        vocalStyle: [{ label: 'laughing', confidence: 0.92 }],
        emotion: [{ label: 'happy', confidence: 0.6 }],
      }),
    ).toEqual(['laughing/giggling', 'sounding happy/warm']);

    expect(
      extractVoiceCues({
        vocalStyle: [{ label: 'crying', confidence: 0.25 }],
        emotion: [{ label: 'sad', confidence: 0.88 }],
      }),
    ).toEqual(['crying/sobbing', 'sounding sad/down']);

    expect(
      extractVoiceCues({
        vocalStyle: [{ label: 'whispering', confidence: 0.58 }],
        emotion: [{ label: 'sad', confidence: 0.9 }],
      }),
    ).toEqual(['sighing or speaking softly', 'sounding sad/down']);

    expect(
      extractVoiceCues({
        vocalStyle: [{ label: 'normal', confidence: 0.95 }],
        emotion: [{ label: 'neutral', confidence: 0.9 }],
      }),
    ).toEqual([]);
  });

  it('synthesizes non-verbal text for wordless laughs, cries, and sighs', () => {
    expect(synthesizeNonverbalText({ vocalStyle: [{ label: 'laughing', confidence: 0.7 }] })).toBe(
      '(laughs)',
    );
    expect(synthesizeNonverbalText({ vocalStyle: [{ label: 'crying', confidence: 0.2 }] })).toBe(
      '(crying)',
    );
    expect(
      synthesizeNonverbalText({
        vocalStyle: [{ label: 'whispering', confidence: 0.5 }],
        emotion: [{ label: 'sad', confidence: 0.7 }],
      }),
    ).toBe('(sighs)');
  });

  it('accumulates and clears turn cues cleanly', () => {
    const tracker = new VoiceCueTracker();
    tracker.observe({ vocalStyle: [{ label: 'laughing', confidence: 0.8 }] });
    tracker.observe({ emotion: [{ label: 'happy', confidence: 0.7 }] });
    expect(tracker.take()).toBe('laughing/giggling, sounding happy/warm');
    expect(tracker.take()).toBeUndefined();
  });
});
