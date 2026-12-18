import { elapsed, workSummary } from '@friday/api-client';
import type { ActivityItem } from '@friday/contracts';
import {
  BrainIcon,
  CalendarDotsIcon,
  CameraIcon,
  CaretRightIcon,
  ChatCircleIcon,
  CircleNotchIcon,
  EnvelopeSimpleIcon,
  GlobeIcon,
  HandIcon,
  HourglassIcon,
  type Icon,
  MagnifyingGlassIcon,
  MonitorIcon,
  PackageIcon,
  PaperclipIcon,
  PhoneIcon,
  ProhibitIcon,
  TerminalWindowIcon,
  UsersIcon,
  WrenchIcon,
  XIcon,
} from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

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

const ICONS: [RegExp, Icon][] = [
  [/screenshot|camera/, CameraIcon],
  [/attach/, PaperclipIcon],
  [/^(web|search)|research|lookup/, MagnifyingGlassIcon],
  [/^browser/, GlobeIcon],
  [/^(mail|email|gmail)/, EnvelopeSimpleIcon],
  [/^(whatsapp|discord|chat|message)/, ChatCircleIcon],
  [/^(terminal|shell|claude)/, TerminalWindowIcon],
  [/^desktop/, MonitorIcon],
  [/^(inventory|stock|supplier|order)/, PackageIcon],
  [/^(market|client|lead|competitor)/, UsersIcon],
  [/^(memory|remember)/, BrainIcon],
  [/^(routine|schedule|calendar)/, CalendarDotsIcon],
  [/^(call|phone|ring)/, PhoneIcon],
];

/** The icon for a tool, by its id. */
export const toolIcon = (toolId: string): Icon =>
  ICONS.find(([re]) => re.test(toolId))?.[1] ?? WrenchIcon;

function Step({ item, now }: { item: ActivityItem; now: number }) {
  const [open, setOpen] = useState(false);
  const ToolIcon = toolIcon(item.toolId);
  const running = item.status === 'running';
  const ms = (item.endedAt ? Date.parse(item.endedAt) : now) - Date.parse(item.startedAt);
  const mark =
    item.status === 'error' ? (
      <XIcon aria-label="Failed" weight="bold" className="size-3.5 text-destructive" />
    ) : item.status === 'waiting' ? (
      <HandIcon aria-label="Waiting for you" className="size-3.5 text-warning" />
    ) : item.status === 'background' ? (
      <HourglassIcon aria-label="In the background" className="size-3.5" />
    ) : item.status === 'cancelled' ? (
      <ProhibitIcon aria-label="Stopped" className="size-3.5" />
    ) : running ? (
      <CircleNotchIcon aria-label="Running" className="size-3.5 animate-spin" />
    ) : (
      <ToolIcon aria-hidden className="size-3.5" />
    );
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex min-h-8 w-full items-center gap-2 rounded-md text-start text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="inline-flex size-6 shrink-0 items-center justify-center">{mark}</span>
        <span
          className={cn('min-w-0 flex-1 truncate', running && 'animate-pulse text-foreground')}
          title={item.detail ?? item.title}
        >
          {item.title}
          {item.detail && (
            <span className="ms-2 font-mono text-xs text-faint" dir="auto">
              {item.detail}
            </span>
          )}
        </span>
        {Number.isFinite(ms) && !running && (
          <span className="shrink-0 text-xs text-faint tabular-nums">{elapsed(ms)}</span>
        )}
      </button>
      {open && (
        <div className="mb-2 ms-8 flex flex-col gap-1 rounded-lg bg-bubble px-3 py-2 text-xs">
          <span className="font-mono text-faint">{item.toolId}</span>
          {item.detail && (
            <span className="font-mono break-all whitespace-pre-wrap" dir="auto">
              {item.detail}
            </span>
          )}
          {item.note && (
            <span
              className={item.status === 'error' ? 'text-destructive' : 'text-muted-foreground'}
            >
              {item.note}
            </span>
          )}
        </div>
      )}
    </li>
  );
}

/**
 * Friday's steps on a turn, behind one line: "Working for 12s" while it works (open), "Worked
 * for 1m 05s · 3 steps" after (folded). Each step opens to show what it ran.
 */
export function TurnWork({
  activity,
  live,
  startedAt,
  durationMs,
  status,
}: {
  activity: readonly ActivityItem[];
  live?: boolean;
  startedAt?: string;
  durationMs?: number | undefined;
  /** While live: "Thinking", "Writing", "Searching the web". */
  status?: string;
}) {
  const [open, setOpen] = useState<boolean | null>(null);
  const now = useNow(!!live);
  if (!live && activity.length === 0) return null;
  const expanded = open ?? !!live;
  const failed = activity.filter((a) => a.status === 'error').length;
  const label = live
    ? `Working for ${elapsed(Math.max(0, now - Date.parse(startedAt ?? new Date(now).toISOString())))}`
    : workSummary(activity, durationMs);
  return (
    <div className="mb-3">
      <button
        type="button"
        onClick={() => setOpen(!expanded)}
        aria-expanded={expanded}
        className="flex h-[42px] w-full items-center gap-2 border-b border-border/60 text-start text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
      >
        <CaretRightIcon
          aria-hidden
          weight="bold"
          className={cn('size-3 transition-transform duration-150', expanded && 'rotate-90')}
        />
        <span className={cn('tabular-nums', live && 'text-foreground')}>{label}</span>
        {failed > 0 && <span className="text-destructive">· {failed} failed</span>}
      </button>
      {expanded && (
        <ol className="max-h-64 overflow-y-auto py-1.5" aria-label="Friday's steps">
          {activity.map((a) => (
            <Step key={a.id} item={a} now={now} />
          ))}
          {live && status && (
            <li className="flex min-h-8 items-center gap-2 text-sm">
              <span className="inline-flex size-6 items-center justify-center">
                <span className="size-1.5 animate-pulse rounded-full bg-brand" />
              </span>
              <span className="animate-pulse text-muted-foreground">{status}</span>
            </li>
          )}
        </ol>
      )}
    </div>
  );
}
