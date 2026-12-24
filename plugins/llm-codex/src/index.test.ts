import { describeLlmContract } from '@friday/test-kit';
import { describe, expect, it } from 'vitest';
import { CodexLlm, configSchema, type Runner } from './index.js';

const cfg = configSchema.parse({});
const line = (o: unknown) => JSON.stringify(o);
const msg = (text: string) =>
  line({
    type: 'item.completed',
    item: { id: 'item_1', type: 'agent_message', text },
  });
const done = (usage = { input_tokens: 120, cached_input_tokens: 80, output_tokens: 14 }) =>
  line({ type: 'turn.completed', usage });

function fakeCli(lines: string[]) {
  const seen: { args: readonly string[]; stdin: string }[] = [];
  const run: Runner = async function* (args, stdin, signal) {
    seen.push({ args, stdin });
    yield line({ type: 'thread.started', thread_id: 'th-1' });
    yield line({ type: 'turn.started' });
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
];

describeLlmContract('codex (fake CLI)', () => ({
  port: new CodexLlm(cfg, fakeCli([msg('Hello there.'), done()]).run),
}));

describe('CodexLlm', () => {
  it('runs codex exec ephemerally in read-only sandbox with prompt on stdin and images via --image', async () => {
    const cli = fakeCli([msg('Looks good.'), done()]);
    const llm = new CodexLlm(configSchema.parse({ chatModel: 'gpt-5.4' }), cli.run);
    const events = [];
    for await (const e of llm.stream({
      profile: 'chat',
      system: 'Be Friday.',
      messages: [
        {
          role: 'user',
          text: 'Check this',
          media: [
            { name: 'photo.png', mime: 'image/png', path: '/tmp/photo.png' },
            { name: 'bill.pdf', mime: 'application/pdf', path: '/tmp/bill.pdf' },
          ],
        },
      ],
      tools,
    }))
      events.push(e);

    const { args, stdin } = cli.seen[0] ?? { args: [], stdin: '' };
    expect(args).toEqual([
      'exec',
      '--json',
      '--skip-git-repo-check',
      '--sandbox',
      'read-only',
      '--ephemeral',
      '--model',
      'gpt-5.4',
      '-c',
      'model_reasoning_effort="medium"',
      '--image',
      '/tmp/photo.png',
      '-',
    ]);
    expect(stdin).toContain('inventory.check');
    expect(stdin).toContain('Be Friday.');
    expect(stdin).toContain('bill.pdf (application/pdf) at /tmp/bill.pdf');
    expect(events.at(-1)).toEqual({
      type: 'finish',
      reason: 'stop',
      usage: { inputTokens: 120, outputTokens: 14 },
    });
  });

  it('omits --model when none is configured', () => {
    const llm = new CodexLlm(cfg);
    expect(llm.args('voice')).not.toContain('--model');
    expect(llm.args('voice')).toContain('model_reasoning_effort="low"');
  });

  it('turns tool-call blocks into tool calls', async () => {
    const llm = new CodexLlm(
      cfg,
      fakeCli([
        msg('Checking now. <tool_call>{"tool":"inventory.check","input":{}}</tool_call>'),
        done(),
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
    expect(text).toBe('Checking now. ');
    const calls = events.filter((e) => e.type === 'tool-call');
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ toolId: 'inventory.check', input: {} });
    expect(events.at(-1)).toMatchObject({ type: 'finish', reason: 'tool-calls' });
  });

  it('reports turn.failed and error events as AdapterError', async () => {
    const llm = new CodexLlm(
      cfg,
      fakeCli([line({ type: 'turn.failed', error: { message: 'Not authenticated' } })]).run,
    );
    const run = async () => {
      for await (const _ of llm.stream({ profile: 'chat', system: '', messages: [], tools: [] }))
        void _;
    };
    await expect(run()).rejects.toMatchObject({
      name: 'AdapterError',
      retryable: true,
      message: expect.stringContaining('Not authenticated'),
    });
  });
});
