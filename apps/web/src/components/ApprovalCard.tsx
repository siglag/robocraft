import type { ApprovalDto } from '@friday/contracts';
import {
  CaretDownIcon as CaretDown,
  CheckIcon as Check,
  ClockIcon as Clock,
  XIcon as X,
} from '@phosphor-icons/react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { HoldButton } from './HoldButton';

const tierLabel: Record<string, string> = {
  T0_READ: 'Read only',
  T1_REVERSIBLE: 'Can be undone',
  T1_MESSAGE: 'Speaks for you',
  T2_FINANCIAL: 'Money',
  T3_LEGAL_IRREVERSIBLE: "Can't be undone",
};

const stateLabel: Record<string, string> = {
  Pending: 'Waiting for you',
  Notified: 'Waiting for you',
  Ringing: 'Calling you',
  Confirming: 'Confirm on screen',
  Approved: 'Approved',
  Rejected: 'Rejected',
  Expired: 'Expired',
};

export function money(amount: number | null, currency: string | null): string | null {
  if (amount === null) return null;
  return `${amount.toLocaleString(undefined, { maximumFractionDigits: 3 })} ${currency ?? ''}`.trim();
}

/** Money and anything irreversible is signed with a hold, not a tap. */
const needsSignature = (a: ApprovalDto) =>
  a.riskTier === 'T2_FINANCIAL' || a.riskTier === 'T3_LEGAL_IRREVERSIBLE';

export function ApprovalCard({
  approval,
  busy,
  onDecide,
  onConfirm,
}: {
  approval: ApprovalDto;
  busy?: boolean;
  onDecide?: (d: 'approve' | 'reject') => void;
  onConfirm?: (d: 'approve' | 'reject') => void;
}) {
  const open = !['Approved', 'Rejected', 'Expired'].includes(approval.state);
  const [expanded, setExpanded] = useState(false);
  const details = approval.details ?? [];
  const confirming = approval.state === 'Confirming';
  const amount = money(approval.amount, approval.currency);
  const decide = confirming ? onConfirm : onDecide;
  const signed = confirming || needsSignature(approval);

  const when = new Date(open ? approval.expiresAt : approval.createdAt).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  return (
    <article
      data-testid="approval"
      className={cn('panel relative animate-rise p-5 sm:p-6', !open && 'text-ink-2')}
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span
          className={cn(
            'inline-flex items-center gap-1.5 font-medium',
            approval.state === 'Approved'
              ? 'text-up'
              : approval.state === 'Rejected'
                ? 'text-down'
                : open
                  ? 'text-on-signal [&>span:first-child]:bg-sky'
                  : 'text-ink-2',
          )}
        >
          {approval.state === 'Approved' ? (
            <Check aria-hidden className="size-3.5" />
          ) : approval.state === 'Rejected' ? (
            <X aria-hidden className="size-3.5" />
          ) : (
            <span aria-hidden className="size-2 rounded-full bg-current" />
          )}
          {stateLabel[approval.state] ?? approval.state}
          <span className="sr-only"> ({approval.state})</span>
        </span>
        <span className="text-muted-foreground">
          · {tierLabel[approval.riskTier] ?? approval.riskTier}
        </span>
        <span className="ms-auto inline-flex items-center gap-1 text-muted-foreground">
          <Clock className="size-3.5" aria-hidden />
          {open ? `until ${when}` : when}
        </span>
      </div>

      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="group mt-3 flex w-full items-start gap-2 rounded-md text-start outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span
          className="flex-1 text-[17px] leading-snug font-medium tracking-[-0.01em] text-balance"
          dir="auto"
        >
          {approval.summary}
        </span>
        {details.length > 0 && (
          <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 text-xs text-muted-foreground group-hover:text-foreground">
            {/* Both words in one cell: the toggle keeps the width of the longer one. */}
            <span className="inline-grid text-end *:col-start-1 *:row-start-1">
              <span className={cn(!expanded && 'invisible')}>Less</span>
              <span className={cn(expanded && 'invisible')}>Details</span>
            </span>
            <CaretDown
              aria-hidden
              className={cn('size-3.5 transition-transform', expanded && 'rotate-180')}
            />
          </span>
        )}
      </button>
      {expanded && details.length > 0 && (
        <dl className="mt-4 rounded-[18px] bg-white px-4 shadow-raised">
          {details.map((d) => (
            <div
              key={d.label}
              className="grid gap-1 border-b border-hairline py-3 last:border-b-0 sm:grid-cols-[8rem_1fr] sm:gap-4"
            >
              <dt className="text-xs font-medium text-muted-foreground">{d.label}</dt>
              <dd className="text-sm break-words whitespace-pre-wrap" dir="auto">
                {d.value}
              </dd>
            </div>
          ))}
          {approval.outcome && (
            <div className="grid gap-1 py-3 sm:grid-cols-[8rem_1fr] sm:gap-4">
              <dt className="text-xs font-medium text-muted-foreground">Result</dt>
              <dd
                className={cn(
                  'text-sm break-words whitespace-pre-wrap',
                  approval.outcome.startsWith('Failed') && 'text-destructive',
                )}
              >
                {approval.outcome}
              </dd>
            </div>
          )}
        </dl>
      )}
      {amount && <p className="num mt-2 text-[40px] leading-none">{amount}</p>}
      {confirming && (
        <p className="mt-2 text-sm text-muted-foreground">
          You said yes on the call. Money only moves after you sign here.
        </p>
      )}

      {open && decide && (
        <div className="mt-5 flex flex-wrap gap-2">
          {signed ? (
            <HoldButton
              label={
                confirming ? `Confirm ${amount ?? ''}`.trim() : `Approve ${amount ?? ''}`.trim()
              }
              disabled={busy}
              onConfirm={() => decide('approve')}
            >
              Hold to sign{amount ? ` · ${amount}` : ''}
            </HoldButton>
          ) : (
            <Button size="lg" className="flex-1" disabled={busy} onClick={() => decide('approve')}>
              Approve
            </Button>
          )}
          <Button size="lg" variant="outline" disabled={busy} onClick={() => decide('reject')}>
            {confirming ? 'Cancel' : 'Reject'}
          </Button>
        </div>
      )}
    </article>
  );
}
