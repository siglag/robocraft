import type { OverviewDay, OverviewHour } from '@friday/contracts';
import { useLayoutEffect, useRef, useState } from 'react';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { dateOf } from '@/lib/format';
import { cn } from '@/lib/utils';
import { PanelHead } from '../kit';

type Range = 'day' | 'week';
interface Point {
  label: string;
  span: string;
  done: number;
  sent: number;
  yours: number;
}

const SERIES = [
  { key: 'done', label: 'Done by Friday', stroke: 'var(--teal)', width: 2.5 },
  { key: 'yours', label: 'From you', stroke: 'var(--ink)', width: 1.75 },
  { key: 'sent', label: 'Sent for you', stroke: 'var(--lime-soft)', width: 2 },
] as const;

const PAD = { top: 12, right: 8, bottom: 28, left: 32 };
const HEIGHT = 260;

/**
 * Friday's day (or week) as three lines: what it did, what you said, what it sent. Hatched bands
 * are the stretches Friday worked while you were quiet. Hover or arrow keys show one moment.
 */
export function ActivityChart({ hours, days }: { hours: OverviewHour[]; days: OverviewDay[] }) {
  const [range, setRange] = useState<Range>('day');
  const points: Point[] =
    range === 'day'
      ? hours.map((h) => {
          const at = new Date(h.at);
          const t = at.toLocaleTimeString(undefined, {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          });
          const end = new Date(at.getTime() + 3_600_000).toLocaleTimeString(undefined, {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          });
          return { label: t, span: `${t}–${end}`, done: h.done, sent: h.sent, yours: h.yours };
        })
      : days.slice(-7).map((d) => {
          const at = dateOf(d.date);
          return {
            label: at.toLocaleDateString(undefined, { weekday: 'short' }),
            span: at.toLocaleDateString(undefined, {
              weekday: 'long',
              month: 'short',
              day: 'numeric',
            }),
            done: d.done,
            sent: d.sent,
            yours: d.yours,
          };
        });

  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const [at, setAt] = useState<number | null>(null);

  const max = niceMax(Math.max(1, ...points.flatMap((p) => [p.done, p.sent, p.yours])));
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(max * f));
  const w = Math.max(0, width - PAD.left - PAD.right);
  const h = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (points.length > 1 ? (i / (points.length - 1)) * w : w / 2);
  const y = (v: number) => PAD.top + h - (v / max) * h;
  const step = points.length > 1 ? w / (points.length - 1) : w;

  // Stretches where Friday worked and you didn't write: merge neighbours into bands.
  const bands: [number, number][] = [];
  points.forEach((p, i) => {
    if (p.done > 0 && p.yours === 0) {
      const last = bands.at(-1);
      if (last && last[1] === i - 1) last[1] = i;
      else bands.push([i, i]);
    }
  });

  const total = points.reduce((s, p) => s + p.done, 0);
  const pick = at === null ? null : points[at];
  const prev = at !== null && at > 0 ? points[at - 1] : undefined;
  const labelEvery = range === 'day' ? (width < 520 ? 6 : 4) : 1;

  const move = (clientX: number) => {
    const r = box.current?.getBoundingClientRect();
    if (!r || points.length === 0) return;
    const i = Math.round((clientX - r.left - PAD.left) / (step || 1));
    setAt(Math.max(0, Math.min(points.length - 1, i)));
  };

  return (
    <section className="panel flex min-w-0 flex-col gap-3 p-5 sm:p-6" aria-labelledby="chart-title">
      <PanelHead
        title={<span id="chart-title">{range === 'day' ? "Friday's day" : "Friday's week"}</span>}
        subtitle={`${total} done · ${range === 'day' ? 'last 24 hours' : 'last 7 days'}`}
      >
        <Select
          value={range}
          onValueChange={(v) => v && setRange(v as Range)}
          items={[
            { value: 'day', label: 'Daily' },
            { value: 'week', label: 'Weekly' },
          ]}
        >
          <SelectTrigger size="sm" aria-label="Range">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="day">Daily</SelectItem>
            <SelectItem value="week">Weekly</SelectItem>
          </SelectContent>
        </Select>
      </PanelHead>

      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-2">
        {SERIES.map((s) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span
              className="h-0.5 w-3.5 rounded-full"
              style={{ background: s.stroke }}
              aria-hidden
            />
            {s.label}
          </li>
        ))}
        <li className="flex items-center gap-1.5">
          <span className="hatch h-2.5 w-3.5 rounded-[3px]" aria-hidden />
          Friday on its own
        </li>
      </ul>

      <div
        ref={box}
        role="slider"
        tabIndex={0}
        aria-valuemin={0}
        aria-valuemax={Math.max(0, points.length - 1)}
        aria-valuenow={at ?? points.length - 1}
        aria-valuetext={(() => {
          const p = points[at ?? points.length - 1];
          return p ? `${p.span}: ${p.done} done, ${p.sent} sent, ${p.yours} from you` : 'No data';
        })()}
        aria-label={`${range === 'day' ? 'Last 24 hours' : 'Last 7 days'}: ${total} things done. Use the arrow keys to read each moment.`}
        className="relative -mx-1 touch-pan-y rounded-2xl outline-offset-4 select-none"
        style={{ height: HEIGHT }}
        onPointerMove={(e) => move(e.clientX)}
        onPointerDown={(e) => move(e.clientX)}
        onPointerLeave={() => setAt(null)}
        onBlur={() => setAt(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            const d = e.key === 'ArrowRight' ? 1 : -1;
            setAt((a) =>
              Math.max(
                0,
                Math.min(points.length - 1, (a ?? points.length - 1) + (a === null ? 0 : d)),
              ),
            );
          }
          if (e.key === 'Escape') setAt(null);
        }}
      >
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            className="absolute inset-0 overflow-visible"
            aria-hidden
          >
            <defs>
              <pattern
                id="hatch"
                width="6"
                height="6"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(-45)"
              >
                <line x1="0" y1="0" x2="0" y2="6" stroke="rgb(30 30 20 / 12%)" strokeWidth="1" />
              </pattern>
            </defs>
            {bands.map(([a, b]) => (
              <rect
                key={`${a}-${b}`}
                x={x(a) - step / 2}
                y={PAD.top}
                width={(b - a + 1) * step}
                height={h}
                fill="url(#hatch)"
              />
            ))}
            {ticks.map((t) => (
              <g key={t}>
                <line
                  x1={PAD.left}
                  x2={width - PAD.right}
                  y1={y(t)}
                  y2={y(t)}
                  stroke="rgb(30 30 20 / 9%)"
                  strokeDasharray="3 5"
                />
                <text x={0} y={y(t)} dy="0.32em" className="fill-ink-3 text-[11px] tabular-nums">
                  {String(t).padStart(2, '0')}
                </text>
              </g>
            ))}
            {points.map((p, i) =>
              i % labelEvery === 0 || points.length <= 8 ? (
                <text
                  key={p.span}
                  x={x(i)}
                  y={HEIGHT - 6}
                  textAnchor={i === 0 ? 'start' : i === points.length - 1 ? 'end' : 'middle'}
                  className="fill-ink-3 text-[11px] tabular-nums"
                >
                  {p.label}
                </text>
              ) : null,
            )}
            {[...SERIES].reverse().map((s) => (
              <path
                key={s.key}
                d={smooth(points.map((p, i) => [x(i), y(p[s.key])]))}
                fill="none"
                stroke={s.stroke}
                strokeWidth={s.width}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
            {pick && at !== null && (
              <g>
                <line
                  x1={x(at)}
                  x2={x(at)}
                  y1={PAD.top}
                  y2={PAD.top + h}
                  stroke="var(--teal)"
                  strokeWidth="2"
                />
                <circle
                  cx={x(at)}
                  cy={y(pick.done)}
                  r="5"
                  fill="var(--teal)"
                  stroke="white"
                  strokeWidth="2"
                />
              </g>
            )}
          </svg>
        )}
        {pick && at !== null && (
          <div
            className={cn(
              'raised pointer-events-none absolute top-6 w-48 animate-[pop_120ms_var(--ease-out)_both] p-3.5',
            )}
            style={
              x(at) > width / 2
                ? { right: width - x(at) + 14, transformOrigin: 'right top' }
                : { left: x(at) + 14, transformOrigin: 'left top' }
            }
          >
            <p className="num text-[26px] leading-none">
              {prev && prev.done > 0
                ? `${pick.done >= prev.done ? '+' : ''}${(((pick.done - prev.done) / prev.done) * 100).toFixed(0)}%`
                : pick.done}
            </p>
            <p className="mt-1.5 text-xs text-ink-2">
              {pick.done} done · {pick.sent} sent · {pick.yours} from you
            </p>
            <p className="mt-0.5 text-[11px] text-ink-3">{pick.span}</p>
          </div>
        )}
      </div>
    </section>
  );
}

function useWidth(ref: React.RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

/** A round ceiling for the axis: 1, 2, 4, 5, 8, 10, 20, 40, 50… */
function niceMax(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 4, 5, 8, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

/** Monotone cubic curve through the points (Fritsch–Carlson): smooth, never overshoots zero. */
function smooth(pts: [number, number][]): string {
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const n = xs.length;
  if (n === 0) return '';
  const at = (a: number[], i: number) => a[i] ?? 0;
  if (n === 1) return `M${at(xs, 0)},${at(ys, 0)}`;
  const dx: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(at(xs, i + 1) - at(xs, i));
    m.push((at(ys, i + 1) - at(ys, i)) / (at(dx, i) || 1));
  }
  const t: number[] = [at(m, 0)];
  for (let i = 1; i < n - 1; i++) {
    const a = at(m, i - 1);
    const b = at(m, i);
    const d0 = at(dx, i - 1);
    const d1 = at(dx, i);
    t.push(a * b <= 0 ? 0 : (3 * (d0 + d1)) / ((2 * d1 + d0) / a + (d1 + 2 * d0) / b));
  }
  t.push(at(m, n - 2));
  let d = `M${at(xs, 0)},${at(ys, 0)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = at(dx, i) / 3;
    d += ` C${at(xs, i) + h},${at(ys, i) + h * at(t, i)} ${at(xs, i + 1) - h},${at(ys, i + 1) - h * at(t, i + 1)} ${at(xs, i + 1)},${at(ys, i + 1)}`;
  }
  return d;
}
