import { describeLlmContract } from '@friday/test-kit';
import { describe, expect, it } from 'vitest';
import { configSchema, type FetchLike, LiveKitInferenceLlm } from './index.js';

const cfg = configSchema.parse({ apiKey: 'devkey', apiSecret: 'devsecret' });

function sseResponse(events: unknown[], delayMs = 1): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      for (const ev of events) {
        await new Promise((r) => setTimeout(r, delayMs));
        const payload = ev === '[DONE]' ? '[DONE]' : JSON.stringify(ev);
        controller.enqueue(encoder.encode(`data: ${payload}\n\n`));
      }
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function fakeFetch(events: unknown[]): {
  fetch: FetchLike;
  requests: { url: string; body: Record<string, unknown> }[];
} {
  const requests: { url: string; body: Record<string, unknown> }[] = [];
  const fn: FetchLike = async (input, init) => {
    requests.push({
      url: String(input),
      body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
    });
    return sseResponse(events);
  };
  return { fetch: fn, requests };
}

describeLlmContract('livekit-inference (fake SSE)', () => ({
  port: new LiveKitInferenceLlm(cfg, {
    fetch: fakeFetch([
      { choices: [{ delta: { content: 'Hey ' } }] },
      { choices: [{ delta: { content: 'there!' }, finish_reason: 'stop' }] },
      { choices: [], usage: { prompt_tokens: 42, completion_tokens: 5 } },
      '[DONE]',
    ]).fetch,
    getToken: async () => 'fake-jwt',
  }),
}));

describe('LiveKitInferenceLlm', () => {
  it('streams text deltas and native OpenAI tool calls with usage', async () => {
    const mock = fakeFetch([
      { choices: [{ delta: { content: 'On it! ' } }] },
      {
        choices: [
          {
            delta: {
              tool_calls: [
                { index: 0, id: 'call_1', function: { name: 'call.end', arguments: '{' } },
              ],
            },
          },
        ],
      },
      {
        choices: [
          {
            delta: {
              tool_calls: [{ index: 0, function: { arguments: '}' } }],
            },
            finish_reason: 'tool_calls',
          },
        ],
      },
      { choices: [], usage: { prompt_tokens: 120, completion_tokens: 14 } },
      '[DONE]',
    ]);

    const llm = new LiveKitInferenceLlm(cfg, {
      fetch: mock.fetch,
      getToken: async () => 'fake-jwt',
    });

    const events = [];
    for await (const ev of llm.stream({
      profile: 'voice',
      system: 'Be Friday.',
      messages: [{ role: 'user', text: 'Bye!' }],
      tools: [
        {
          id: 'call.end',
          description: 'End call',
          inputSchema: { type: 'object', properties: {} },
        },
      ],
    })) {
      events.push(ev);
    }

    expect(mock.requests[0]?.url).toBe('https://agent-gateway.livekit.cloud/v1/chat/completions');
    expect(mock.requests[0]?.body.model).toBe('google/gemini-2.5-flash');
    expect(events).toEqual([
      { type: 'text-delta', text: 'On it! ' },
      { type: 'tool-call', callId: 'call_1', toolId: 'call.end', input: {} },
      { type: 'finish', reason: 'tool-calls', usage: { inputTokens: 120, outputTokens: 14 } },
    ]);
  });

  it('surfaces HTTP errors as AdapterError with retryable status', async () => {
    const llm = new LiveKitInferenceLlm(cfg, {
      fetch: async () => new Response('rate limited', { status: 429 }),
      getToken: async () => 'fake-jwt',
    });
    const run = async () => {
      for await (const _ of llm.stream({ profile: 'voice', system: '', messages: [], tools: [] }))
        void _;
    };
    await expect(run()).rejects.toMatchObject({ name: 'AdapterError', retryable: true });
  });
});
