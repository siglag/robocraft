import type { ApprovalDto } from '@friday/contracts';
import {
  CheckIcon as Check,
  ArrowUpRightIcon as Open,
  MagnifyingGlassIcon as Search,
  XIcon as X,
} from '@phosphor-icons/react';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { startTransition, useDeferredValue, useState, ViewTransition } from 'react';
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
function parts(a: ApprovalDto): {
  to: string | undefined;
  subject: string | undefined;
  body: string;
} {
  const details = a.details ?? [];
  const to = details.find((d) =>
    /^(to|recipient|chat|contact|phone|email|name)$/i.test(d.label),
  )?.value;
  const subject = details.find((d) => /^subject$/i.test(d.label))?.value;
  const body =
    details.find((d) => /^(text|message|body|content|caption)$/i.test(d.label))?.value ??
    subject ??
    a.summary;
  return { to, subject: subject === body ? undefined : subject, body };
}

/** How many decided items stay in the queue under the waiting ones. */
const RECENT = 4;
const EMPTY: ApprovalDto[] = [];

/**
 * "Waiting on you": what Friday needs a yes for, newest first, then the last few decided. Each
 * waiting item is a notched tile with its yes button in the corner; decided items leave the list
 * while the rest close the gap, and come back at the end with how it went (DESIGN.md).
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
                {open ? (
                  <Tile
                    a={a}
                    expanded={a.id === focus}
                    flash={flash[a.id]}
                    busy={decide.isPending && decide.variables?.id === a.id}
                    onToggle={() => startTransition(() => setFocus(a.id === focus ? null : a.id))}
                    onDecide={(d) => decide.mutate({ id: a.id, d, flash: d === 'approve' })}
                  />
                ) : (
                  <DoneRow a={a} />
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

/*
 * The cut-out: a circle of radius 27px centred 24px in from the top-right corner, masked out of
 * the tile. The 44px yes button sits in it with a 5px ring of background around it.
 */
const NOTCH =
  '[mask-image:radial-gradient(circle_27px_at_calc(100%-24px)_24px,transparent_26.5px,#000_27px)]';

/**
 * A waiting item: a tinted tile with the yes button nested in its notched corner, the age large,
 * two lines of what Friday drafted. Tap the tile to read all of it and to say no.
 */
function Tile({
  a,
  expanded,
  flash,
  busy,
  onToggle,
  onDecide,
}: {
  a: ApprovalDto;
  expanded: boolean;
  flash: 'Approved' | 'Rejected' | undefined;
  busy: boolean;
  onToggle: () => void;
  onDecide: (d: 'approve' | 'reject') => void;
}) {
  const f = family(a.toolId);
  const { to, subject, body } = parts(a);
  const message = a.riskTier === 'T1_MESSAGE';
  const approved = flash === 'Approved';
  const yes = message ? 'Approve and send' : 'Approve';
  return (
    <article className="relative">
      <div
        className={cn(
          'flex flex-col gap-3 rounded-[26px] p-4 pe-5 transition-colors duration-200',
          NOTCH,
          approved ? 'bg-teal-soft' : flash === 'Rejected' ? 'bg-well' : tintOf(a.id),
        )}
      >
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={expanded}
          className="flex flex-col gap-3 text-start"
        >
          <span className="flex items-center gap-2.5 pe-12">
            <span
              title={f.label}
              className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/80 text-ink"
            >
              <f.icon className="size-[17px]" aria-hidden />
            </span>
            <span className="min-w-0 truncate text-sm font-medium">{to ?? f.label}</span>
          </span>
          <span className="flex items-end justify-between gap-3">
            <span
              dir="auto"
              className={cn(
                'min-w-0 text-[13px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]',
                !expanded && 'line-clamp-2',
              )}
            >
              {subject && <span className="block font-medium text-ink">{subject}</span>}
              {body}
            </span>
            {a.amount !== null && a.amount !== undefined ? (
              <span className="num shrink-0 text-[26px] leading-none">
                {Math.round(a.amount)}
                <span className="ms-1 text-xs text-ink-2">{a.currency}</span>
              </span>
            ) : (
              <span
                className="num shrink-0 text-[26px] leading-none"
                title={new Date(a.createdAt).toLocaleString()}
              >
                {ago(a.createdAt)}
              </span>
            )}
          </span>
        </button>
        {/* Unfolds by measured height (grid rows 0fr → 1fr); closed, it is out of reach too. */}
        <div
          className={cn(
            'grid transition-[grid-template-rows,opacity] duration-[220ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
            expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
          )}
        >
          <div className="min-h-0 overflow-hidden" inert={!expanded}>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => onDecide('reject')}
                disabled={busy || !!flash}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/70 px-3 text-xs text-ink-2 transition-colors duration-150 hover:bg-white hover:text-ink disabled:opacity-50"
              >
                <X className="size-3.5" aria-hidden />
                Not this one
              </button>
              <Link
                to="/approvals"
                className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs text-ink-2 transition-colors duration-150 hover:bg-white/70 hover:text-ink"
              >
                <Open className="size-3.5" aria-hidden />
                All details
              </Link>
            </div>
          </div>
        </div>
      </div>
      {signed(a) ? (
        <Link
          to="/approvals"
          aria-label="Review and sign"
          title="Review and sign"
          className="absolute top-[2px] right-[2px] flex size-11 items-center justify-center rounded-full bg-ink text-white transition-transform duration-150 active:scale-[0.94]"
        >
          <Open className="size-[18px]" aria-hidden />
        </Link>
      ) : (
        <button
          type="button"
          aria-label={approved ? (message ? 'Sent' : 'Approved') : busy ? 'Working' : yes}
          title={yes}
          aria-live="polite"
          onClick={() => onDecide('approve')}
          disabled={busy || !!flash}
          className={cn(
            'absolute top-[2px] right-[2px] flex size-11 items-center justify-center rounded-full transition-[background-color,transform] duration-200 active:scale-[0.94] disabled:cursor-default',
            approved ? 'bg-teal text-on-signal' : 'bg-ink text-white',
            busy && !flash && 'opacity-70',
          )}
        >
          <Check
            weight="bold"
            className={cn('size-[18px]', approved && 'animate-pop')}
            key={approved ? 'done' : 'idle'}
            aria-hidden
          />
        </button>
      )}
    </article>
  );
}

/** A decided item, quiet: what it was for and how it went. */
function DoneRow({ a }: { a: ApprovalDto }) {
  const f = family(a.toolId);
  const { to } = parts(a);
  const ok = a.state === 'Approved';
  const word = ok
    ? a.outcome && a.outcome !== 'Done'
      ? 'Failed'
      : a.riskTier === 'T1_MESSAGE'
        ? 'Sent'
        : 'Done'
    : a.state;
  return (
    <div
      className="flex items-center gap-3 rounded-[20px] bg-raised/70 px-3 py-2.5"
      title={a.outcome ?? undefined}
    >
      <f.icon className="size-4 shrink-0 text-ink-3" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">{to ?? f.label}</span>
      <span
        className={cn(
          'inline-flex h-6 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium',
          word === 'Sent' || word === 'Done' ? 'bg-teal text-on-signal' : 'bg-well text-ink-2',
        )}
      >
        {(word === 'Sent' || word === 'Done') && (
          <Check weight="bold" className="size-3" aria-hidden />
        )}
        {word}
      </span>
    </div>
  );
}
