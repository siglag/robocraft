import type { OverviewDay } from '@friday/contracts';
import { ChecksIcon as Checks, XIcon as X } from '@phosphor-icons/react';
import { useState } from 'react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { dateOf, keyOf } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Meter, PanelHead } from '../kit';

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/**
 * The month at a glance: a double check on every day Friday worked, today in black. A day opens
 * a small card with what happened (DESIGN.md: calendar day).
 */
export function Calendar({ days, today }: { days: OverviewDay[]; today: string }) {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const months = [...new Set(days.map((d) => d.date.slice(0, 7)))].reverse();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [selected, setSelected] = useState<string | null>(null);

  const first = dateOf(`${month}-01`);
  const lead = (first.getDay() + 6) % 7; // Monday first
  const length = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const cells = Array.from({ length: length }, (_, i) =>
    keyOf(new Date(first.getFullYear(), first.getMonth(), i + 1, 12)),
  );
  const monthName = (m: string) =>
    dateOf(`${m}-01`).toLocaleDateString(undefined, { month: 'long' });
  const worked = cells.filter((c) => {
    const d = byDate.get(c);
    return d && d.done + d.sent + d.yours > 0;
  }).length;

  return (
    <section className="panel flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="calendar-title">
      <PanelHead
        title={<span id="calendar-title">Activity</span>}
        subtitle={`${worked} working ${worked === 1 ? 'day' : 'days'} · ${first.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })}`}
      >
        <Select
          value={month}
          onValueChange={(v) => v && setMonth(v)}
          items={months.map((m) => ({ value: m, label: monthName(m) }))}
        >
          <SelectTrigger size="sm" aria-label="Month">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {months.map((m) => (
              <SelectItem key={m} value={m}>
                {monthName(m)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </PanelHead>

      <div className="grid grid-cols-7 gap-y-2.5 text-center">
        {WEEKDAYS.map((w) => (
          <span key={w} className="pb-1 text-xs text-ink-2" aria-hidden>
            {w}
          </span>
        ))}
        {Array.from({ length: lead }, (_, i) => `lead-${i}`).map((k) => (
          <span
            key={k}
            aria-hidden
            className="mx-auto size-9 rounded-full border border-dashed border-ink/15"
          />
        ))}
        {cells.map((date) => {
          const d = byDate.get(date);
          const isToday = date === today;
          const future = date > today;
          const active = !!d && d.done + d.sent + d.yours + d.failed > 0;
          const label = dateOf(date).toLocaleDateString(undefined, {
            weekday: 'short',
            month: 'short',
            day: 'numeric',
          });
          const face = (
            <span
              className={cn(
                'mx-auto flex size-9 items-center justify-center rounded-full text-[13px] transition-[background-color,color,box-shadow] duration-150',
                isToday
                  ? 'bg-ink font-medium text-white'
                  : selected === date
                    ? 'bg-lime font-medium text-on-signal'
                    : active
                      ? 'bg-white text-ink shadow-raised'
                      : future
                        ? 'text-ink-2'
                        : 'border border-dashed border-ink/15 text-ink-3',
              )}
            >
              {active && !isToday && selected !== date ? (
                <Checks className="size-4" aria-hidden />
              ) : (
                Number(date.slice(8))
              )}
            </span>
          );
          if (!d || future)
            return (
              <span key={date} aria-hidden>
                {face}
              </span>
            );
          return (
            <Popover
              key={date}
              open={selected === date}
              onOpenChange={(open) => setSelected(open ? date : null)}
            >
              <PopoverTrigger
                aria-label={`${label}: ${d.done} done`}
                className="rounded-full outline-offset-2"
              >
                {face}
              </PopoverTrigger>
              <DayCard day={d} label={label} onClose={() => setSelected(null)} />
            </Popover>
          );
        })}
      </div>
    </section>
  );
}

function DayCard({
  day,
  label,
  onClose,
}: {
  day: OverviewDay;
  label: string;
  onClose: () => void;
}) {
  const steps = day.done + day.failed;
  return (
    <PopoverContent side="top" sideOffset={8} className="w-64 gap-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-ink-2">{label}</p>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="-me-1 flex size-6 items-center justify-center rounded-full text-ink-2 hover:bg-well hover:text-ink"
        >
          <X className="size-3.5" />
        </button>
      </div>
      <p className="text-[15px]">
        <span className="num text-xl">{day.done}</span>
        <span className="text-ink-2">/ {steps} steps done</span>
      </p>
      <Meter value={steps ? day.done / steps : null} signal="teal" label="Done" />
      <ul className="flex flex-col gap-1.5 text-[13px]">
        <DayRow dot="bg-teal" label="Messages sent" value={day.sent} />
        <DayRow dot="bg-lime" label="Your messages" value={day.yours} />
        {day.failed > 0 && <DayRow dot="bg-down" label="Didn't work" value={day.failed} />}
      </ul>
    </PopoverContent>
  );
}

function DayRow({ dot, label, value }: { dot: string; label: string; value: number }) {
  return (
    <li className="flex items-center justify-between rounded-xl bg-panel px-3 py-2">
      <span className="flex items-center gap-2 text-ink-2">
        <span className={cn('size-1.5 rounded-full', dot)} aria-hidden />
        {label}
      </span>
      <span className="num">{value}</span>
    </li>
  );
}
