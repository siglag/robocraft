import {
  type ChatState,
  chatReducer,
  elapsed,
  emptyChat,
  type LiveTurn,
  liveStatus,
  type TimelineItem,
  timeline,
} from '@friday/api-client';
import type { MessageDto } from '@friday/contracts';
import {
  ArrowDownIcon as ArrowDown,
  ArrowUpIcon as ArrowUp,
  CheckIcon as Check,
  CopyIcon as Copy,
  InfoIcon as Info,
  SquareIcon as Square,
} from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
  type FormEvent,
  type KeyboardEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useNow, WorkLog } from '../../components/WorkLog';
import { api } from '../../lib/api';
import { Markdown } from '../../lib/markdown';
import { useRealtime, useServerEvents } from '../../lib/realtime';
import { useMe } from '../_app';

export const Route = createFileRoute('/_app/chat')({ component: Chat });

/** Starters that fit any business: Friday only knows what the owner has told it. */
const STARTERS = [
  'What do you know about my business so far?',
  'Help me set up my stock list',
  'What can you do for me?',
];

/** The thread's messages and Friday's live turn, kept by the shared chat state. */
function useChat(threadId: string) {
  const { send, connected } = useRealtime();
  const [state, dispatch] = useReducer(
    (s: ChatState, a: Parameters<typeof chatReducer>[1]) => chatReducer(s, a, threadId),
    emptyChat,
  );
  const messages = useQuery({
    queryKey: ['messages', threadId],
    queryFn: () => api.messages(threadId),
    enabled: !!threadId,
  });
  const turn = useQuery({
    queryKey: ['turn', threadId],
    queryFn: () => api.turn(threadId),
    enabled: !!threadId,
    staleTime: 0,
  });
  useEffect(() => {
    if (messages.data) dispatch({ type: 'loaded', messages: messages.data });
  }, [messages.data]);
  useEffect(() => {
    if (turn.data?.turn) dispatch({ type: 'event', event: turn.data.turn });
  }, [turn.data]);
  // Back online: catch up on anything missed while the socket was down.
  const wasConnected = useRef(connected);
  useEffect(() => {
    if (connected && !wasConnected.current) {
      void messages.refetch();
      void turn.refetch();
    }
    wasConnected.current = connected;
  }, [connected, messages, turn]);
  useServerEvents((event) => dispatch({ type: 'event', event }));

  const post = useCallback(
    (text: string) => {
      const clientId = crypto.randomUUID();
      if (!send({ type: 'message.send', threadId, clientMessageId: clientId, text })) return false;
      dispatch({ type: 'sending', clientId, text, at: new Date().toISOString() });
      return true;
    },
    [send, threadId],
  );
  const stop = useCallback(() => {
    if (send({ type: 'message.cancel', threadId })) dispatch({ type: 'stopping' });
  }, [send, threadId]);
  return { state, loaded: messages.isSuccess, connected, post, stop };
}

function Chat() {
  const me = useMe().data;
  const threadId = me?.defaultThreadId ?? '';
  const { state, loaded, connected, post, stop } = useChat(threadId);
  const [text, setText] = useState('');
  const scroller = useRef<HTMLDivElement>(null);
  const [atEnd, setAtEnd] = useState(true);
  const items = timeline(state);
  const live = state.live;

  // Stay pinned to the newest line while it streams, unless the owner scrolled up to read.
  const last = items.at(-1);
  const scrollKey = `${items.length}:${live?.text.length ?? 0}:${live?.activity.length ?? 0}:${last?.key}`;
  useLayoutEffect(() => {
    if (!scrollKey) return;
    const el = document.scrollingElement;
    if (el && atEnd) el.scrollTop = el.scrollHeight;
  }, [scrollKey, atEnd]);
  useEffect(() => {
    const onScroll = () => {
      const el = document.scrollingElement;
      if (el) setAtEnd(el.scrollHeight - el.scrollTop - el.clientHeight < 120);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const toEnd = () => {
    const el = document.scrollingElement;
    el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  const submit = (value = text) => {
    const t = value.trim();
    if (!t || !threadId) return;
    if (post(t)) {
      setText('');
      setAtEnd(true);
    }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
    if (e.key === 'Escape' && live && !live.stopping) {
      e.preventDefault();
      stop();
    }
  };

  return (
    <section className="mx-auto flex min-h-[calc(100dvh-8.5rem)] max-w-3xl flex-col">
      <h1 className="sr-only">Chat</h1>
      <div
        ref={scroller}
        className="flex-1 space-y-6 pb-6"
        data-testid="messages"
        aria-live="polite"
      >
        {loaded && items.length === 0 && (
          <Welcome name={me?.member.displayName} disabled={!connected} onPick={submit} />
        )}
        {items.map((item) => (
          <Row key={item.key} item={item} />
        ))}
      </div>

      <div className="sticky bottom-4 space-y-2">
        {!atEnd && (
          <div className="flex justify-center">
            <Button size="sm" variant="secondary" className="rounded-full shadow" onClick={toEnd}>
              <ArrowDown aria-hidden />
              Latest
            </Button>
          </div>
        )}
        {live && <WorkingBar turn={live} onStop={stop} />}
        {state.error && !live && (
          <p className="px-1 text-xs text-destructive" role="alert">
            {state.error}
          </p>
        )}
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            submit();
          }}
          className="flex items-end gap-2 rounded-xl border bg-card p-2 shadow-sm focus-within:border-ring/60"
        >
          <textarea
            aria-label="Message Friday"
            value={text}
            rows={1}
            dir="auto"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
            placeholder={
              !connected
                ? 'Reconnecting…'
                : live
                  ? 'Add something while Friday works: it reads it before its next step'
                  : 'Message Friday'
            }
            className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2.5 py-2 text-sm outline-none [field-sizing:content] placeholder:text-muted-foreground"
          />
          {live && (
            <Button
              type="button"
              size="icon"
              variant="secondary"
              aria-label="Stop Friday"
              title="Stop (Esc)"
              disabled={!connected || live.stopping}
              onClick={stop}
              className="size-9"
            >
              <Square aria-hidden className="fill-current" />
            </Button>
          )}
          <Button
            type="submit"
            size="icon"
            aria-label={live ? 'Send to Friday while it works' : 'Send'}
            disabled={!connected || !text.trim()}
            className="size-9"
          >
            <ArrowUp aria-hidden />
          </Button>
        </form>
      </div>
    </section>
  );
}

/** What Friday is doing right now, for how long, and a way to stop it. */
function WorkingBar({ turn, onStop }: { turn: LiveTurn; onStop: () => void }) {
  const now = useNow(true);
  const status = liveStatus(turn);
  return (
    <div
      role="status"
      className="flex items-center gap-2.5 rounded-lg border bg-card/95 px-3 py-2 text-xs shadow-sm backdrop-blur"
    >
      <span className="relative flex size-2">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-brand opacity-60" />
        <span className="relative inline-flex size-2 rounded-full bg-brand" />
      </span>
      <span className="truncate font-medium">{status}…</span>
      <span className="text-muted-foreground tabular-nums">
        {elapsed(now - Date.parse(turn.startedAt))}
      </span>
      {turn.activity.length > 0 && (
        <span className="hidden text-muted-foreground sm:inline">
          · {turn.activity.length} {turn.activity.length === 1 ? 'step' : 'steps'}
        </span>
      )}
      <button
        type="button"
        onClick={onStop}
        disabled={turn.stopping}
        className="ms-auto rounded-md px-2 py-0.5 font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
      >
        {turn.stopping ? 'Stopping…' : 'Stop'}
      </button>
    </div>
  );
}

function Row({ item }: { item: TimelineItem }) {
  if (item.kind === 'live') return <LiveReply turn={item.turn} />;
  if (item.kind === 'outgoing') return <Outgoing text={item.text} state={item.state} />;
  return <Message message={item.message} />;
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function Message({ message: m }: { message: MessageDto }) {
  if (m.role === 'notice') {
    return (
      <div className="flex animate-rise items-start gap-2.5 rounded-lg border bg-card/60 px-3.5 py-3 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        <div dir="auto" className="min-w-0">
          <Markdown text={m.text} />
        </div>
      </div>
    );
  }
  if (m.role === 'user') {
    return (
      <div className="group flex animate-rise flex-col items-end gap-1">
        <div
          dir="auto"
          className="max-w-[85%] rounded-xl bg-secondary px-3.5 py-2.5 text-sm whitespace-pre-wrap"
        >
          {m.text}
        </div>
        <span className="text-[11px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
          {time(m.createdAt)}
        </span>
      </div>
    );
  }
  return (
    <Assistant>
      <WorkLog activity={m.activity ?? []} durationMs={m.durationMs} />
      {m.text && <Markdown text={m.text} />}
      {m.stopped && (
        <p className="mt-1 text-xs text-muted-foreground">
          {m.text ? 'You stopped Friday here.' : 'You stopped Friday before it answered.'}
        </p>
      )}
      <Footer text={m.text} at={m.createdAt} />
    </Assistant>
  );
}

function LiveReply({ turn }: { turn: LiveTurn }) {
  return (
    <Assistant live>
      <WorkLog activity={turn.activity} live />
      {turn.text ? (
        <div className="[&>*:last-child]:after:ms-0.5 [&>*:last-child]:after:inline-block [&>*:last-child]:after:h-4 [&>*:last-child]:after:w-1.5 [&>*:last-child]:after:translate-y-0.5 [&>*:last-child]:after:animate-pulse [&>*:last-child]:after:bg-foreground/60 [&>*:last-child]:after:content-['']">
          <Markdown text={turn.text} />
        </div>
      ) : (
        turn.activity.length === 0 && <Dots />
      )}
    </Assistant>
  );
}

function Assistant({ live, children }: { live?: boolean; children: React.ReactNode }) {
  return (
    <div className="group flex animate-rise gap-3">
      <span
        aria-hidden
        className={cn(
          'mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md bg-brand text-xs font-bold text-brand-foreground',
          live && 'animate-pulse',
        )}
      >
        F
      </span>
      <div dir="auto" className="min-w-0 flex-1 text-sm leading-relaxed">
        <span className="sr-only">Friday: </span>
        {children}
      </div>
    </div>
  );
}

function Footer({ text, at }: { text: string; at: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-1 flex h-6 items-center gap-1 text-[11px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
      <span>{time(at)}</span>
      {text && (
        <button
          type="button"
          aria-label="Copy reply"
          onClick={() => {
            void navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="inline-flex size-6 items-center justify-center rounded-md hover:bg-accent hover:text-foreground"
        >
          {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
        </button>
      )}
    </div>
  );
}

function Outgoing({ text, state }: { text: string; state: 'sending' | 'queued' | 'failed' }) {
  return (
    <div className="flex animate-rise flex-col items-end gap-1">
      <div
        dir="auto"
        className={cn(
          'max-w-[85%] rounded-xl px-3.5 py-2.5 text-sm whitespace-pre-wrap',
          state === 'queued'
            ? 'border border-dashed border-foreground/25 bg-transparent'
            : 'bg-secondary',
          state === 'sending' && 'opacity-70',
          state === 'failed' && 'border border-destructive/50',
        )}
      >
        {text}
      </div>
      <span
        className={cn(
          'text-[11px]',
          state === 'failed' ? 'text-destructive' : 'text-muted-foreground',
        )}
      >
        {state === 'queued'
          ? 'Queued: Friday reads it before its next step'
          : state === 'failed'
            ? 'Not sent'
            : 'Sending…'}
      </span>
    </div>
  );
}

function Dots() {
  return (
    <span className="inline-flex gap-1 py-2" role="status" aria-label="Friday is thinking">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="size-1.5 animate-pulse rounded-full bg-muted-foreground"
          style={{ animationDelay: `${i * 160}ms` }}
        />
      ))}
    </span>
  );
}

function Welcome({
  name,
  disabled,
  onPick,
}: {
  name: string | undefined;
  disabled: boolean;
  onPick: (s: string) => void;
}) {
  return (
    <div className="mt-[10vh] animate-rise">
      <span className="mb-5 inline-flex size-10 items-center justify-center rounded-lg bg-brand text-lg font-bold text-brand-foreground">
        F
      </span>
      <p className="text-2xl font-semibold tracking-tight">
        Hi{name ? ` ${name}` : ''}. What's going on in the business?
      </p>
      <p className="mt-2 text-sm text-muted-foreground">
        Ask about anything, or tell Friday something to remember. It only knows what you tell it.
      </p>
      <div className="mt-6 grid gap-2 sm:grid-cols-3">
        {STARTERS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={disabled}
            onClick={() => onPick(s)}
            className="rounded-lg border bg-card px-3.5 py-3 text-start text-sm text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
