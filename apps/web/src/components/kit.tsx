import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** Signal colours (DESIGN.md): lime is you, teal is done by Friday, sky is waiting. */
export type Signal = 'lime' | 'teal' | 'sky' | 'ink';

const fill: Record<Signal, string> = {
  lime: 'bg-lime-meter',
  teal: 'bg-teal',
  sky: 'bg-sky',
  ink: 'bg-ink',
};

/** A 6px meter. The fill scales from the left, so a new value glides instead of jumping. */
export function Meter({
  value,
  signal,
  className,
  label,
}: {
  /** 0..1; null draws an empty track. */
  value: number | null;
  signal: Signal;
  className?: string;
  label?: string;
}) {
  const v = value === null ? 0 : Math.max(0, Math.min(1, value));
  return (
    <div
      role="img"
      aria-label={`${label ?? 'Progress'}: ${value === null ? 'no data' : `${Math.round(v * 100)}%`}`}
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-well', className)}
    >
      <div
        className={cn(
          'h-full w-full origin-left rounded-full transition-transform duration-[400ms] ease-(--ease-out)',
          fill[signal],
        )}
        style={{ transform: `scaleX(${v})` }}
      />
    </div>
  );
}

/** "+3 vs yesterday", green up, red down, quiet when equal. */
export function Delta({
  now,
  before,
  unit = 'vs yesterday',
}: {
  now: number;
  before: number;
  unit?: string;
}) {
  const d = now - before;
  return (
    <span
      className={cn(
        'num inline-flex h-5 shrink-0 items-center rounded-full px-2 text-[10.5px] font-medium tracking-normal',
        d > 0 ? 'bg-up-bg text-up' : d < 0 ? 'bg-down-bg text-down' : 'bg-well text-ink-2',
      )}
    >
      {d > 0 ? `+${d}` : d < 0 ? `${d}` : '±0'} {unit}
    </span>
  );
}

/**
 * A number whose changed digits roll in. Each glyph is keyed by its place and value, so only the
 * digits that changed animate (DESIGN.md: live numbers).
 */
export function Rolling({ value, className }: { value: number | string; className?: string }) {
  const text = typeof value === 'number' ? value.toLocaleString('en-US') : value;
  const chars = [...text];
  return (
    <span className={cn('inline-flex overflow-hidden tracking-[-0.035em]', className)}>
      <span className="sr-only">{text}</span>
      {chars.map((c, i) => (
        <span
          // biome-ignore lint/suspicious/noArrayIndexKey: the place from the right is the identity
          key={`${chars.length - i}:${c}`}
          aria-hidden
          className="inline-block animate-[digit_300ms_var(--ease-out)_both]"
        >
          {c}
        </span>
      ))}
    </span>
  );
}

/** A panel's title row: title and subtitle on the left, pills on the right. */
export function PanelHead({
  title,
  subtitle,
  children,
  className,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('flex items-start justify-between gap-3', className)}>
      <div className="flex min-w-0 flex-col">
        <h2 className="truncate text-[17px] leading-tight font-medium tracking-[-0.01em]">
          {title}
        </h2>
        {subtitle && <p className="truncate text-xs text-ink-2">{subtitle}</p>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-1.5">{children}</div>}
    </header>
  );
}

/** Rotating tints for list rows, keyed by the item so a row keeps its colour as the list moves. */
const TINTS = ['bg-tint-mint', 'bg-tint-lime', 'bg-tint-sky'] as const;
export function tintOf(key: string): string {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TINTS[h % TINTS.length] as string;
}
