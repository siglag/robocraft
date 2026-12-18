import type { MessageDto, ServerToClient } from '@friday/contracts';
import { describe, expect, it } from 'vitest';
import {
  type ChatAction,
  type ChatState,
  chatReducer,
  emptyChat,
  liveStatus,
  timeline,
} from './chat.js';

const T = '00000000-0000-4000-8000-000000000001';
const msg = (id: string, role: MessageDto['role'], text: string, at: string): MessageDto => ({
  id,
  threadId: T,
  role,
  text,
  createdAt: `2026-12-17T10:00:${at}.000Z`,
});
const ev = (event: ServerToClient): ChatAction => ({ type: 'event', event });
const run = (actions: ChatAction[], from: ChatState = emptyChat) =>
  actions.reduce((s, a) => chatReducer(s, a, T), from);
const kinds = (s: ChatState) =>
  timeline(s).map((i) =>
    i.kind === 'message'
      ? `${i.message.role}:${i.message.text}`
      : i.kind === 'live'
        ? `live:${i.turn.text}`
        : `${i.state}:${i.text}`,
  );

const U1 = '00000000-0000-4000-8000-0000000000a1';
const U2 = '00000000-0000-4000-8000-0000000000a2';
const R = '00000000-0000-4000-8000-0000000000b1';

describe('chat state', () => {
  it('keeps every message and the reply in progress while the owner keeps typing', () => {
    let s = run([
      { type: 'sending', clientId: 'c1', text: 'look into it', at: 'x' },
      ev({
        type: 'message.accepted',
        clientMessageId: 'c1',
        message: msg(U1, 'user', 'look into it', '01'),
      }),
      ev({ type: 'turn.started', threadId: T, turnId: R, startedAt: '2026-12-17T10:00:01.000Z' }),
      ev({ type: 'message.delta', threadId: T, messageId: R, text: 'On it, ' }),
    ]);
    // A second message mid-turn: shown at once, the streaming reply untouched.
    s = run([{ type: 'sending', clientId: 'c2', text: 'only small ones', at: 'x' }], s);
    expect(kinds(s)).toEqual(['user:look into it', 'live:On it, ', 'queued:only small ones']);
    s = run(
      [
        ev({
          type: 'message.accepted',
          clientMessageId: 'c2',
          queued: true,
          message: msg(U2, 'user', 'only small ones', '02'),
        }),
        ev({
          type: 'turn.activity',
          threadId: T,
          turnId: R,
          item: {
            id: 'k',
            toolId: 'web.research',
            title: 'Web research',
            detail: 'q',
            status: 'running',
            note: null,
            startedAt: 'a',
            endedAt: null,
          },
        }),
      ],
      s,
    );
    expect(kinds(s)).toEqual(['user:look into it', 'live:On it, ', 'queued:only small ones']);
    expect(s.live && liveStatus(s.live)).toBe('Web research');
    // Friday reads it: it moves above the turn, where it stays.
    s = run([ev({ type: 'turn.steered', threadId: T, turnId: R, messageIds: [U2] })], s);
    expect(kinds(s)).toEqual(['user:look into it', 'user:only small ones', 'live:On it, ']);
    s = run(
      [
        ev({
          type: 'message.done',
          threadId: T,
          message: msg(R, 'assistant', 'On it, done.', '09'),
        }),
      ],
      s,
    );
    expect(kinds(s)).toEqual([
      'user:look into it',
      'user:only small ones',
      'assistant:On it, done.',
    ]);
    expect(s.live).toBeNull();
  });

  it('picks up a turn already running after a reconnect, and a refetch keeps newer messages', () => {
    let s = run([
      ev({
        type: 'turn.snapshot',
        threadId: T,
        turnId: R,
        startedAt: 'a',
        text: 'Half',
        activity: [],
        queued: [],
      }),
      ev({ type: 'message.created', message: msg(U2, 'notice', 'Done: x', '05') }),
    ]);
    s = run([{ type: 'loaded', messages: [msg(U1, 'user', 'hi', '01')] }], s);
    expect(kinds(s)).toEqual(['user:hi', 'notice:Done: x', 'live:Half']);
  });

  it('marks unsent messages when the turn fails, instead of dropping them', () => {
    const s = run([
      { type: 'sending', clientId: 'c1', text: 'hello', at: 'x' },
      ev({ type: 'error', code: 'chat_failed', message: 'Friday could not answer.' }),
    ]);
    expect(kinds(s)).toEqual(['failed:hello']);
    expect(s.error).toBe('Friday could not answer.');
  });

  it('shows a queued message until the next turn takes it in', () => {
    let s = run([
      ev({ type: 'turn.started', threadId: T, turnId: R, startedAt: 'a' }),
      { type: 'sending', clientId: 'c2', text: 'after this', at: 'x', mode: 'queue' },
      ev({
        type: 'message.accepted',
        clientMessageId: 'c2',
        queued: true,
        mode: 'queue',
        message: msg(U2, 'user', 'after this', '02'),
      }),
    ]);
    expect(timeline(s).at(-1)).toMatchObject({ kind: 'outgoing', state: 'queued', mode: 'queue' });
    s = run(
      [
        ev({ type: 'message.done', threadId: T, message: msg(R, 'assistant', 'first', '03') }),
        // The server moves it to when its turn starts, after the reply it waited for.
        ev({ type: 'message.created', message: msg(U2, 'user', 'after this', '04') }),
        ev({ type: 'turn.started', threadId: T, turnId: U1, startedAt: 'b' }),
      ],
      s,
    );
    expect(kinds(s)).toEqual(['assistant:first', 'user:after this', 'live:']);
  });
});
