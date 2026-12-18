import { defineTool, type LlmEvent, type LlmRequest } from '@friday/adapter-kit';
import type {
  ApprovalDto,
  MarketEntryDto,
  MarketEventDto,
  MeDto,
  ServerToClient,
  TalkStyleDto,
} from '@friday/contracts';
import { callTool, say } from '@friday/test-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ToolCatalog } from '../src/platform/agent-extensions.js';
import { type Harness, startHarness } from './harness.js';

const LONG = `Hi Lina, your order of 40 boxes is ready. ${'More detail. '.repeat(30)}`.trim();

/** Chat: messaging a client, logging and reading history. The style learner gets its own prompt. */
function script(req: LlmRequest, seen: LlmRequest[]): readonly LlmEvent[] {
  seen.push(req);
  if (req.system.startsWith('You study how one person writes'))
    return say('Writes short lowercase messages\nMixes Arabic and English\nNo emojis');
  const last = req.messages.at(-1);
  const asked = [...req.messages].reverse().find((m) => m.role === 'user');
  const text = asked?.role === 'user' ? asked.text : '';
  if (last?.role === 'tool') return say('done');
  if (text.includes('tell lina'))
    return callTool('test.message', { to: '+962 79 111 2222', text: LONG });
  if (text.includes('log lina'))
    return callTool('market.log', {
      name: 'lina',
      event: 'payment',
      text: 'Paid 120 JOD for the March order',
    });
  if (text.includes('history lina')) return callTool('market.history', { name: 'Lina Foods' });
  return say('ok');
}

describe('client history and how the owner talks', () => {
  let h: Harness;
  let token: string;
  let me: MeDto;
  const seen: LlmRequest[] = [];

  beforeAll(async () => {
    h = await startHarness((req) => script(req, seen));
    h.app.get(ToolCatalog).register(
      defineTool({
        id: 'test.message',
        description: 'Send a message',
        risk: 'T1_MESSAGE',
        latency: 'fast',
        input: z.object({ to: z.string(), text: z.string() }),
        output: z.object({ sent: z.literal(true) }),
        run: async () => ({ sent: true as const }),
        describe: async ({ to, text }) => `Message to ${to}: "${text.slice(0, 40)}"`,
      }),
    );
    token = h.fakes.auth.issue({ userId: 'u-l', orgId: 'org-l', orgName: 'Lina Co', name: 'Omar' });
    me = await h.http<MeDto>(token, 'GET', '/me');
  });
  afterAll(async () => {
    await h?.close();
  });

  async function chat(text: string, id: string) {
    const ws = await h.connect('/ws', token);
    ws.send({ type: 'message.send', threadId: me.defaultThreadId, clientMessageId: id, text });
    await ws.next<ServerToClient>((e) => e.type === 'message.done', 10_000);
    ws.close();
  }

  it('shows the full action on an approval, and logs a message to a saved client', async () => {
    const lina = await h.http<MarketEntryDto>(token, 'POST', '/market', {
      kind: 'client',
      name: 'Lina Foods',
      phone: '+962791112222',
    });
    await chat('tell lina her order is ready', 'c1');
    const [approval] = await h.http<ApprovalDto[]>(token, 'GET', '/approvals?state=open');
    expect(approval?.details).toEqual([
      { label: 'To', value: '+962 79 111 2222' },
      { label: 'Text', value: LONG },
    ]);
    expect(approval?.outcome).toBeNull();

    await h.http(token, 'POST', `/approvals/${approval?.id}/decision`, { decision: 'approve' });
    await h.settle();
    const after = await h.http<ApprovalDto>(token, 'GET', `/approvals/${approval?.id}`);
    expect(after.outcome).toBe('Done');

    const events = await h.http<MarketEventDto[]>(token, 'GET', `/market/${lina.id}/events`);
    expect(events).toMatchObject([{ kind: 'message', source: 'auto' }]);
    expect(events[0]?.text).toContain('+962 79 111 2222');
  });

  it('lets Friday log what happened and read it back', async () => {
    await chat('log lina paid', 'c2');
    await chat('history lina', 'c3');
    const result = seen
      .flatMap((r) => r.messages)
      .filter((m) => m.role === 'tool' && m.toolId === 'market.history')
      .at(-1);
    expect(JSON.stringify(result)).toContain('Paid 120 JOD for the March order');
    expect(seen.at(-1)?.system).toContain('market.history');
  });

  it('learns how the owner writes, and lets them say it in their own words', async () => {
    const before = await h.http<TalkStyleDto>(token, 'GET', '/settings/style');
    expect(before).toMatchObject({ learned: '', custom: '' });

    const learned = await h.http<TalkStyleDto>(token, 'POST', '/settings/style/learn');
    expect(learned.learned).toBe(
      'Writes short lowercase messages\nMixes Arabic and English\nNo emojis',
    );
    expect(learned.newMessages).toBe(0);
    const learnPrompt = seen.find((r) => r.system.startsWith('You study how one person writes'));
    expect(JSON.stringify(learnPrompt?.messages)).toContain('tell lina her order is ready');

    await h.http(token, 'PUT', '/settings/style', { custom: "Don't use my name." });
    await chat('hello', 'c4');
    const system = seen.filter((r) => !r.system.startsWith('You study')).at(-1)?.system ?? '';
    expect(system).toContain('## How the owner talks');
    expect(system).toContain("In their own words (this wins): Don't use my name.");
    expect(system).toContain('Mixes Arabic and English');

    const forgot = await h.http<TalkStyleDto>(token, 'DELETE', '/settings/style/learned');
    expect(forgot).toMatchObject({ learned: '', custom: "Don't use my name." });
  });
});
