import {
  type ChatState,
  chatReducer,
  emptyChat,
  type LiveTurn,
  liveStatus,
  type TimelineItem,
  timeline,
} from '@friday/api-client';
import { type Attachment, type MessageDto, mediaKind, type SendMode } from '@friday/contracts';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CaretDownIcon,
  CheckIcon,
  CircleNotchIcon,
  CopyIcon,
  FileIcon,
  InfoIcon,
  PaperclipIcon,
  SquareIcon,
  WarningIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import {
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
} from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { Attachments, fileSize, MediaViewer } from '../../components/Media';
import { TurnWork } from '../../components/WorkLog';
import { api } from '../../lib/api';
import { Markdown } from '../../lib/markdown';
import { useRealtime, useServerEvents } from '../../lib/realtime';
import { useMe } from '../_app';

export const Route = createFileRoute('/_app/chat')({ component: ChatPage });

/** Starters that fit any business: Friday only knows what the owner has told it. */
const STARTERS = [
  'What do you know about my business so far?',
  'Help me set up my stock list',
  'What can you do for me?',
];

const MODE_LABEL: Record<SendMode, string> = {
  steer: 'Next step',
  queue: 'After this turn',
  restart: 'Restarting',
};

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
    if (turn.isSuccess && turn.data) dispatch({ type: 'turn', turn: turn.data.turn });
  }, [turn.isSuccess, turn.data]);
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
    (text: string, attachments: readonly Attachment[], mode?: SendMode) => {
      const clientId = crypto.randomUUID();
      const ok = send({
        type: 'message.send',
        threadId,
        clientMessageId: clientId,
        text,
        ...(attachments.length ? { attachments: attachments.map((a) => a.id) } : {}),
        ...(mode ? { mode } : {}),
      });
      if (!ok) return false;
      dispatch({
        type: 'sending',
        clientId,
        text,
        at: new Date().toISOString(),
        attachments,
        ...(mode ? { mode } : {}),
      });
      return true;
    },
    [send, threadId],
  );
  const stop = useCallback(() => {
    if (send({ type: 'message.cancel', threadId })) dispatch({ type: 'stopping' });
  }, [send, threadId]);
  return { state, loaded: messages.isSuccess, connected, post, stop };
}

/** A file picked for the next message: uploading, ready, or failed. */
interface Draft {
  readonly key: string;
  readonly name: string;
  readonly mime: string;
  readonly size: number;
  /** A local preview of a picture. */
  readonly preview: string | null;
  readonly status: 'uploading' | 'ready' | 'failed';
  readonly attachment?: Attachment;
  readonly error?: string;
}

/** Files attached to the message being written, uploaded as soon as they're picked. */
function useDrafts() {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const add = useCallback((files: readonly File[]) => {
    for (const file of files.slice(0, 10)) {
      const key = crypto.randomUUID();
      const preview = mediaKind(file.type) === 'image' ? URL.createObjectURL(file) : null;
      setDrafts((d) => [
        ...d,
        { key, name: file.name, mime: file.type, size: file.size, preview, status: 'uploading' },
      ]);
      api
        .upload(file, file.name, file.type)
        .then((attachment) =>
          setDrafts((d) =>
            d.map((x) => (x.key === key ? { ...x, status: 'ready', attachment } : x)),
          ),
        )
        .catch((e: unknown) =>
          setDrafts((d) =>
            d.map((x) =>
              x.key === key
                ? { ...x, status: 'failed', error: e instanceof Error ? e.message : String(e) }
                : x,
            ),
          ),
        );
    }
  }, []);
  const remove = useCallback((key: string) => {
    setDrafts((d) => {
      const gone = d.find((x) => x.key === key);
      if (gone?.preview) URL.revokeObjectURL(gone.preview);
      return d.filter((x) => x.key !== key);
    });
  }, []);
  const draftsRef = useRef<Draft[]>([]);
  draftsRef.current = drafts;
  const clear = useCallback(() => {
    setDrafts((d) => {
      for (const x of d) if (x.preview) URL.revokeObjectURL(x.preview);
      return [];
    });
  }, []);
  useEffect(
    () => () => {
      for (const x of draftsRef.current) if (x.preview) URL.revokeObjectURL(x.preview);
    },
    [],
  );
  return { drafts, add, remove, clear };
}

function ChatPage() {
  return (
    <MediaViewer>
      <Chat />
    </MediaViewer>
  );
}

function Chat() {
  const me = useMe().data;
  const threadId = me?.defaultThreadId ?? '';
  const { state, loaded, connected, post, stop } = useChat(threadId);
  const { drafts, add, remove, clear } = useDrafts();
  const [text, setText] = useState('');
  const [dragging, setDragging] = useState(false);
  const [atEnd, setAtEnd] = useState(true);
  const picker = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const items = timeline(state);
  const live = state.live;
  const queued = items.filter(
    (i): i is Extract<TimelineItem, { kind: 'outgoing' }> =>
      i.kind === 'outgoing' && i.state === 'queued',
  );
  const shown = items.filter((i) => !(i.kind === 'outgoing' && i.state === 'queued'));

  // Stay pinned to the newest line: on arrival (coming back to the chat starts at the bottom),
  // while a reply streams, and while pictures load and push the page taller. Scrolling up to read
  // unpins; scrolling back down pins again.
  const feed = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const last = items.at(-1);
  const scrollKey = `${items.length}:${live?.text.length ?? 0}:${live?.activity.length ?? 0}:${last?.key}`;
  const pin = useCallback(() => {
    const el = document.scrollingElement;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, []);
  useLayoutEffect(() => {
    if (scrollKey) pin();
  }, [scrollKey, pin]);
  useLayoutEffect(() => {
    // Arriving: start at the newest message, whatever position the router remembered.
    pinned.current = true;
    pin();
    const grow = new ResizeObserver(pin);
    if (feed.current) grow.observe(feed.current);
    let lastTop = document.scrollingElement?.scrollTop ?? 0;
    // The router may restore an old position just after arrival; that isn't the owner scrolling.
    const settled = performance.now() + 1000;
    const onScroll = () => {
      const el = document.scrollingElement;
      if (!el) return;
      const nearEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
      // Only the owner moving up unpins; the page growing under us doesn't.
      if (performance.now() < settled) pin();
      else if (el.scrollTop < lastTop - 4 && !nearEnd) pinned.current = false;
      else if (nearEnd) pinned.current = true;
      lastTop = el.scrollTop;
      setAtEnd(nearEnd);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      grow.disconnect();
      window.removeEventListener('scroll', onScroll);
    };
  }, [pin]);
  const toEnd = () => {
    pinned.current = true;
    const el = document.scrollingElement;
    el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
  };

  const ready = drafts.filter((d) => d.status === 'ready' && d.attachment);
  const uploading = drafts.some((d) => d.status === 'uploading');
  const failed = drafts.find((d) => d.status === 'failed');
  const canSend = connected && !uploading && !failed && (!!text.trim() || ready.length > 0);

  const submit = (mode?: SendMode, value = text) => {
    const t = value.trim();
    const files = ready.flatMap((d) => (d.attachment ? [d.attachment] : []));
    if ((!t && files.length === 0) || !threadId || uploading || failed) return;
    if (post(t, files, live ? mode : undefined)) {
      setText('');
      clear();
      pinned.current = true;
      pin();
      setAtEnd(true);
      box.current?.focus();
    }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit(e.altKey ? 'queue' : undefined);
    }
    if (e.key === 'Escape' && live && !live.stopping) {
      e.preventDefault();
      stop();
    }
  };
  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = [...e.clipboardData.files];
    if (files.length) {
      e.preventDefault();
      add(files);
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = [...e.dataTransfer.files];
    if (files.length) add(files);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping files anywhere on the chat attaches them; the paperclip does the same by keyboard
    <section
      className="relative mx-auto flex min-h-[calc(100dvh-9rem)] max-w-3xl flex-col pt-2"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          setDragging(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
    >
      <h1 className="sr-only">Chat</h1>
      {dragging && (
        <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-background/80 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-2 text-center">
            <PaperclipIcon className="size-8 text-brand-text" />
            <p className="text-sm font-medium">Drop to attach</p>
            <p className="text-xs text-muted-foreground">Pictures, PDFs and files, up to 25 MB</p>
          </div>
        </div>
      )}
      <div ref={feed} className="flex-1 pb-6" data-testid="messages" aria-live="polite">
        {loaded && items.length === 0 && (
          <Welcome disabled={!connected} onPick={(s) => submit(undefined, s)} />
        )}
        {shown.map((item, i) => (
          <Row key={item.key} item={item} next={shown[i + 1]} />
        ))}
      </div>

      <div className="sticky bottom-4 flex flex-col gap-2">
        {!atEnd && (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={toEnd}
              aria-label="Jump to latest"
              className="inline-flex size-9 items-center justify-center rounded-full border bg-popover text-muted-foreground shadow-lg outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ArrowDownIcon className="size-4" />
            </button>
          </div>
        )}
        {queued.length > 0 && <QueueTray items={queued} />}
        {failed && (
          <p className="px-4 text-xs text-destructive" role="alert">
            Couldn't upload {failed.name}: {failed.error}. Remove it to send.
          </p>
        )}
        {state.error && !live && (
          <p className="px-4 text-xs text-destructive" role="alert">
            {state.error}
          </p>
        )}
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            submit();
          }}
          className="rounded-[28px] border border-hairline bg-raised p-2 shadow-pop focus-within:border-ink/20"
        >
          {drafts.length > 0 && (
            <ul className="flex gap-2 overflow-x-auto px-1.5 pt-1.5 pb-2" aria-label="Attached">
              {drafts.map((d) => (
                <DraftChip key={d.key} draft={d} onRemove={() => remove(d.key)} />
              ))}
            </ul>
          )}
          <textarea
            ref={box}
            aria-label="Message Friday"
            value={text}
            rows={1}
            dir="auto"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKey}
            onPaste={onPaste}
            placeholder={
              !connected
                ? 'Reconnecting…'
                : live
                  ? 'Steer Friday: it reads this before its next step'
                  : 'Ask Friday anything'
            }
            className="block max-h-48 min-h-11 w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-[15px] outline-none [field-sizing:content] placeholder:text-faint"
          />
          <div className="flex items-center gap-2 px-1 pt-1">
            <input
              ref={picker}
              type="file"
              multiple
              hidden
              onChange={(e) => {
                add([...(e.target.files ?? [])]);
                e.target.value = '';
              }}
            />
            <RoundButton
              kind="ghost"
              label="Attach pictures or files"
              onClick={() => picker.current?.click()}
            >
              <PaperclipIcon className="size-[18px]" />
            </RoundButton>
            <span className="ms-auto hidden text-xs text-faint sm:inline">
              {live ? 'Esc stops · Alt+Enter queues' : ''}
            </span>
            {live && !text.trim() && drafts.length === 0 ? (
              <RoundButton
                kind="danger"
                label="Stop Friday"
                title="Stop (Esc)"
                disabled={!connected || !!live.stopping}
                onClick={stop}
              >
                <SquareIcon weight="fill" className="size-3.5" />
              </RoundButton>
            ) : (
              <div className="flex items-center">
                {live && (
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      aria-label="More ways to send"
                      disabled={!canSend}
                      className="me-1 inline-flex size-[38px] items-center justify-center rounded-full text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40"
                    >
                      <CaretDownIcon className="size-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" side="top" className="w-64">
                      <SendOption
                        title="Steer now"
                        note="Friday reads it before its next step"
                        onSelect={() => submit('steer')}
                      />
                      <SendOption
                        title="Queue"
                        note="Answer it after this turn"
                        onSelect={() => submit('queue')}
                      />
                      <SendOption
                        title="Restart turn"
                        note="Stop and start over with this"
                        onSelect={() => submit('restart')}
                      />
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
                <RoundButton
                  kind="primary"
                  type="submit"
                  label={live ? 'Steer Friday' : 'Send'}
                  disabled={!canSend}
                >
                  {uploading ? (
                    <CircleNotchIcon className="size-[18px] animate-spin" />
                  ) : (
                    <ArrowUpIcon weight="bold" className="size-[18px]" />
                  )}
                </RoundButton>
              </div>
            )}
          </div>
        </form>
      </div>
    </section>
  );
}

function SendOption({
  title,
  note,
  onSelect,
}: {
  title: string;
  note: string;
  onSelect: () => void;
}) {
  return (
    <DropdownMenuItem onClick={onSelect}>
      <span className="flex flex-col">
        <span className="font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">{note}</span>
      </span>
    </DropdownMenuItem>
  );
}

function RoundButton({
  kind,
  label,
  children,
  type = 'button',
  title,
  disabled,
  onClick,
}: {
  kind: 'primary' | 'danger' | 'ghost';
  label: string;
  children: ReactNode;
  type?: 'button' | 'submit';
  title?: string;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type={type}
      aria-label={label}
      title={title ?? label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        'inline-flex size-[38px] shrink-0 items-center justify-center rounded-full outline-none transition-[background-color,opacity,transform] focus-visible:ring-2 focus-visible:ring-ring active:scale-95 disabled:pointer-events-none',
        kind === 'primary' &&
          'bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-35',
        kind === 'danger' &&
          'bg-destructive/15 text-destructive hover:bg-destructive/25 disabled:opacity-50',
        kind === 'ghost' && 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}

function DraftChip({ draft: d, onRemove }: { draft: Draft; onRemove: () => void }) {
  return (
    <li className="group relative shrink-0" title={d.error ?? d.name}>
      {d.preview ? (
        <img
          src={d.preview}
          alt={d.name}
          className={cn(
            'size-16 rounded-xl object-cover',
            d.status !== 'ready' && 'opacity-50',
            d.status === 'failed' && 'ring-2 ring-destructive',
          )}
        />
      ) : (
        <div
          className={cn(
            'flex h-16 w-48 items-center gap-2.5 rounded-xl bg-bubble px-3',
            d.status === 'failed' && 'ring-2 ring-destructive',
          )}
        >
          <FileIcon className="size-6 shrink-0 text-muted-foreground" />
          <span className="min-w-0">
            <span className="block truncate text-sm">{d.name}</span>
            <span className="block text-xs text-muted-foreground">
              {d.status === 'failed' ? 'Not uploaded' : fileSize(d.size)}
            </span>
          </span>
        </div>
      )}
      {d.status === 'uploading' && (
        <CircleNotchIcon
          aria-label="Uploading"
          className="absolute inset-0 m-auto size-5 animate-spin text-white"
        />
      )}
      {d.status === 'failed' && d.preview && (
        <WarningIcon
          aria-label={d.error}
          className="absolute inset-0 m-auto size-5 text-destructive"
        />
      )}
      <button
        type="button"
        onClick={onRemove}
        aria-label={`Remove ${d.name}`}
        className="absolute -end-1.5 -top-1.5 inline-flex size-5 items-center justify-center rounded-full border bg-popover text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <XIcon weight="bold" className="size-2.5" />
      </button>
    </li>
  );
}

/** Messages sent while Friday works, waiting for it to read them. */
function QueueTray({ items }: { items: Extract<TimelineItem, { kind: 'outgoing' }>[] }) {
  return (
    <div className="mx-3 rounded-2xl border border-border bg-popover/95 px-4 py-2.5 backdrop-blur-xl">
      <p className="mb-1 text-xs font-medium text-muted-foreground">
        {items.length} queued {items.length === 1 ? 'message' : 'messages'}
      </p>
      <ul className="flex flex-col gap-1">
        {items.map((q) => (
          <li key={q.key} className="flex items-baseline gap-3 text-sm">
            <span className="min-w-0 flex-1 truncate" dir="auto">
              {q.text || q.attachments.map((a) => a.name).join(', ')}
            </span>
            <span className="shrink-0 text-xs text-faint">{MODE_LABEL[q.mode]}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Row({ item, next }: { item: TimelineItem; next: TimelineItem | undefined }) {
  if (item.kind === 'live') return <LiveReply turn={item.turn} />;
  if (item.kind === 'outgoing')
    return (
      <UserMessage
        text={item.text}
        attachments={item.attachments}
        note={item.state === 'failed' ? 'Not sent' : 'Sending…'}
        failed={item.state === 'failed'}
        dim
      />
    );
  const m = item.message;
  if (m.role === 'notice') return <Notice text={m.text} />;
  if (m.role === 'user') {
    const grouped = next?.kind === 'message' && next.message.role === 'user';
    return (
      <UserMessage
        text={m.text}
        attachments={m.attachments ?? []}
        note={grouped ? undefined : time(m.createdAt)}
      />
    );
  }
  return <Reply message={m} />;
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function UserMessage({
  text,
  attachments,
  note,
  dim,
  failed,
}: {
  text: string;
  attachments: readonly Attachment[];
  note: string | undefined;
  dim?: boolean;
  failed?: boolean;
}) {
  return (
    <div
      className={cn(
        'group mb-5 flex animate-rise flex-col items-end gap-1.5',
        dim && !failed && 'opacity-70',
      )}
    >
      <Attachments items={attachments} align="end" />
      {text && (
        <div
          dir="auto"
          className={cn(
            'max-w-[85%] rounded-[20px] bg-bubble px-3.5 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap',
            failed && 'ring-1 ring-destructive/60',
          )}
        >
          {text}
        </div>
      )}
      {note && (
        <span
          className={cn(
            'px-1 text-xs font-medium',
            failed
              ? 'text-destructive'
              : 'text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100',
          )}
        >
          {note}
        </span>
      )}
    </div>
  );
}

function Reply({ message: m }: { message: MessageDto }) {
  return (
    <article className="group mb-7 animate-rise px-1">
      <span className="sr-only">Friday: </span>
      <TurnWork activity={m.activity ?? []} durationMs={m.durationMs} />
      {m.text && (
        <div dir="auto" className="text-[15px] leading-relaxed">
          <Markdown text={m.text} />
        </div>
      )}
      {m.attachments?.length ? (
        <div className="mt-3">
          <Attachments items={m.attachments} />
        </div>
      ) : null}
      {m.stopped && (
        <p className="mt-2 text-xs text-muted-foreground">
          {m.text ? 'Stopped' : 'Stopped before it answered'}
        </p>
      )}
      <Footer text={m.text} at={m.createdAt} />
    </article>
  );
}

function LiveReply({ turn }: { turn: LiveTurn }) {
  return (
    <article className="mb-7 animate-rise px-1" aria-busy="true">
      <span className="sr-only">Friday is working: </span>
      <TurnWork
        activity={turn.activity}
        live
        startedAt={turn.startedAt}
        status={liveStatus(turn)}
      />
      {turn.text && (
        <div
          dir="auto"
          className="text-[15px] leading-relaxed [&>*:last-child]:after:ms-0.5 [&>*:last-child]:after:inline-block [&>*:last-child]:after:h-4 [&>*:last-child]:after:w-[3px] [&>*:last-child]:after:translate-y-0.5 [&>*:last-child]:after:animate-pulse [&>*:last-child]:after:rounded-full [&>*:last-child]:after:bg-foreground/70 [&>*:last-child]:after:content-['']"
        >
          <Markdown text={turn.text} />
        </div>
      )}
    </article>
  );
}

function Notice({ text }: { text: string }) {
  return (
    <div className="mb-5 flex animate-rise items-start gap-2.5 px-1 text-sm text-muted-foreground">
      <InfoIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div dir="auto" className="min-w-0">
        <Markdown text={text} />
      </div>
    </div>
  );
}

function Footer({ text, at }: { text: string; at: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="mt-2 flex h-7 items-center gap-1 text-xs font-medium text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
      <span className="me-1">{time(at)}</span>
      {text && (
        <button
          type="button"
          aria-label="Copy reply"
          onClick={() => {
            void navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="inline-flex size-7 items-center justify-center rounded-md outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {copied ? <CheckIcon className="size-4" /> : <CopyIcon className="size-4" />}
        </button>
      )}
    </div>
  );
}

function Welcome({ disabled, onPick }: { disabled: boolean; onPick: (s: string) => void }) {
  return (
    <div className="mt-[14vh] animate-rise px-1">
      <p className="text-2xl font-semibold tracking-tight">What can Friday do for you?</p>
      <p className="mt-1.5 text-sm text-muted-foreground">
        Ask about anything, send a picture or a file, or tell Friday something to remember.
      </p>
      <ul className="mt-8 border-t *:border-b *:border-border/60">
        {STARTERS.map((s) => (
          <li key={s}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onPick(s)}
              className="flex w-full items-center justify-between gap-3 py-3.5 text-start text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset disabled:opacity-50"
            >
              {s}
              <ArrowUpIcon className="size-4 rotate-45 text-faint" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
