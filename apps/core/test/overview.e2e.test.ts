import { defineTool, type LlmEvent, type LlmRequest } from '@friday/adapter-kit';
import type { MeDto, OverviewDto, ServerToClient } from '@friday/contracts';
import { callTool, say } from '@friday/test-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ToolCatalog } from '../src/platform/agent-extensions.js';
import { type Harness, startHarness } from './harness.js';

function script(req: LlmRequest): readonly LlmEvent[] {
  const last = req.messages.at(-1);
  if (last?.role === 'tool') return say('done');
  if (last?.role === 'user' && last.text.includes('look')) return callTool('test.look', {});
  return say('ok');
}

describe('overview', () => {
  let h: Harness;
  let token: string;
  let me: MeDto;

  beforeAll(async () => {
    h = await startHarness(script);
    h.app.get(ToolCatalog).register(
      defineTool({
        id: 'test.look',
        description: 'Look something up',
        risk: 'T0_READ',
        latency: 'fast',
        input: z.object({}),
        output: z.object({ ok: z.literal(true) }),
        run: async () => ({ ok: true as const }),
      }),
    );
    token = h.fakes.auth.issue({
      userId: 'u-o',
      orgId: 'org-o',
      orgName: 'Overview Co',
      name: 'Rana',
    });
    me = await h.http<MeDto>(token, 'GET', '/me');
  });
  afterAll(async () => {
    await h?.close();
  });

  it('counts what Friday did today, by hour and by kind, from the account’s own records', async () => {
    const empty = await h.http<OverviewDto>(token, 'GET', '/overview');
    expect(empty.days).toHaveLength(42);
    expect(empty.hours).toHaveLength(24);
    expect(empty.done).toEqual({ today: 0, yesterday: 0, successRate: null });
    expect(empty.clients.contactedRate).toBeNull();

    const ws = await h.connect('/ws', token);
    ws.send({
      type: 'message.send',
      threadId: me.defaultThreadId,
      clientMessageId: 'o1',
      text: 'look it up',
    });
    await ws.next<ServerToClient>((e) => e.type === 'message.done', 10_000);
    ws.close();
    await h.http(token, 'POST', '/market', { kind: 'client', name: 'Sami' });

    const o = await h.http<OverviewDto>(token, 'GET', '/overview');
    expect(o.done.today).toBe(1);
    expect(o.done.successRate).toBe(1);
    expect(o.days.at(-1)).toMatchObject({ date: o.today, done: 1, yours: 1 });
    expect(o.hours.at(-1)).toMatchObject({ done: 1, yours: 1 });
    expect(o.work).toEqual([{ family: 'test', count: 1 }]);
    expect(o.clients).toMatchObject({ today: 1, total: 1, contactedRate: 0 });
  });
});
