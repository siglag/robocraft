import type { ApprovalDto } from '@friday/contracts';
import {
  CheckIcon as Check,
  ArrowsOutSimpleIcon as Expand,
  ArrowUpRightIcon as Open,
  MagnifyingGlassIcon as Search,
  SparkleIcon as Sparkle,
  XIcon as X,
} from '@phosphor-icons/react';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { startTransition, useDeferredValue, useState, ViewTransition } from 'react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import { ago, family } from '@/lib/format';
import { cn } from '@/lib/utils';
import { tintOf } from '../kit';

export const allApprovalsQuery = queryOptions({
  queryKey: ['approvals', 'all'],
  queryFn: () => api.approvals('all'),
});

type Filter = 'all' | 'waiting' | 'done';
const CLOSED = new Set(['Approved', 'Rejected', 'Expired']);
/** Money and anything irreversible is signed with a hold on the Approvals page, not a tap here. */
const signed = (a: ApprovalDto) =>
  a.riskTier === 'T2_FINANCIAL' || a.riskTier === 'T3_LEGAL_IRREVERSIBLE';
/** Who it's for and what Friday wrote, from the action's fields; the summary when there are none. */
function parts(a: ApprovalDto): { to: string | undefined; body: string } {
  const details = a.details ?? [];
  const to = details.find((d) =>
    /^(to|recipient|chat|contact|phone|email|name)$/i.test(d.label),
  )?.value;
  const body =
    details.find((d) => /^(text|message|body|content|caption|subject)$/i.test(d.label))?.value ??
    a.summary;
  return { to, body };
}

/** How many decided items stay in the queue under the waiting ones. */
const RECENT = 4;
const EMPTY: ApprovalDto[] = [];

/**
 * "Waiting on you": what Friday needs a yes for, newest first, then the last few decided. The
 * first waiting item is open with what Friday drafted and one black button; decided items leave
 * the list while the rest close the gap, and come back at the end with how it went (DESIGN.md).
 */
export function Queue() {
  const queryClient = useQueryClient();
  const list = useQuery(allApprovalsQuery);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const q = useDeferredValue(query.trim().toLowerCase());
  const [focus, setFocus] = useState<string | null>(null);
  /** Decided here, before the server's list catches up: drives the leave-and-return motion. */
  const [decided, setDecided] = useState<Record<string, ApprovalDto['state']>>({});
  /** The moment between the tap and the card leaving, when its button says what happened. */
  const [flash, setFlash] = useState<Record<string, 'Approved' | 'Rejected'>>({});

  const decide = useMutation({
    mutationFn: (v: { id: string; d: 'approve' | 'reject'; flash?: boolean }) =>
      api.decide(v.id, v.d),
    onSuccess: (_, v) => {
      const state = v.d === 'approve' ? 'Approved' : 'Rejected';
      if (!v.flash) {
        startTransition(() => setDecided((d) => ({ ...d, [v.id]: state })));
        void queryClient.invalidateQueries({ queryKey: ['overview'] });
        return;
      }
      setFlash((f) => ({ ...f, [v.id]: state }));
      // Hold the confirmation for a beat, then let the card leave inside a transition so
      // <ViewTransition> animates it out and the others into its place.
      window.setTimeout(() => {
        startTransition(() => {
          setDecided((d) => ({ ...d, [v.id]: state }));
          setFocus(null);
        });
        void queryClient.invalidateQueries({ queryKey: ['approvals'] });
        void queryClient.invalidateQueries({ queryKey: ['overview'] });
      }, 900);
    },
  });

  // Server updates (Friday's live events) render as a transition too, so <ViewTransition>
  // animates them the same way as a tap here.
  const data = useDeferredValue(list.data ?? EMPTY);
  const all = data.map((a): ApprovalDto => {
    const mine = decided[a.id];
    if (mine) return { ...a, state: mine };
    // Hold a just-decided item in place while its button says what happened.
    if (flash[a.id] && CLOSED.has(a.state)) return { ...a, state: 'Pending' };
    return a;
  });
  const matches = (a: ApprovalDto) =>
    !q ||
    a.summary.toLowerCase().includes(q) ||
    (a.details ?? []).some((d) => d.value.toLowerCase().includes(q));
  const waiting = all.filter((a) => !CLOSED.has(a.state) && matches(a));
  const done = all
    .filter((a) => CLOSED.has(a.state) && matches(a))
    .slice(0, filter === 'done' ? 30 : RECENT);
  const shown = filter === 'waiting' ? waiting : filter === 'done' ? done : [...waiting, ...done];
  const focused = focus ?? waiting[0]?.id ?? null;

  return (
    <section aria-labelledby="queue-title" className="flex min-h-0 flex-col gap-4">
      <h2 id="queue-title" className="text-[19px] font-medium tracking-[-0.01em]">
        Waiting on you
      </h2>
      <label className="relative block">
        <span className="sr-only">Search what's waiting</span>
        <Search className="pointer-events-none absolute start-4 top-1/2 size-4 -translate-y-1/2 text-ink-2" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search approvals"
          className="h-11 w-full rounded-full border border-ink/15 bg-transparent ps-10 pe-4 text-sm outline-none transition-[border-color,background-color] duration-150 placeholder:text-ink-2 focus-visible:border-ink/40 focus-visible:bg-white/50"
        />
      </label>
      <fieldset className="grid grid-cols-3 gap-1.5">
        <legend className="sr-only">Show</legend>
        {(
          [
            ['all', 'All'],
            ['waiting', 'Waiting'],
            ['done', 'Done'],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            aria-pressed={filter === v}
            onClick={() => startTransition(() => setFilter(v))}
            className={cn(
              'h-10 rounded-full text-[13px] transition-[background-color,color,box-shadow] duration-150',
              filter === v
                ? 'bg-ink font-medium text-white'
                : 'bg-white text-ink shadow-raised hover:bg-raised',
            )}
          >
            {label}
          </button>
        ))}
      </fieldset>

      <ol className="scroll-quiet -mx-1 flex min-h-0 flex-col gap-2.5 overflow-y-auto px-1 pt-0.5 pb-2">
        {shown.length === 0 && (
          <li className="rounded-[22px] bg-raised/70 px-5 py-6 text-[13px] text-ink-2">
            {q
              ? 'Nothing matches that.'
              : filter === 'done'
                ? 'Nothing decided yet.'
                : 'Nothing waiting. When Friday needs a yes, it lands here.'}
          </li>
        )}
        {shown.map((a) => {
          const open = !CLOSED.has(a.state);
          return (
            <ViewTransition
              key={`${a.id}:${open ? 'open' : 'done'}`}
              enter="queue-enter"
              exit="queue-exit"
            >
              <li>
                {open && a.id === focused ? (
                  <Drafted
                    a={a}
                    flash={flash[a.id]}
                    busy={decide.isPending && decide.variables?.id === a.id}
                    onDecide={(d) => decide.mutate({ id: a.id, d, flash: d === 'approve' })}
                  />
                ) : (
                  <Row
                    a={a}
                    open={open}
                    onExpand={() => startTransition(() => setFocus(a.id))}
                    onReject={() => decide.mutate({ id: a.id, d: 'reject' })}
                  />
                )}
              </li>
            </ViewTransition>
          );
        })}
      </ol>
      {decide.error && (
        <p role="alert" className="text-[13px] text-down">
          {decide.error.message}
        </p>
      )}
    </section>
  );
}

/** The open item: who it's for, what Friday drafted, and the one button. */
function Drafted({
  a,
  flash,
  busy,
  onDecide,
}: {
  a: ApprovalDto;
  flash: 'Approved' | 'Rejected' | undefined;
  busy: boolean;
  onDecide: (d: 'approve' | 'reject') => void;
}) {
  const f = family(a.toolId);
  const { to, body } = parts(a);
  const message = a.riskTier === 'T1_MESSAGE';
  const done = flash === 'Approved';

  return (
    <article className="raised flex flex-col gap-4 rounded-[22px] p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar icon={f.icon} label={f.label} />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium">{to ?? f.label}</p>
            <p className="truncate text-xs text-ink-2">
              {f.label} · {ago(a.createdAt)}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <IconButton label="Open in Approvals" to="/approvals">
            <Open />
          </IconButton>
          <IconButton label="Reject" onClick={() => onDecide('reject')} disabled={busy || !!flash}>
            <X />
          </IconButton>
        </div>
      </div>
      <div className="rounded-[18px] bg-white p-4 shadow-raised">
        <p className="flex items-center gap-1.5 text-[13px] font-medium text-teal-text">
          <Sparkle weight="fill" className="size-3.5" aria-hidden />
          Drafted by Friday
        </p>
        <p className="mt-2 line-clamp-4 text-[13px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">
          {body}
        </p>
      </div>
      {signed(a) ? (
        <Button size="lg" nativeButton={false} render={<Link to="/approvals" />} className="w-full">
          Review and sign
        </Button>
      ) : (
        <Button
          size="lg"
          variant={done ? 'success' : flash === 'Rejected' ? 'destructive' : 'default'}
          className="relative w-full overflow-hidden"
          disabled={busy || !!flash}
          aria-live="polite"
          onClick={() => onDecide('approve')}
        >
          {flash ? (
            <span key={flash} className="inline-flex animate-pop items-center gap-1.5">
              {done && <Check weight="bold" aria-hidden />}
              {done ? (message ? 'Sent' : 'Approved') : 'Rejected'}
            </span>
          ) : busy ? (
            'Working…'
          ) : message ? (
            'Approve and send'
          ) : (
            'Approve'
          )}
        </Button>
      )}
    </article>
  );
}

/** A waiting or decided item, closed: tinted, with its age or how it went on the right. */
function Row({
  a,
  open,
  onExpand,
  onReject,
}: {
  a: ApprovalDto;
  open: boolean;
  onExpand: () => void;
  onReject: () => void;
}) {
  const f = family(a.toolId);
  const { to, body } = parts(a);
  return (
    <article
      className={cn(
        'flex flex-col gap-3 rounded-[22px] p-4 shadow-[inset_0_1px_0_rgb(255_255_255/60%)]',
        open ? tintOf(a.id) : 'bg-raised/80',
      )}
    >
      <div className="flex items-center justify-between">
        <Avatar icon={f.icon} label={f.label} />
        {open && (
          <div className="flex gap-1.5">
            <IconButton label="Reject" onClick={onReject}>
              <X />
            </IconButton>
            <IconButton label="Show what Friday drafted" onClick={onExpand}>
              <Expand />
            </IconButton>
          </div>
        )}
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-sm leading-snug font-medium">{to ?? f.label}</p>
          <p className="mt-0.5 truncate text-xs text-ink-2" title={body}>
            {!open && a.outcome && a.outcome !== 'Done' ? a.outcome : body}
          </p>
        </div>
        {open ? (
          <span
            className="num shrink-0 text-xl text-ink"
            title={new Date(a.createdAt).toLocaleString()}
          >
            {ago(a.createdAt)}
          </span>
        ) : (
          <Outcome state={a.state} message={a.riskTier === 'T1_MESSAGE'} />
        )}
      </div>
    </article>
  );
}

function Outcome({ state, message }: { state: ApprovalDto['state']; message: boolean }) {
  if (state === 'Approved')
    return (
      <span className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-teal px-3 text-xs font-medium text-white">
        <Check weight="bold" className="size-3" aria-hidden />
        {message ? 'Sent' : 'Done'}
      </span>
    );
  return (
    <span className="inline-flex h-7 shrink-0 items-center rounded-full bg-well px-3 text-xs text-ink-2">
      {state === 'Rejected' ? 'Rejected' : 'Expired'}
    </span>
  );
}

function Avatar({ icon: Icon, label }: { icon: React.ElementType; label: string }) {
  return (
    <span
      title={label}
      className="flex size-10 items-center justify-center rounded-full bg-white text-ink shadow-raised"
    >
      <Icon className="size-[18px]" aria-hidden />
    </span>
  );
}

function IconButton({
  label,
  to,
  onClick,
  disabled,
  children,
}: {
  label: string;
  to?: '/approvals';
  onClick?: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const className = 'size-9 bg-white/70 text-ink-2 hover:bg-white hover:text-ink [&_svg]:size-4';
  if (to)
    return (
      <Button
        variant="ghost"
        size="icon-sm"
        className={className}
        aria-label={label}
        title={label}
        nativeButton={false}
        render={<Link to={to} />}
      >
        {children}
      </Button>
    );
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      className={className}
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </Button>
  );
}
