import type { LlmEvent, LlmRequest } from '@friday/adapter-kit';
import type { MeDto, MessageDto, ServerToClient } from '@friday/contracts';
import { callTool, say } from '@friday/test-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Harness, startHarness } from './harness.js';

type Event = ServerToClient;

/** A gate a script step waits on, opened by the test. */
function gate() {
  let open!: () => void;
  const opened = new Promise<void>((r) => {
    open = r;
  });
  return { open, opened };
}

const userTexts = (req: LlmRequest) =>
  req.messages.flatMap((m) => (m.role === 'user' ? [m.text] : []));

describe('chat turns: live steps, steering and Stop', () => {
  let h: Harness;
  let token: string;
  let me: MeDto;
  const hold = gate();

  async function script(req: LlmRequest): Promise<readonly LlmEvent[]> {
    const users = userTexts(req);
    const first = users.at(-1) ?? '';
    const answered = req.messages.at(-1)?.role !== 'user' || first.startsWith('[The owner sent');
    if (first === 'take your time') {
      // Never answers on its own: waits until it's stopped.
      await new Promise<void>((resolve) => {
        if (req.signal?.aborted) resolve();
        req.signal?.addEventListener('abort', () => resolve());
      });
      return say('too late');
    }
    if (users.some((u) => u === 'look into the market')) {
      if (req.messages.at(-1)?.role === 'user' && first === 'look into the market') {
        await hold.opened; // the owner sends another message meanwhile
        return callTool('market.search', { query: 'studios' });
      }
      if (answered && first.startsWith('[The owner sent')) return say('Done, and only small ones.');
      return say('Done.');
    }
    return say('Hi!');
  }

  beforeAll(async () => {
    h = await startHarness((req) => script(req));
    token = h.fakes.auth.issue({
      userId: 'u-ct',
      orgId: 'org-ct',
      orgName: 'Test Co',
      name: 'Ali',
    });
    me = await h.http<MeDto>(token, 'GET', '/me');
  });
  afterAll(async () => {
    await h?.close();
  });

  it('shows each step, and reads a message sent mid-turn instead of dropping it', async () => {
    const ws = await h.connect('/ws', token);
    const threadId = me.defaultThreadId;
    ws.send({ type: 'message.send', threadId, clientMessageId: 'a', text: 'look into the market' });
    const started = await ws.next<Event>((e) => e.type === 'turn.started');
    ws.send({ type: 'message.send', threadId, clientMessageId: 'b', text: 'only small ones' });
    const queued = await ws.next<Event>(
      (e) => e.type === 'message.accepted' && e.clientMessageId === 'b',
    );
    expect(queued).toMatchObject({ queued: true });
    hold.open();

    const done = await ws.next<Event>((e) => e.type === 'message.done', 10_000);
    if (done.type !== 'message.done' || started.type !== 'turn.started') throw new Error();
    expect(done.message.id).toBe(started.turnId);
    expect(done.message.text).toContain('only small ones');
    expect(done.message.activity).toMatchObject([
      { toolId: 'market.search', title: 'Market search', detail: 'studios', status: 'done' },
    ]);
    expect(done.message.durationMs).toBeGreaterThanOrEqual(0);

    const steps = ws.events.filter((e) => (e as Event).type === 'turn.activity') as Event[];
    expect(steps.map((e) => (e.type === 'turn.activity' ? e.item.status : ''))).toEqual([
      'running',
      'done',
    ]);
    const steered = (ws.events as Event[]).find((e) => e.type === 'turn.steered');
    if (queued.type !== 'message.accepted') throw new Error();
    expect(steered).toMatchObject({ messageIds: [queued.message.id] });
    // No "busy" errors: every message is kept, in order, and the reply keeps its steps.
    expect((ws.events as Event[]).some((e) => e.type === 'error')).toBe(false);
    const history = await h.http<MessageDto[]>(token, 'GET', `/threads/${threadId}/messages`);
    expect(history.map((m) => m.text)).toEqual([
      'look into the market',
      'only small ones',
      done.message.text,
    ]);
    expect(history.at(-1)?.activity?.[0]?.status).toBe('done');
    ws.close();
  });

  it('keeps running without the app, catches a new device up, and stops on request', async () => {
    const threadId = me.defaultThreadId;
    const first = await h.connect('/ws', token);
    first.send({ type: 'message.send', threadId, clientMessageId: 'c', text: 'take your time' });
    await first.next<Event>((e) => e.type === 'turn.started');
    first.close();

    const second = await h.connect('/ws', token);
    const snap = await second.next<Event>((e) => e.type === 'turn.snapshot');
    expect(snap).toMatchObject({ threadId, text: '', activity: [] });
    second.send({ type: 'message.cancel', threadId });
    const done = await second.next<Event>((e) => e.type === 'message.done');
    expect(done).toMatchObject({ message: { stopped: true, text: '' } });
    second.close();
  });
});
