import { describeLlmContract } from '@friday/test-kit';
import { describe, expect, it } from 'vitest';
import {
  ClaudeCodeLlm,
  configSchema,
  parseToolCalls,
  type Runner,
  ToolCallSplitter,
  toPrompt,
  withMedia,
} from './index.js';

const cfg = configSchema.parse({});
const line = (o: unknown) => JSON.stringify(o);
const delta = (text: string) =>
  line({
    type: 'stream_event',
    event: { type: 'content_block_delta', delta: { type: 'text_delta', text } },
  });
const result = (extra: object = {}) =>
  line({
    type: 'result',
    subtype: 'success',
    is_error: false,
    stop_reason: 'end_turn',
    usage: { input_tokens: 3, cache_read_input_tokens: 10, output_tokens: 5 },
    ...extra,
  });

/** A fake CLI that replays stream-json lines and records what it was given. */
function fakeCli(lines: string[]) {
  const seen: { args: readonly string[]; stdin: string }[] = [];
  const run: Runner = async function* (args, stdin, signal) {
    seen.push({ args, stdin });
    yield line({ type: 'system', subtype: 'init' });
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

describeLlmContract('claude-code (fake CLI)', () => ({
  port: new ClaudeCodeLlm(cfg, fakeCli([delta('Hello'), delta(' there.'), result()]).run),
}));

describe('ClaudeCodeLlm', () => {
  it('runs the CLI with its own tools off, the profile model and the conversation on stdin', async () => {
    const cli = fakeCli([delta('Hi'), result()]);
    const llm = new ClaudeCodeLlm(cfg, cli.run);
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
      expect.arrayContaining(['-p', '--tools', '', '--model', 'claude-haiku-5-5']),
    );
    expect(args[args.indexOf('--system-prompt') + 1]).toContain('inventory.check');
    expect(stdin).toContain('<user>\nHello\n</user>');
    expect(events.at(-1)).toEqual({
      type: 'finish',
      reason: 'stop',
      usage: { inputTokens: 13, outputTokens: 5 },
    });
  });

  it('turns tool-call blocks into tool calls and never shows them as text', async () => {
    const llm = new ClaudeCodeLlm(
      cfg,
      fakeCli([
        delta('Let me check. <to'),
        delta('ol_call>{"tool":"inventory.check","input":{}}</tool_call>\n'),
        delta('<tool_call>{"tool":"rm.rf","input":{}}</tool_call>'),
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
    expect(text).toBe('Let me check. ');
    const calls = events.filter((e) => e.type === 'tool-call');
    expect(calls).toHaveLength(1); // unknown tools are dropped
    expect(calls[0]).toMatchObject({ toolId: 'inventory.check', input: {} });
    expect(events.at(-1)).toMatchObject({ type: 'finish', reason: 'tool-calls' });
  });

  it('reports CLI errors as adapter errors', async () => {
    const llm = new ClaudeCodeLlm(
      cfg,
      fakeCli([result({ is_error: true, result: 'Not logged in' })]).run,
    );
    const run = async () => {
      for await (const _ of llm.stream({ profile: 'chat', system: '', messages: [], tools: [] }))
        void _;
    };
    await expect(run()).rejects.toMatchObject({
      name: 'AdapterError',
      message: expect.stringContaining('Not logged in'),
    });
  });
});

describe('protocol helpers', () => {
  it('renders history with earlier tool calls and results', () => {
    const prompt = toPrompt([
      { role: 'user', text: 'Order boxes' },
      {
        role: 'assistant',
        text: 'On it.',
        toolCalls: [{ callId: 'c1', toolId: 'supplier.placeOrder', input: { qty: 40 } }],
      },
      {
        role: 'tool',
        callId: 'c1',
        toolId: 'supplier.placeOrder',
        output: { status: 'awaiting_approval' },
      },
    ]);
    expect(prompt).toContain(
      '<tool_call>{"id":"c1","tool":"supplier.placeOrder","input":{"qty":40}}</tool_call>',
    );
    expect(prompt).toContain('<tool_result id="c1" tool="supplier.placeOrder">');
  });

  it('splits text from calls across arbitrary chunk boundaries', () => {
    const s = new ToolCallSplitter();
    const out =
      ['a <', 'b> <tool', '_c', 'all>{}', '</tool_call>'].map((c) => s.push(c)).join('') +
      s.flush();
    expect(out).toBe('a <b> ');
  });

  it('ignores malformed calls', () => {
    expect(parseToolCalls('<tool_call>{nope</tool_call>', tools)).toEqual([]);
  });
});

describe('withMedia', () => {
  it('sends attached pictures and PDFs as content blocks in one stream-json message', async () => {
    const { mkdtemp, writeFile } = await import('node:fs/promises');
    const { join } = await import('node:path');
    const { tmpdir } = await import('node:os');
    const dir = await mkdtemp(join(tmpdir(), 'cc-media-'));
    await writeFile(join(dir, 'a.png'), Buffer.from([1, 2, 3]));
    await writeFile(join(dir, 'b.pdf'), Buffer.from('%PDF'));
    const line = await withMedia('<user>\nwhat is this\n</user>', [
      { name: 'a.png', mime: 'image/png', path: join(dir, 'a.png') },
      { name: 'b.pdf', mime: 'application/pdf', path: join(dir, 'b.pdf') },
      { name: 'gone.png', mime: 'image/png', path: join(dir, 'gone.png') },
    ]);
    expect(line.endsWith('\n')).toBe(true);
    const msg = JSON.parse(line) as {
      type: string;
      message: { content: { type: string; source?: { media_type: string; data: string } }[] };
    };
    expect(msg.type).toBe('user');
    const types = msg.message.content.map((c) => c.type);
    expect(types).toEqual(['text', 'text', 'image', 'text', 'document']);
    expect(msg.message.content[2]?.source).toEqual({
      type: 'base64',
      media_type: 'image/png',
      data: Buffer.from([1, 2, 3]).toString('base64'),
    });
  });
});
