import { elapsed, workSummary } from '@friday/api-client';
import type { ActivityItem } from '@friday/contracts';
import {
  ProhibitIcon as Ban,
  CheckIcon as Check,
  CaretRightIcon as ChevronRight,
  HandIcon as Hand,
  HourglassIcon as Hourglass,
  CircleNotchIcon as Loader2,
  type Icon as LucideIcon,
  WrenchIcon as Wrench,
  XIcon as X,
} from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

const STATUS: Record<ActivityItem['status'], { icon: LucideIcon; tone: string; label: string }> = {
  running: { icon: Loader2, tone: 'text-brand', label: 'Running' },
  done: { icon: Check, tone: 'text-success', label: 'Done' },
  error: { icon: X, tone: 'text-destructive', label: 'Failed' },
  waiting: { icon: Hand, tone: 'text-warning', label: 'Waiting for you' },
  background: { icon: Hourglass, tone: 'text-muted-foreground', label: 'In the background' },
  cancelled: { icon: Ban, tone: 'text-muted-foreground', label: 'Stopped' },
};

/** Ticks once a second while `on`, for live timers. */
export function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

function Step({ item, now }: { item: ActivityItem; now: number }) {
  const s = STATUS[item.status];
  const ms = (item.endedAt ? Date.parse(item.endedAt) : now) - Date.parse(item.startedAt);
  return (
    <li className="group/step flex items-start gap-2.5 py-1.5">
      <span
        className={cn('mt-0.5 inline-flex size-4 shrink-0 items-center justify-center', s.tone)}
      >
        <s.icon
          aria-label={s.label}
          className={cn('size-3.5', item.status === 'running' && 'animate-spin')}
        />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="text-[13px] font-medium text-foreground/90">{item.title}</span>
          <span className="font-mono text-[11px] text-muted-foreground/70">{item.toolId}</span>
          {Number.isFinite(ms) && (
            <span className="ms-auto shrink-0 text-[11px] tabular-nums text-muted-foreground">
              {elapsed(ms)}
            </span>
          )}
        </div>
        {item.detail && (
          <div
            dir="auto"
            className="mt-0.5 truncate font-mono text-xs text-muted-foreground"
            title={item.detail}
          >
            {item.detail}
          </div>
        )}
        {item.note && (
          <div
            className={cn(
              'mt-0.5 text-xs',
              item.status === 'error' ? 'text-destructive' : 'text-muted-foreground',
            )}
          >
            {item.note}
          </div>
        )}
      </div>
    </li>
  );
}

/**
 * Friday's steps on a turn. Live: open, with timers. Finished: folded into one line
 * ("Worked for 34s · 3 steps") that opens on click.
 */
export function WorkLog({
  activity,
  live,
  durationMs,
}: {
  activity: readonly ActivityItem[];
  live?: boolean;
  durationMs?: number | undefined;
}) {
  const [open, setOpen] = useState(false);
  const now = useNow(!!live && activity.some((a) => a.status === 'running'));
  if (activity.length === 0) return null;
  const failed = activity.filter((a) => a.status === 'error').length;
  const expanded = live || open;
  return (
    <div className="mb-2">
      {!live && (
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="inline-flex items-center gap-1.5 rounded-md py-0.5 pe-1.5 text-xs text-muted-foreground transition-colors hover:text-foreground"
        >
          <ChevronRight
            aria-hidden
            className={cn('size-3.5 transition-transform', open && 'rotate-90')}
          />
          <Wrench aria-hidden className="size-3" />
          {workSummary(activity, durationMs)}
          {failed > 0 && <span className="text-destructive">· {failed} failed</span>}
        </button>
      )}
      {expanded && (
        <ol
          className={cn('border-s ps-3', live ? 'ms-0.5' : 'ms-[7px] mt-1')}
          aria-label="Friday's steps"
        >
          {activity.map((a) => (
            <Step key={a.id} item={a} now={now} />
          ))}
        </ol>
      )}
    </div>
  );
}
