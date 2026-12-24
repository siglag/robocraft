import { describe, expect, it } from 'vitest';
import {
  parseToolCalls,
  promptWithSystem,
  streamCliStep,
  systemWithTools,
  ToolCallSplitter,
  toolProtocol,
  toPrompt,
} from './llm-cli.js';
import type { LlmEvent, LlmToolSpec } from './ports/llm.js';

const tools: LlmToolSpec[] = [
  {
    id: 'inventory.check',
    description: 'Check stock',
    inputSchema: { type: 'object', properties: {} },
  },
  { id: 'supplier.placeOrder', description: 'Order', inputSchema: { type: 'object' } },
];

async function collect(stream: AsyncIterable<LlmEvent>): Promise<LlmEvent[]> {
  const out: LlmEvent[] = [];
  for await (const e of stream) out.push(e);
  return out;
}

describe('llm-cli protocol helpers', () => {
  it('omits the tools section when there are no tools', () => {
    expect(toolProtocol([])).toBe('');
    expect(systemWithTools('Be Friday.', [])).toBe('Be Friday.');
  });

  it('places the tool protocol before the system prompt for cache stability', () => {
    const out = systemWithTools('Be Friday.', tools);
    expect(out.indexOf('# Tools')).toBeLessThan(out.indexOf('Be Friday.'));
    expect(out).toContain('inventory.check');
  });

  it('wraps instructions and conversation into one prompt for CLIs without --system-prompt', () => {
    const out = promptWithSystem('Be Friday.', tools, [{ role: 'user', text: 'Stock?' }]);
    expect(out).toContain('<instructions>');
    expect(out).toContain('Do not use any built-in tools');
    expect(out).toContain('inventory.check');
    expect(out).toContain('Be Friday.');
    expect(out).toContain('<user>\nStock?\n</user>');
  });

  it('renders history with tool calls and tool results', () => {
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

  it('splits visible text from tool calls across arbitrary chunk boundaries', () => {
    const s = new ToolCallSplitter();
    const out =
      ['a <', 'b> <tool', '_c', 'all>{}', '</tool_call>'].map((c) => s.push(c)).join('') +
      s.flush();
    expect(out).toBe('a <b> ');
  });

  it('parses known tool calls and drops unknown or malformed ones', () => {
    const calls = parseToolCalls(
      [
        '<tool_call>{"tool":"inventory.check","input":{"sku":"A"}}</tool_call>',
        '<tool_call>{"tool":"rm.rf","input":{}}</tool_call>',
        '<tool_call>{bad json</tool_call>',
      ].join('\n'),
      tools,
      'ag',
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ toolId: 'inventory.check', input: { sku: 'A' } });
    expect(calls[0]?.callId.startsWith('ag_')).toBe(true);
  });
});

describe('streamCliStep', () => {
  it('falls back to finalText when no incremental text streamed', async () => {
    const events = await collect(
      streamCliStep({
        request: {
          profile: 'chat',
          system: 'Be Friday.',
          messages: [{ role: 'user', text: 'Hi' }],
          tools: [],
        },
        name: 'Test CLI',
        timeoutMs: 5000,
        start: async function* () {
          yield JSON.stringify({ final: 'Hello from result', in: 10, out: 4 });
        },
        parse: (raw) => {
          const r = raw as { final?: string; in?: number; out?: number };
          return r.final
            ? { finalText: r.final, usage: { inputTokens: r.in ?? 0, outputTokens: r.out ?? 0 } }
            : null;
        },
      }),
    );
    expect(events).toEqual([
      { type: 'text-delta', text: 'Hello from result' },
      { type: 'finish', reason: 'stop', usage: { inputTokens: 10, outputTokens: 4 } },
    ]);
  });

  it('throws an AdapterError on CLI timeout', async () => {
    const run = () =>
      collect(
        streamCliStep({
          request: {
            profile: 'chat',
            system: '',
            messages: [],
            tools: [],
          },
          name: 'Slow CLI',
          timeoutMs: 25,
          start: async function* (signal) {
            await new Promise<void>((_, reject) => {
              signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
            });
            yield '';
          },
          parse: () => null,
        }),
      );
    await expect(run()).rejects.toMatchObject({
      name: 'AdapterError',
      retryable: true,
      message: expect.stringContaining('timed out'),
    });
  });
});
