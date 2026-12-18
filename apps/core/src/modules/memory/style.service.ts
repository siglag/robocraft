import { LlmPort } from '@friday/adapter-kit';
import type { TalkStyleDto } from '@friday/contracts';
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { Ports } from '../../platform/adapters.js';
import { ContextContributors, type TaskInfo } from '../../platform/agent-extensions.js';
import { PrismaService } from '../../platform/prisma.service.js';
import { TenantContext } from '../../platform/tenant-context.js';

/** Enough of their messages to say something true about how they write. */
const FIRST_LEARN_AT = 8;
/** Learn again after this many new messages, so the notes follow how they write now. */
const RELEARN_EVERY = 25;
/** How many of their latest messages Friday reads to learn. */
const SAMPLE = 120;

const LEARN_SYSTEM = `You study how one person writes, so their assistant can talk to them the way they like and write messages in their name the way they would.

You get their own recent messages to the assistant, and your earlier notes if there are any. Write 4 to 8 short notes, one per line, no bullets or numbering, each a plain observation that would change how someone writes to them or for them:
- the language(s) they use and how they mix them, dialect, script (e.g. Arabic in Latin letters)
- how long their messages are and how long they want answers
- tone and formality, how direct they are, humour
- habits: punctuation, capital letters, emojis, greetings and sign-offs, words or phrases they use a lot
- what they have told the assistant to do or stop doing about how it talks (these matter most)

Only what the messages show; nothing you'd have to guess. No facts about their business, people, numbers or plans: this is about how they talk, not what they talk about. If your earlier notes still hold, keep them; drop what no longer does. Reply with the notes only.`;

interface Row {
  learned: string;
  custom: string;
  learnedAt: Date | null;
  learnedFrom: number;
}

/**
 * How each person in an account talks (ADR: per-tenant personality). Friday learns it from their own
 * chat messages every so often and they can write it themselves in Settings; both go into every
 * conversation with them, and into anything Friday writes in their name.
 */
@Injectable()
export class StyleService implements OnModuleInit {
  readonly #log = new Logger('StyleService');
  readonly #learning = new Map<string, Promise<void>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly tenant: TenantContext,
    private readonly ports: Ports,
    private readonly contributors: ContextContributors,
  ) {}

  onModuleInit(): void {
    this.contributors.register(16, (task) => this.#context(task));
  }

  async get(memberId = this.#member()): Promise<TalkStyleDto> {
    const tenantId = this.tenant.tenantId;
    const row = await this.#row(tenantId, memberId);
    const count = await this.#count(tenantId, memberId);
    return {
      learned: row?.learned ?? '',
      custom: row?.custom ?? '',
      learnedAt: row?.learnedAt?.toISOString() ?? null,
      newMessages: Math.max(0, count - (row?.learnedFrom ?? 0)),
    };
  }

  async setCustom(custom: string, memberId = this.#member()): Promise<TalkStyleDto> {
    const tenantId = this.tenant.tenantId;
    await this.prisma.db.talkStyle.upsert({
      where: { tenantId_memberId: { tenantId, memberId } },
      create: { tenantId, memberId, custom: custom.trim() },
      update: { custom: custom.trim() },
    });
    return this.get(memberId);
  }

  async forgetLearned(memberId = this.#member()): Promise<TalkStyleDto> {
    const tenantId = this.tenant.tenantId;
    const count = await this.#count(tenantId, memberId);
    await this.prisma.db.talkStyle.upsert({
      where: { tenantId_memberId: { tenantId, memberId } },
      // Start counting again from now, so it doesn't relearn the same messages straight away.
      create: { tenantId, memberId, learnedFrom: count },
      update: { learned: '', learnedAt: null, learnedFrom: count },
    });
    return this.get(memberId);
  }

  /** Learns now from their latest messages (Settings, "Learn again"). */
  async learnNow(memberId = this.#member()): Promise<TalkStyleDto> {
    await this.#learn(this.tenant.tenantId, memberId);
    return this.get(memberId);
  }

  #member(): string {
    const id = this.tenant.memberId;
    if (!id) throw new Error('Talk style belongs to a person; no one is signed in');
    return id;
  }

  #row(tenantId: string, memberId: string): Promise<Row | null> {
    return this.prisma.db.talkStyle.findUnique({
      where: { tenantId_memberId: { tenantId, memberId } },
      select: { learned: true, custom: true, learnedAt: true, learnedFrom: true },
    });
  }

  /** Their own messages in their chat threads. */
  #count(tenantId: string, memberId: string): Promise<number> {
    return this.prisma.db.message.count({
      where: { tenantId, role: 'user', thread: { memberId, tenantId } },
    });
  }

  async #context(task: TaskInfo) {
    if (!task.memberId) return null;
    const row = await this.#row(task.tenantId, task.memberId);
    if (task.profile !== 'background') this.#maybeLearn(task.tenantId, task.memberId, row);
    const custom = row?.custom.trim() ?? '';
    const learned = (row?.learned ?? '')
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (!custom && learned.length === 0) return null;
    return {
      title: 'How the owner talks',
      lines: [
        'Talk to them the way this says. When you write a message in their name to someone else, write it the way they write (their language, length, tone and greetings) unless they ask for something different.',
        ...(custom ? [`In their own words (this wins): ${custom}`] : []),
        ...(learned.length ? ['What you noticed from their messages:', ...learned] : []),
      ],
    };
  }

  /** Learns in the background when there's enough new to learn from; never holds up a reply. */
  #maybeLearn(tenantId: string, memberId: string, row: Row | null): void {
    const key = `${tenantId}:${memberId}`;
    if (this.#learning.has(key)) return;
    const job = (async () => {
      const count = await this.#count(tenantId, memberId);
      const due = row?.learnedAt
        ? count - row.learnedFrom >= RELEARN_EVERY
        : count >= FIRST_LEARN_AT && count - (row?.learnedFrom ?? 0) >= FIRST_LEARN_AT;
      if (due) await this.#learn(tenantId, memberId);
    })()
      .catch((e) => this.#log.warn(`couldn't learn how they talk: ${String(e)}`))
      .finally(() => this.#learning.delete(key));
    this.#learning.set(key, job);
  }

  async #learn(tenantId: string, memberId: string): Promise<void> {
    const [row, count, messages] = await Promise.all([
      this.#row(tenantId, memberId),
      this.#count(tenantId, memberId),
      this.prisma.db.message.findMany({
        where: { tenantId, role: 'user', thread: { memberId, tenantId } },
        orderBy: { createdAt: 'desc' },
        take: SAMPLE,
        select: { text: true },
      }),
    ]);
    const texts = messages
      .map((m) => m.text.trim())
      .filter(Boolean)
      .reverse();
    if (texts.length === 0) return;
    const llm = await this.ports.get(LlmPort, tenantId);
    const prompt = [
      row?.learned ? `Your earlier notes:\n${row.learned}\n` : '',
      'Their messages, oldest first:',
      ...texts.map((t) => `<message>${t.slice(0, 1500)}</message>`),
    ]
      .filter(Boolean)
      .join('\n');
    let out = '';
    for await (const ev of llm.stream({
      profile: 'chat',
      system: LEARN_SYSTEM,
      messages: [{ role: 'user', text: prompt }],
      tools: [],
    }))
      if (ev.type === 'text-delta') out += ev.text;
    const learned = out
      .split('\n')
      .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim())
      .filter(Boolean)
      .slice(0, 10)
      .join('\n');
    if (!learned) return;
    await this.prisma.db.talkStyle.upsert({
      where: { tenantId_memberId: { tenantId, memberId } },
      create: { tenantId, memberId, learned, learnedAt: new Date(), learnedFrom: count },
      update: { learned, learnedAt: new Date(), learnedFrom: count },
    });
    this.#log.log(`learned how a member talks from ${texts.length} messages`);
  }
}
