import type { ApprovalDto } from '@friday/contracts';
import { CheckIcon } from '@phosphor-icons/react';
import { Link } from '@tanstack/react-router';
import { ViewTransition } from 'react';
import { Button } from '@/components/ui/button';
import { ago, family } from '@/lib/format';
import { cn } from '@/lib/utils';
import { parts, type Queue, signed } from './data';

/**
 * Thread — axis: content first, every card decidable. Each card is shaped like what it will send:
 * the draft is a message bubble addressed to its person, with both buttons under it. No expand
 * step: you read it and decide in place.
 */
export function Thread({ q }: { q: Queue }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-[19px] font-medium tracking-[-0.01em]">Waiting on you</h2>
      <ol className="flex flex-col gap-3">
        {q.waiting.length === 0 && (
          <li className="rounded-[24px] bg-raised/70 px-5 py-6 text-[13px] text-ink-2">
            Nothing waiting.
          </li>
        )}
        {q.waiting.map((a, i) => (
          <ViewTransition key={a.id} exit="queue-exit">
            <li className="animate-rise" style={{ animationDelay: `${i * 50}ms` }}>
              <Card a={a} flash={q.flash[a.id]} onDecide={(d) => q.decide(a.id, d)} />
            </li>
          </ViewTransition>
        ))}
      </ol>
      {q.done.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {q.done.map((a) => (
            <ViewTransition key={a.id} enter="queue-enter">
              <DoneChip a={a} />
            </ViewTransition>
          ))}
        </div>
      )}
    </section>
  );
}

/** The bubble's colour says the channel: chat apps tinted, email plain paper. */
function bubbleTone(toolId: string) {
  const k = toolId.split('.')[0];
  if (k === 'whatsapp') return 'bg-tint-mint';
  if (k === 'discord') return 'bg-tint-sky';
  return 'bg-white shadow-[inset_0_0_0_1px_var(--hairline)]';
}

function Card({
  a,
  flash,
  onDecide,
}: {
  a: ApprovalDto;
  flash: 'Approved' | 'Rejected' | undefined;
  onDecide: (d: 'approve' | 'reject') => void;
}) {
  const f = family(a.toolId);
  const { to, subject, body } = parts(a);
  const money = a.amount !== null;
  return (
    <article className="raised flex flex-col gap-3 rounded-[24px] p-3.5">
      <header className="flex items-center gap-2.5 px-0.5">
        <span className="flex size-8 items-center justify-center rounded-full bg-ink text-white">
          <f.icon className="size-4" aria-hidden />
        </span>
        <p className="min-w-0 flex-1 truncate text-[13px]">
          <span className="text-ink-2">To </span>
          <span className="font-medium">{to ?? f.label}</span>
        </p>
        <span className="num shrink-0 text-xs text-ink-3">{ago(a.createdAt)}</span>
      </header>

      {money ? (
        <div className="rounded-[18px] bg-tint-lime px-4 py-3.5">
          <p className="num text-[28px] leading-none">
            {a.amount?.toFixed(2)}
            <span className="ms-1.5 text-sm text-ink-2">{a.currency}</span>
          </p>
          <p className="mt-2 text-[13px] leading-relaxed text-ink-2">{body}</p>
        </div>
      ) : (
        <div
          className={cn(
            'ms-6 rounded-[18px] rounded-tr-[6px] px-3.5 py-3 text-[13px] leading-relaxed',
            bubbleTone(a.toolId),
          )}
        >
          {subject && <p className="mb-1 font-medium">{subject}</p>}
          <p className="line-clamp-5 text-ink [overflow-wrap:anywhere]">{body}</p>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Button variant="outline" onClick={() => onDecide('reject')} disabled={!!flash}>
          Not now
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
    </article>
  );
}

function DoneChip({ a }: { a: ApprovalDto }) {
  const { to } = parts(a);
  const f = family(a.toolId);
  const ok = a.state === 'Approved';
  return (
    <span
      className={cn(
        'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs',
        ok ? 'bg-teal-soft text-ink' : 'bg-well text-ink-2',
      )}
    >
      {ok && <CheckIcon weight="bold" className="size-3" aria-hidden />}
      {ok ? 'Sent to' : `${a.state}:`} {to?.split(' ')[0] ?? f.label}
    </span>
  );
}
