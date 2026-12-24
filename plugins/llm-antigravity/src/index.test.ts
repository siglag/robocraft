import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describeLlmContract } from '@friday/test-kit';
import { describe, expect, it } from 'vitest';
import {
  AntigravityLlm,
  configSchema,
  LOCKED_SETTINGS,
  type Runner,
  resolveCwd,
  toStreamInput,
  withMediaNotes,
} from './index.js';
import type { ProcessSpawner, SpawnedProcess } from './pool.js';

const cfg = configSchema.parse({});
const line = (o: unknown) => JSON.stringify(o);
const delta = (text: string, state = 'ACTIVE') =>
  line({
    event: 'step_update',
    step_update: { step_index: 2, state, step_type: 'agent_response', text_delta: text },
  });
const result = (extra: object = {}) =>
  line({
    event: 'result',
    result: {
      conversation_id: 'conv-1',
      status: 'SUCCESS',
      response: 'Hello there.',
      num_turns: 1,
      usage: { input_tokens: 100, output_tokens: 12, cache_read_tokens: 40 },
      ...extra,
    },
  });

function fakeCli(lines: string[]) {
  const seen: { args: readonly string[]; stdin: string }[] = [];
  const run: Runner = async function* (args, stdin, signal) {
    seen.push({ args, stdin });
    yield line({ event: 'init', conversation_id: 'conv-1', init: { cwd: '/tmp' } });
    for (const l of lines) {
      if (signal.aborted) throw new Error('killed');
      await new Promise((r) => setTimeout(r, 1));
      yield l;
    }
  };
  return { run, seen };
}

const tools = [
  {
    id: 'inventory.check',
    description: 'Check stock',
    inputSchema: { type: 'object', properties: {} },
  },
  { id: 'supplier.placeOrder', description: 'Order', inputSchema: { type: 'object' } },
];

describeLlmContract('antigravity (fake CLI)', () => ({
  port: new AntigravityLlm(cfg, fakeCli([delta('Hello'), delta(' there.', 'DONE'), result()]).run),
}));

describe('AntigravityLlm', () => {
  it('runs agy in stream-json mode with built-in tools denied and prompt on stdin', async () => {
    const cli = fakeCli([delta('Hi', 'DONE'), result({ response: 'Hi' })]);
    const llm = new AntigravityLlm(
      configSchema.parse({ voiceModel: 'gemini-helium-low', noServer: true }),
      cli.run,
    );
    const events = [];
    for await (const e of llm.stream({
      profile: 'voice',
      system: 'Be Friday.',
      messages: [{ role: 'user', text: 'Hello' }],
      tools,
    }))
      events.push(e);

    const { args, stdin } = cli.seen[0] ?? { args: [], stdin: '' };
    expect(args).toEqual(
      expect.arrayContaining([
        '--input-format',
        'stream-json',
        '--output-format',
        'stream-json',
        '--disable-slash-commands',
        '--settings',
        LOCKED_SETTINGS,
        '--no-server',
        '--model',
        'gemini-helium-low',
        '--effort',
        'low',
      ]),
    );
    expect(args).not.toContain('-p');
    const payload = JSON.parse(stdin) as { event: string; message: { content: string } };
    expect(payload.event).toBe('user');
    expect(payload.message.content).toContain('inventory.check');
    expect(payload.message.content).toContain('Be Friday.');
    expect(payload.message.content).toContain('<user>\nHello\n</user>');
    expect(events.at(-1)).toEqual({
      type: 'finish',
      reason: 'stop',
      usage: { inputTokens: 140, outputTokens: 12 },
    });
  });

  it('omits --model when none is configured so agy uses its account default', () => {
    const llm = new AntigravityLlm(cfg);
    const args = llm.args('chat');
    expect(args).not.toContain('--model');
    expect(args).toEqual(expect.arrayContaining(['--effort', 'medium']));
  });

  it('supports flat model and effort overrides from environment config', () => {
    const llm = new AntigravityLlm(
      configSchema.parse({
        model: 'gemini-4-neon-high',
        chatModel: 'gemini-4-neon-medium',
        effort: 'high',
      }),
    );
    expect(llm.profileFor('chat')).toEqual({ model: 'gemini-4-neon-medium', effort: 'high' });
    expect(llm.profileFor('background')).toEqual({ model: 'gemini-4-neon-high', effort: 'high' });
  });

  it('parses tool calls from streamed text and hides them from visible deltas', async () => {
    const llm = new AntigravityLlm(
      cfg,
      fakeCli([
        delta('Checking. <tool_'),
        delta('call>{"tool":"inventory.check","input":{}}</tool_call>', 'DONE'),
        result(),
      ]).run,
    );
    const events = [];
    for await (const e of llm.stream({
      profile: 'chat',
      system: '',
      messages: [{ role: 'user', text: 'stock?' }],
      tools,
    }))
      events.push(e);

    const text = events.flatMap((e) => (e.type === 'text-delta' ? [e.text] : [])).join('');
    expect(text).toBe('Checking. ');
    const calls = events.filter((e) => e.type === 'tool-call');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ toolId: 'inventory.check', input: {} });
    expect(events.at(-1)).toMatchObject({ type: 'finish', reason: 'tool-calls' });
  });

  it('falls back to result.response when no step_update deltas arrive', async () => {
    const llm = new AntigravityLlm(cfg, fakeCli([result({ response: 'All good.' })]).run);
    const events = [];
    for await (const e of llm.stream({
      profile: 'chat',
      system: '',
      messages: [{ role: 'user', text: 'status?' }],
      tools: [],
    }))
      events.push(e);
    expect(events.filter((e) => e.type === 'text-delta')).toEqual([
      { type: 'text-delta', text: 'All good.' },
    ]);
  });

  it('reports non-SUCCESS result envelopes as AdapterError', async () => {
    const llm = new AntigravityLlm(
      cfg,
      fakeCli([
        result({ status: 'ERROR', response: '', error: 'authentication failed or timed out' }),
      ]).run,
    );
    const run = async () => {
      for await (const _ of llm.stream({ profile: 'chat', system: '', messages: [], tools: [] }))
        void _;
    };
    await expect(run()).rejects.toMatchObject({
      name: 'AdapterError',
      retryable: true,
      message: expect.stringContaining('authentication failed'),
    });
  });

  it('encodes stream input and attachment notes as plain text', () => {
    const prompt = withMediaNotes('Look at this', [
      { name: 'invoice.pdf', mime: 'application/pdf', path: '/tmp/invoice.pdf' },
    ]);
    expect(prompt).toContain('invoice.pdf (application/pdf) at /tmp/invoice.pdf');
    const line = toStreamInput(prompt);
    expect(line.endsWith('\n')).toBe(true);
    expect(JSON.parse(line)).toEqual({ event: 'user', message: { content: prompt } });
  });

  it('uses a Windows-mounted cwd when WSL launches Windows agy.exe', () => {
    expect(
      resolveCwd(
        '/mnt/c/Users/me/AppData/Local/agy/bin/agy.exe',
        '/tmp/friday-antigravity',
        'linux',
      ),
    ).toBe('/mnt/c/Windows/Temp/friday-antigravity');
    expect(
      resolveCwd('/mnt/c/Users/me/AppData/Local/agy/bin/agy.exe', '/mnt/d/work', 'linux'),
    ).toBe('/mnt/d/work');
    expect(resolveCwd('agy', '/tmp/friday-antigravity', 'linux')).toBe('/tmp/friday-antigravity');
  });

  it('omits --effort when the configured model already encodes a different effort suffix', () => {
    const llm = new AntigravityLlm(configSchema.parse({ voiceModel: 'gemini-helium-medium' }));
    const args = llm.args('voice');
    expect(args).toEqual(expect.arrayContaining(['--model', 'gemini-helium-medium']));
    expect(args).not.toContain('--effort');
    llm.dispose();
  });

  it('reuses a warm persistent process across consecutive turns even when the minute clock ticks', async () => {
    let spawns = 0;
    const inputs: string[][] = [];

    const spawner: ProcessSpawner = () => {
      const idx = spawns++;
      const procInputs: string[] = [];
      inputs.push(procInputs);
      const stdout = new PassThrough();
      const stderr = new PassThrough();
      const emitter = new EventEmitter();
      let exitCode: number | null = null;
      let killed = false;

      // Emit init eagerly like real agy.exe does on startup.
      stdout.write(`${line({ event: 'init', conversation_id: `conv-${idx}` })}\n`);

      const proc: SpawnedProcess = {
        stdin: {
          write: (chunk: string) => {
            procInputs.push(chunk);
            const turnNum = procInputs.length;
            queueMicrotask(() => {
              if (killed) return;
              stdout.write(`${delta(`Reply ${turnNum}`, 'DONE')}\n`);
              stdout.write(`${result({ response: `Reply ${turnNum}` })}\n`);
            });
            return true;
          },
          end: () => {},
          on: () => proc.stdin,
        },
        stdout,
        stderr,
        get exitCode() {
          return exitCode;
        },
        get killed() {
          return killed;
        },
        kill: () => {
          killed = true;
          exitCode = 0;
          stdout.end();
          emitter.emit('close', 0);
          return true;
        },
        on: (ev, cb) => {
          emitter.on(ev, cb);
          return proc;
        },
      };
      return proc;
    };

    const llm = new AntigravityLlm(
      configSchema.parse({ voiceModel: 'gemini-helium-low', prewarmVoice: false }),
      undefined,
      spawner,
    );
    try {
      const collect = async (
        system: string,
        messages: { role: 'user' | 'assistant'; text: string }[],
      ) => {
        let out = '';
        for await (const e of llm.stream({ profile: 'voice', system, messages, tools })) {
          if (e.type === 'text-delta') out += e.text;
        }
        return out;
      };

      const r1 = await collect('Be Friday.\n- Current time: 12:00', [
        { role: 'user', text: 'Hey Friday' },
      ]);
      expect(r1).toBe('Reply 1');
      expect(spawns).toBe(1);

      // Turn 2 with a ticked clock should reuse process #0 and send only the delta message!
      const r2 = await collect('Be Friday.\n- Current time: 12:01', [
        { role: 'user', text: 'Hey Friday' },
        { role: 'assistant', text: 'Reply 1' },
        { role: 'user', text: 'How are you?' },
      ]);
      expect(r2).toBe('Reply 2');
      expect(spawns).toBe(1);
      expect(inputs[0]).toHaveLength(2);
      const turn2Payload = JSON.parse(inputs[0]?.[1] ?? '{}') as { message: { content: string } };
      expect(turn2Payload.message.content).toContain('How are you?');
      expect(turn2Payload.message.content).toContain('[Current time: 12:01]');
      expect(turn2Payload.message.content).not.toContain('inventory.check');
    } finally {
      llm.dispose();
    }
  });
});
