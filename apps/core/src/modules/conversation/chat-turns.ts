import type { ActivityItem, MessageDto, SendMode, ServerToClient } from '@friday/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { RealtimeHub } from '../../platform/realtime-hub.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { AgentRuntime } from '../agent/agent-runtime.service.js';
import { FilesService } from '../files/files.service.js';
import { ConversationRepository } from './conversation.repository.js';

interface Turn {
  readonly tenantId: string;
  readonly memberId: string;
  readonly threadId: string;
  readonly turnId: string;
  readonly startedAt: string;
  readonly controller: AbortController;
  text: string;
  readonly activity: Map<string, ActivityItem>;
  /** Sent while Friday works, not yet read by it. */
  pending: { message: MessageDto; mode: SendMode }[];
}

/**
 * Chat turns, one at a time per thread. A turn belongs to the server, not to a socket: closing
 * the app doesn't stop it, and any of the member's devices sees it live (and catches up on
 * connect). Messages sent mid-turn steer it; Stop interrupts it and keeps what it had.
 */
@Injectable()
export class ChatTurns {
  readonly #log = new Logger('ChatTurns');
  readonly #turns = new Map<string, Turn>();

  constructor(
    private readonly hub: RealtimeHub,
    private readonly agent: AgentRuntime,
    private readonly threads: ConversationRepository,
    private readonly tenant: TenantContext,
    private readonly files: FilesService,
  ) {}

  /** Stores the owner's message, then starts a turn or hands it to the one running. */
  async send(
    memberId: string,
    threadId: string,
    text: string,
    clientMessageId: string,
    mode: SendMode = 'steer',
    attachmentIds: readonly string[] = [],
  ) {
    const attachments = attachmentIds.length ? await this.files.attachments(attachmentIds) : [];
    const message = await this.threads.add(
      threadId,
      'user',
      text,
      undefined,
      attachments.length ? { attachments } : undefined,
    );
    const running = this.#turns.get(threadId);
    if (running) running.pending.push({ message, mode });
    this.#emit(memberId, {
      type: 'message.accepted',
      clientMessageId,
      message,
      ...(running ? { queued: true, mode } : {}),
    });
    if (!running) this.#start(memberId, threadId, [message]);
    // Start over with it: stop this turn; what's pending starts the next one.
    else if (mode === 'restart') running.controller.abort();
  }

  cancel(threadId: string, memberId: string): void {
    const turn = this.#turns.get(threadId);
    if (turn && turn.memberId === memberId) turn.controller.abort();
  }

  /** What's running for the member, for a client that just connected. */
  snapshots(memberId: string): ServerToClient[] {
    return [...this.#turns.values()]
      .filter((t) => t.memberId === memberId)
      .map((t) => this.#snapshot(t));
  }

  /** The thread's turn in progress, if any. */
  snapshot(threadId: string): Extract<ServerToClient, { type: 'turn.snapshot' }> | null {
    const t = this.#turns.get(threadId);
    return t ? this.#snapshot(t) : null;
  }

  #snapshot(t: Turn): Extract<ServerToClient, { type: 'turn.snapshot' }> {
    return {
      type: 'turn.snapshot',
      threadId: t.threadId,
      turnId: t.turnId,
      startedAt: t.startedAt,
      text: t.text,
      activity: [...t.activity.values()],
      queued: t.pending.map((p) => p.message.id),
      queuedModes: Object.fromEntries(t.pending.map((p) => [p.message.id, p.mode])),
    };
  }

  /** For tests and shutdown: resolves when the thread is idle. */
  async idle(threadId: string): Promise<void> {
    while (this.#turns.has(threadId)) await new Promise((r) => setTimeout(r, 20));
  }

  #emit(memberId: string, event: ServerToClient): void {
    this.hub.send(memberId, event);
  }

  /** Messages that waited for the turn to end: placed after its reply, then answered. */
  #startQueued(
    scope: { tenantId: string; memberId: string },
    prev: Turn,
    waiting: MessageDto[],
  ): void {
    const threadId = waiting[0]?.threadId;
    if (!threadId) {
      if (this.#turns.get(prev.threadId) === prev) this.#turns.delete(prev.threadId);
      return;
    }
    void this.tenant
      .run(scope, async () => {
        const moved = await this.threads.touch(waiting.map((m) => m.id));
        for (const message of moved)
          this.#emit(scope.memberId, { type: 'message.created', message });
        const extra = prev.pending.splice(0);
        this.#start(scope.memberId, threadId, moved, extra);
      })
      .catch((error: unknown) => {
        if (this.#turns.get(threadId) === prev) this.#turns.delete(threadId);
        this.#log.error(
          `queued turn failed: ${error instanceof Error ? error.stack : String(error)}`,
        );
      });
  }

  #start(
    memberId: string,
    threadId: string,
    users: MessageDto[],
    initialPending: { message: MessageDto; mode: SendMode }[] = [],
  ): void {
    const turn: Turn = {
      tenantId: this.tenant.tenantId,
      memberId,
      threadId,
      turnId: crypto.randomUUID(),
      startedAt: new Date().toISOString(),
      controller: new AbortController(),
      text: '',
      activity: new Map(),
      pending: initialPending,
    };
    if (initialPending.some((p) => p.mode === 'restart')) turn.controller.abort();
    this.#turns.set(threadId, turn);
    const { turnId } = turn;
    this.#emit(memberId, { type: 'turn.started', threadId, turnId, startedAt: turn.startedAt });

    const scope = { tenantId: turn.tenantId, memberId };
    void this.tenant
      .run(scope, async () => {
        const reply = await this.agent.chatTurn(memberId, threadId, users, turnId, {
          signal: turn.controller.signal,
          onDelta: (text) => {
            turn.text += text;
            this.#emit(memberId, { type: 'message.delta', threadId, messageId: turnId, text });
          },
          onActivity: (item) => {
            turn.activity.set(item.id, item);
            this.#emit(memberId, { type: 'turn.activity', threadId, turnId, item });
          },
          steer: () => {
            // Only messages meant to steer, and none once the turn is being restarted.
            if (turn.controller.signal.aborted) return [];
            const taken = turn.pending.filter((p) => p.mode === 'steer').map((p) => p.message);
            turn.pending = turn.pending.filter((p) => p.mode !== 'steer');
            if (taken.length)
              this.#emit(memberId, {
                type: 'turn.steered',
                threadId,
                turnId,
                messageIds: taken.map((m) => m.id),
              });
            return taken;
          },
        });
        this.#emit(memberId, { type: 'message.done', threadId, message: reply });
      })
      .catch((error: unknown) => {
        this.#log.error(`turn failed: ${error instanceof Error ? error.stack : String(error)}`);
        this.#emit(memberId, {
          type: 'error',
          code: 'chat_failed',
          message: 'Friday could not answer. Try again.',
        });
      })
      .finally(() => {
        // Keep the thread marked busy while queued messages are touched, so concurrent sends can't
        // start a parallel turn before `#startQueued` hands off to `#start`.
        if (turn.pending.length) {
          const waiting = turn.pending.map((p) => p.message);
          turn.pending = [];
          this.#startQueued(scope, turn, waiting);
        } else if (this.#turns.get(threadId) === turn) {
          this.#turns.delete(threadId);
        }
      });
  }
}
