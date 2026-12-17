import type { LlmEvent, LlmRequest } from '@friday/adapter-kit';
import type { MarketEntryDto } from '@friday/contracts';
import { callTool, say } from '@friday/test-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { discoverGoal, researchGoal } from '../src/modules/market/market.service.js';
import { type Harness, startHarness } from './harness.js';

/** Background tasks: discovery saves two competitors, research fills in one. */
function script(req: LlmRequest): readonly LlmEvent[] {
  const goal = req.messages[0]?.role === 'user' ? req.messages[0].text : '';
  const answered = req.messages.at(-1)?.role === 'tool';
  if (goal.startsWith('Find up to')) {
    if (answered) return say('Found Northwind Studio and Blue Harbor.');
    return callTool('market.save', {
      entries: [
        { kind: 'competitor', name: 'Northwind Studio', website: 'northwind.example' },
        { kind: 'competitor', name: 'Blue Harbor', location: 'Irbid' },
      ],
    });
  }
  if (goal.startsWith('Research the')) {
    if (answered) return say('Done.');
    return callTool('market.save', {
      entries: [
        {
          kind: 'competitor',
          name: 'northwind studio',
          summary: 'A small studio that builds shop websites.',
          facts: [{ label: 'Prices', value: 'From 300 a site' }],
        },
      ],
    });
  }
  return say('Hello!');
}

describe('market: clients, leads and competitors', () => {
  let h: Harness;
  let token: string;

  beforeAll(async () => {
    h = await startHarness((req) => script(req));
    token = h.fakes.auth.issue({
      userId: 'u-sam',
      orgId: 'org-m',
      orgName: 'Test Co',
      name: 'Sam',
    });
    await h.http(token, 'GET', '/me');
  });
  afterAll(async () => {
    await h?.close();
  });

  it('adds, finds, and refuses a duplicate', async () => {
    const added = await h.http<MarketEntryDto>(token, 'POST', '/market', {
      kind: 'client',
      name: 'Cedar Clinic',
      location: 'Amman',
      tags: ['monthly'],
    });
    expect(added).toMatchObject({ kind: 'client', name: 'Cedar Clinic', source: 'owner' });
    await expect(
      h.http(token, 'POST', '/market', { kind: 'client', name: 'cedar clinic' }),
    ).rejects.toThrow(/409/);
    const found = await h.http<MarketEntryDto[]>(token, 'GET', '/market?q=amman');
    expect(found.map((e) => e.name)).toEqual(['Cedar Clinic']);
    const competitors = await h.http<MarketEntryDto[]>(token, 'GET', '/market?kind=competitor');
    expect(competitors).toEqual([]);
  });

  it('finds new competitors in the background, then researches one', async () => {
    await h.http(token, 'POST', '/market/discover', { kind: 'competitor', brief: 'in the north' });
    await h.settle();
    const found = await h.http<MarketEntryDto[]>(token, 'GET', '/market?kind=competitor');
    expect(found.map((e) => e.name).sort()).toEqual(['Blue Harbor', 'Northwind Studio']);
    expect(found.every((e) => e.source === 'friday')).toBe(true);

    const northwind = found.find((e) => e.name === 'Northwind Studio');
    if (!northwind) throw new Error('missing');
    const started = await h.http<MarketEntryDto>(token, 'POST', `/market/${northwind.id}/research`);
    expect(started.researching).toBe(true);
    await h.settle();
    const [after] = await h.http<MarketEntryDto[]>(token, 'GET', '/market?q=northwind');
    expect(after).toMatchObject({
      name: 'Northwind Studio',
      website: 'northwind.example',
      summary: 'A small studio that builds shop websites.',
      researching: false,
    });
    expect(after?.facts).toEqual([{ label: 'Prices', value: 'From 300 a site' }]);
    expect(after?.researchedAt).not.toBeNull();
  });

  it('never offers research tasks the terminal', () => {
    const toolsOf = (needle: string) =>
      h.fakes.llm.requests
        .find((r) => r.messages[0]?.role === 'user' && r.messages[0].text.startsWith(needle))
        ?.tools.map((t) => t.id);
    for (const needle of ['Find up to', 'Research the']) {
      const tools = toolsOf(needle) ?? [];
      expect(tools).toContain('market.save');
      expect(tools).not.toContain('terminal.run');
      expect(tools).not.toContain('market.discover');
    }
  });
});

describe('market goals', () => {
  it('tells Friday to skip what is saved, and to save clients as leads', () => {
    const goal = discoverGoal('client', 3, 'gyms without a website', ['Cedar Clinic']);
    expect(goal).toContain('Find up to 3 new potential clients');
    expect(goal).toContain('"gyms without a website"');
    expect(goal).toContain('skip: Cedar Clinic');
    expect(goal).toContain('kind "lead"');
  });

  it('keeps the exact name so the research lands on the same entry', () => {
    const goal = researchGoal({
      id: '0',
      kind: 'competitor',
      name: 'Blue Harbor',
      website: null,
      phone: null,
      email: null,
      location: 'Irbid',
      summary: null,
      facts: [],
      notes: 'They undercut us',
      stage: null,
      tags: [],
      source: 'owner',
      researching: false,
      researchedAt: null,
      createdAt: '',
      updatedAt: '',
    });
    expect(goal).toContain('name exactly "Blue Harbor"');
    expect(goal).toContain('"They undercut us"');
    expect(goal).toContain('Never invent anything');
  });
});
