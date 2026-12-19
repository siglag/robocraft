import type { ApprovalDto } from '@friday/contracts';
import { CheckIcon, SparkleIcon } from '@phosphor-icons/react';
import { Link } from '@tanstack/react-router';
import { startTransition, useState, ViewTransition } from 'react';
import { Button } from '@/components/ui/button';
import { ago, family } from '@/lib/format';
import { cn } from '@/lib/utils';
import { parts, type Queue, signed } from './data';

/**
 * Ledger — axis: density. One panel, every item a single line; the one you open unfolds in place
 * with the draft and both buttons. Reads like an inbox: many items visible at once.
 */
export function Ledger({ q }: { q: Queue }) {
  const [open, setOpen] = useState<string | null>(null);
  const current = open ?? q.waiting[0]?.id ?? null;
  return (
    <section className="flex flex-col gap-4">
      <h2 className="flex items-baseline gap-2 text-[19px] font-medium tracking-[-0.01em]">
        Waiting on you
        <span className="num text-[15px] text-ink-3">{q.waiting.length}</span>
      </h2>
      <div className="panel flex flex-col p-1.5">
        {q.waiting.length === 0 && (
          <p className="px-4 py-5 text-[13px] text-ink-2">Nothing waiting.</p>
        )}
        {q.waiting.map((a, i) => (
          <ViewTransition key={a.id} exit="queue-exit">
            <Item
              a={a}
              i={i}
              open={a.id === current}
              flash={q.flash[a.id]}
              onToggle={() => startTransition(() => setOpen(a.id === current ? '' : a.id))}
              onDecide={(d) => q.decide(a.id, d)}
            />
          </ViewTransition>
        ))}
      </div>
      {q.done.length > 0 && (
        <div className="flex flex-col gap-1 px-1">
          <p className="px-2 pb-1 text-[11px] font-medium tracking-[0.06em] text-ink-3 uppercase">
            Decided
          </p>
          {q.done.map((a) => (
            <ViewTransition key={a.id} enter="queue-enter">
              <Decided a={a} />
            </ViewTransition>
          ))}
        </div>
      )}
    </section>
  );
}

function Item({
  a,
  i,
  open,
  flash,
  onToggle,
  onDecide,
}: {
  a: ApprovalDto;
  i: number;
  open: boolean;
  flash: 'Approved' | 'Rejected' | undefined;
  onToggle: () => void;
  onDecide: (d: 'approve' | 'reject') => void;
}) {
  const f = family(a.toolId);
  const { to, subject, body } = parts(a);
  return (
    <article
      className={cn(
        'animate-rise rounded-[20px] transition-[background-color,box-shadow] duration-200',
        open ? 'bg-white shadow-raised' : 'hover:bg-well',
      )}
      style={{ animationDelay: `${i * 40}ms` }}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 rounded-[20px] px-3 py-2.5 text-start"
      >
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-well text-ink">
          <f.icon className="size-[17px]" aria-hidden />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[13px] font-medium">{to ?? f.label}</span>
          <span className="truncate text-xs text-ink-2">{subject ?? body}</span>
        </span>
        <span className="num shrink-0 self-start pt-0.5 text-xs text-ink-3">
          {ago(a.createdAt)}
        </span>
      </button>
      {/* Unfolds by measured height (grid rows 0fr → 1fr), not a fixed max-height. */}
      <div
        className={cn(
          'grid transition-[grid-template-rows,opacity] duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
          open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
        )}
      >
        {/* Closed: out of the tab order and unclickable, not just invisible. */}
        <div className="min-h-0 overflow-hidden" inert={!open}>
          <div className="flex flex-col gap-3 px-3 pt-1 pb-3">
            <div className="rounded-2xl bg-well px-3.5 py-3">
              <p className="flex items-center gap-1.5 text-xs font-medium text-teal-text">
                <SparkleIcon weight="fill" className="size-3" aria-hidden />
                Drafted by Friday
              </p>
              {subject && <p className="mt-1.5 text-[13px] font-medium">{subject}</p>}
              <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{body}</p>
            </div>
            <div className="grid grid-cols-[auto_1fr] gap-2">
              <Button variant="ghost" onClick={() => onDecide('reject')} disabled={!!flash}>
                Not this
              </Button>
              {signed(a) ? (
                <Button nativeButton={false} render={<Link to="/approvals" />}>
                  Review and sign
                </Button>
              ) : (
                <Button
                  variant={flash === 'Approved' ? 'success' : 'default'}
                  onClick={() => onDecide('approve')}
                  disabled={!!flash}
                >
                  {flash === 'Approved' ? (
                    <span className="inline-flex animate-pop items-center gap-1.5">
                      <CheckIcon weight="bold" />
                      Sent
                    </span>
                  ) : flash === 'Rejected' ? (
                    'Rejected'
                  ) : (
                    'Send'
                  )}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}

function Decided({ a }: { a: ApprovalDto }) {
  const f = family(a.toolId);
  const { to } = parts(a);
  const ok = a.state === 'Approved';
  return (
    <div className="flex items-center gap-2.5 rounded-xl px-2 py-1.5 text-xs">
      <f.icon className="size-4 shrink-0 text-ink-3" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-ink-2">{to ?? f.label}</span>
      <span className={cn('shrink-0', ok ? 'text-teal-text' : 'text-ink-3')}>
        {ok ? 'Sent' : a.state}
      </span>
    </div>
  );
}
