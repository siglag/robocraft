import type {
  ActivityItem,
  Attachment,
  MessageDto,
  SendMode,
  ServerToClient,
} from '@friday/contracts';

/**
 * The chat screen's state, the same on the web and the phone: messages show the moment they're
 * sent, messages sent while Friday works stay visible (queued until it reads them), and Friday's
 * turn shows its steps and words live. Nothing is dropped or replaced while it streams.
 */

/** A message on its way: shown at once, swapped for the stored one when the server has it. */
export interface Outgoing {
  readonly clientId: string;
  readonly text: string;
  readonly at: string;
  readonly mode?: SendMode;
  readonly failed?: boolean;
  readonly attachments?: readonly Attachment[];
}

export interface LiveTurn {
  readonly turnId: string;
  readonly startedAt: string;
  readonly text: string;
  readonly activity: readonly ActivityItem[];
  /** The owner pressed Stop; waiting for the turn to wrap up. */
  readonly stopping?: boolean;
}

export interface ChatState {
  readonly messages: readonly MessageDto[];
  readonly outgoing: readonly Outgoing[];
  /** Ids of messages sent mid-turn that Friday hasn't read yet. */
  readonly queued: readonly string[];
  /** How each of them waits (missing: steer). */
  readonly modes: Readonly<Record<string, SendMode>>;
  readonly live: LiveTurn | null;
  readonly error: string | null;
}

export const emptyChat: ChatState = {
  messages: [],
  outgoing: [],
  queued: [],
  modes: {},
  live: null,
  error: null,
};

export type ChatAction =
  | { type: 'loaded'; messages: readonly MessageDto[] }
  | { type: 'turn'; turn: Extract<ServerToClient, { type: 'turn.snapshot' }> | null }
  | {
      type: 'sending';
      clientId: string;
      text: string;
      at: string;
      mode?: SendMode;
      attachments?: readonly Attachment[];
    }
  | { type: 'stopping' }
  | { type: 'event'; event: ServerToClient };

const byTime = (a: MessageDto, b: MessageDto) =>
  a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1;

function withMessage(list: readonly MessageDto[], m: MessageDto): MessageDto[] {
  const rest = list.filter((x) => x.id !== m.id);
  return [...rest, m].sort(byTime);
}

function upsert(items: readonly ActivityItem[], item: ActivityItem): ActivityItem[] {
  const i = items.findIndex((x) => x.id === item.id);
  if (i === -1) return [...items, item];
  const next = [...items];
  next[i] = item;
  return next;
}

/** Applies one action. Events for other threads are ignored. */
export function chatReducer(state: ChatState, action: ChatAction, threadId: string): ChatState {
  switch (action.type) {
    case 'loaded': {
      // A refetch can land mid-turn: keep anything newer that arrived over the socket.
      const fetched = new Set(action.messages.map((m) => m.id));
      const extra = state.messages.filter((m) => !fetched.has(m.id));
      return { ...state, messages: [...action.messages, ...extra].sort(byTime) };
    }
    case 'turn':
      if (!action.turn) {
        return state.live || state.queued.length
          ? { ...state, live: null, queued: [], modes: {} }
          : state;
      }
      return onEvent(state, action.turn, threadId);
    case 'sending':
      return {
        ...state,
        error: null,
        outgoing: [
          ...state.outgoing,
          {
            clientId: action.clientId,
            text: action.text,
            at: action.at,
            ...(action.mode ? { mode: action.mode } : {}),
            ...(action.attachments?.length ? { attachments: action.attachments } : {}),
          },
        ],
        live:
          action.mode === 'restart' && state.live ? { ...state.live, stopping: true } : state.live,
      };
    case 'stopping':
      return state.live ? { ...state, live: { ...state.live, stopping: true } } : state;
    case 'event':
      return onEvent(state, action.event, threadId);
  }
}

function onEvent(state: ChatState, e: ServerToClient, threadId: string): ChatState {
  switch (e.type) {
    case 'message.accepted':
      if (e.message.threadId !== threadId) return state;
      return {
        ...state,
        outgoing: state.outgoing.filter((o) => o.clientId !== e.clientMessageId),
        messages: withMessage(state.messages, e.message),
        queued: e.queued ? [...state.queued, e.message.id] : state.queued,
        modes: e.queued && e.mode ? { ...state.modes, [e.message.id]: e.mode } : state.modes,
      };
    case 'message.created':
      if (e.message.threadId !== threadId) return state;
      return { ...state, messages: withMessage(state.messages, e.message) };
    case 'turn.started':
      if (e.threadId !== threadId) return state;
      // A new turn takes in everything that was waiting.
      return {
        ...state,
        queued: [],
        modes: {},
        live: { turnId: e.turnId, startedAt: e.startedAt, text: '', activity: [] },
      };
    case 'turn.snapshot':
      if (e.threadId !== threadId) return state;
      return {
        ...state,
        queued: e.queued,
        modes: e.queuedModes ?? {},
        live: { turnId: e.turnId, startedAt: e.startedAt, text: e.text, activity: e.activity },
      };
    case 'message.delta': {
      if (e.threadId !== threadId) return state;
      const live =
        state.live?.turnId === e.messageId
          ? state.live
          : { turnId: e.messageId, startedAt: new Date().toISOString(), text: '', activity: [] };
      return { ...state, live: { ...live, text: live.text + e.text } };
    }
    case 'turn.activity':
      if (e.threadId !== threadId || state.live?.turnId !== e.turnId) return state;
      return { ...state, live: { ...state.live, activity: upsert(state.live.activity, e.item) } };
    case 'turn.steered':
      if (e.threadId !== threadId) return state;
      return { ...state, queued: state.queued.filter((id) => !e.messageIds.includes(id)) };
    case 'message.done':
      if (e.threadId !== threadId) return state;
      return {
        ...state,
        messages: withMessage(state.messages, e.message),
        live: state.live?.turnId === e.message.id ? null : state.live,
      };
    case 'error':
      if (e.code !== 'chat_failed') return state;
      return {
        ...state,
        live: null,
        error: e.message,
        outgoing: state.outgoing.map((o) => ({ ...o, failed: true })),
      };
    default:
      return state;
  }
}

export type TimelineItem =
  | { readonly kind: 'message'; readonly key: string; readonly message: MessageDto }
  | { readonly kind: 'live'; readonly key: string; readonly turn: LiveTurn }
  | {
      readonly kind: 'outgoing';
      readonly key: string;
      readonly text: string;
      /** Sent mid-turn and not read yet, or not stored yet. */
      readonly state: 'sending' | 'queued' | 'failed';
      /** How a queued message waits. */
      readonly mode: SendMode;
      readonly attachments: readonly Attachment[];
    };

/**
 * What to draw, oldest first: the conversation, Friday's turn in progress, then messages it
 * hasn't read yet (they move above the turn once it reads them, which is where they'll stay).
 */
export function timeline(state: ChatState): TimelineItem[] {
  const queued = new Set(state.queued);
  const items: TimelineItem[] = state.messages
    .filter((m) => !queued.has(m.id))
    .map((m) => ({ kind: 'message', key: m.id, message: m }));
  if (state.live) items.push({ kind: 'live', key: `live:${state.live.turnId}`, turn: state.live });
  for (const m of state.messages)
    if (queued.has(m.id))
      items.push({
        kind: 'outgoing',
        key: m.id,
        text: m.text,
        state: 'queued',
        mode: state.modes[m.id] ?? 'steer',
        attachments: m.attachments ?? [],
      });
  for (const o of state.outgoing)
    items.push({
      kind: 'outgoing',
      key: `out:${o.clientId}`,
      text: o.text,
      state: o.failed ? 'failed' : state.live ? 'queued' : 'sending',
      mode: o.mode ?? 'steer',
      attachments: o.attachments ?? [],
    });
  return items;
}

/** "12s", "1m 05s", "1h 02m". */
export function elapsed(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${String(s % 60).padStart(2, '0')}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
}

/** What Friday is doing right now, in a few words, for the working row. */
export function liveStatus(turn: LiveTurn): string {
  if (turn.stopping) return 'Stopping';
  const running = turn.activity.filter((a) => a.status === 'running').at(-1);
  if (running) return running.title;
  const last = turn.activity.at(-1);
  if (last?.status === 'waiting') return 'Waiting for your OK';
  return turn.text ? 'Writing' : 'Thinking';
}

/** "Worked for 34s · 3 steps" */
export function workSummary(activity: readonly ActivityItem[], durationMs?: number): string {
  const steps = `${activity.length} ${activity.length === 1 ? 'step' : 'steps'}`;
  return durationMs !== undefined ? `Worked for ${elapsed(durationMs)} · ${steps}` : steps;
}
