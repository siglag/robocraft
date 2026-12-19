import type { ApprovalDto } from '@friday/contracts';
import { ArrowUpRightIcon, CheckIcon, XIcon } from '@phosphor-icons/react';
import { Link } from '@tanstack/react-router';
import { startTransition, useState, ViewTransition } from 'react';
import { tintOf } from '@/components/kit';
import { ago, family } from '@/lib/format';
import { cn } from '@/lib/utils';
import { parts, type Queue, signed } from './data';

/**
 * Notched — axis: shape and personality. Tinted tiles with a round cut-out in the top-right
 * corner, and the yes button nested in it: the action is part of the card's silhouette. Big age
 * number, two lines of the draft; tap the tile to read all of it.
 */
export function Notched({ q }: { q: Queue }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-[19px] font-medium tracking-[-0.01em]">Waiting on you</h2>
      <ol className="flex flex-col gap-2.5">
        {q.waiting.length === 0 && (
          <li className="rounded-[26px] bg-raised/70 px-5 py-6 text-[13px] text-ink-2">
            Nothing waiting.
          </li>
        )}
        {q.waiting.map((a, i) => (
          <ViewTransition key={a.id} exit="queue-exit">
            <li className="animate-rise" style={{ animationDelay: `${i * 45}ms` }}>
              <Tile
                a={a}
                open={open === a.id}
                flash={q.flash[a.id]}
                onToggle={() => startTransition(() => setOpen(open === a.id ? null : a.id))}
                onDecide={(d) => q.decide(a.id, d)}
              />
            </li>
          </ViewTransition>
        ))}
      </ol>
      {q.done.length > 0 && (
        <ol className="flex flex-col gap-1.5">
          {q.done.map((a) => (
            <ViewTransition key={a.id} enter="queue-enter">
              <li>
                <DoneRow a={a} />
              </li>
            </ViewTransition>
          ))}
        </ol>
      )}
    </section>
  );
}

/*
 * The cut-out: a circle of radius 27px centred 24px in from the top-right corner, masked out of
 * the tile. The 44px button sits in it with a 5px ring of background around it.
 */
const NOTCH =
  '[mask-image:radial-gradient(circle_27px_at_calc(100%-24px)_24px,transparent_26.5px,#000_27px)]';

function Tile({
  a,
  open,
  flash,
  onToggle,
  onDecide,
}: {
  a: ApprovalDto;
  open: boolean;
  flash: 'Approved' | 'Rejected' | undefined;
  onToggle: () => void;
  onDecide: (d: 'approve' | 'reject') => void;
}) {
  const f = family(a.toolId);
  const { to, subject, body } = parts(a);
  const approved = flash === 'Approved';
  return (
    <article className="relative">
      <div
        className={cn(
          'flex flex-col gap-3 rounded-[26px] p-4 pe-5 transition-colors duration-200',
          NOTCH,
          approved ? 'bg-teal-soft' : tintOf(a.id),
        )}
      >
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          className="flex flex-col gap-3 text-start"
        >
          <span className="flex items-center gap-2.5 pe-12">
            <span className="flex size-9 items-center justify-center rounded-full bg-white/80 text-ink">
              <f.icon className="size-[17px]" aria-hidden />
            </span>
            <span className="min-w-0 truncate text-sm font-medium">{to ?? f.label}</span>
          </span>
          <span className="flex items-end justify-between gap-3">
            <span
              className={cn(
                'min-w-0 text-[13px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]',
                !open && 'line-clamp-2',
              )}
            >
              {subject && <span className="block font-medium text-ink">{subject}</span>}
              {body}
            </span>
            {a.amount !== null ? (
              <span className="num shrink-0 text-[26px] leading-none">
                {a.amount.toFixed(0)}
                <span className="ms-1 text-xs text-ink-2">{a.currency}</span>
              </span>
            ) : (
              <span className="num shrink-0 text-[26px] leading-none">{ago(a.createdAt)}</span>
            )}
          </span>
        </button>
        <div
          className={cn(
            'grid transition-[grid-template-rows,opacity] duration-[220ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
            open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0',
          )}
        >
          {/* Closed: out of the tab order and unclickable, not just invisible. */}
          <div className="min-h-0 overflow-hidden" inert={!open}>
            <button
              type="button"
              onClick={() => onDecide('reject')}
              disabled={!!flash}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white/70 px-3 text-xs text-ink-2 transition-colors duration-150 hover:bg-white hover:text-ink"
            >
              <XIcon className="size-3.5" aria-hidden />
              Not this one
            </button>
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
          <ArrowUpRightIcon className="size-[18px]" />
        </Link>
      ) : (
        <button
          type="button"
          aria-label={approved ? 'Sent' : 'Approve and send'}
          title="Approve and send"
          onClick={() => onDecide('approve')}
          disabled={!!flash}
          className={cn(
            'absolute top-[2px] right-[2px] flex size-11 items-center justify-center rounded-full transition-[background-color,transform] duration-200 active:scale-[0.94]',
            approved ? 'bg-teal text-on-signal' : 'bg-ink text-white',
          )}
        >
          <CheckIcon
            weight="bold"
            className={cn('size-[18px]', approved && 'animate-pop')}
            key={approved ? 'done' : 'idle'}
          />
        </button>
      )}
    </article>
  );
}

function DoneRow({ a }: { a: ApprovalDto }) {
  const f = family(a.toolId);
  const { to } = parts(a);
  const ok = a.state === 'Approved';
  return (
    <div className="flex items-center gap-3 rounded-[20px] bg-raised/70 px-3 py-2.5">
      <f.icon className="size-4 text-ink-3" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-[13px] text-ink-2">{to ?? f.label}</span>
      <span
        className={cn(
          'inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-[11px] font-medium',
          ok ? 'bg-teal text-on-signal' : 'bg-well text-ink-2',
        )}
      >
        {ok && <CheckIcon weight="bold" className="size-3" aria-hidden />}
        {ok ? 'Sent' : a.state}
      </span>
    </div>
  );
}
