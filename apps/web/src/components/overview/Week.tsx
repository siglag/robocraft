import type { OverviewDto } from '@friday/contracts';
import { ArrowUpRightIcon as Open } from '@phosphor-icons/react';
import { Link } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { family } from '@/lib/format';
import { Meter, PanelHead, Rolling, type Signal } from '../kit';

const SIGNALS: Signal[] = ['teal', 'lime', 'sky'];

/** The last 7 days in three numbers, and the kinds of work that took the most steps. */
export function Week({ o }: { o: OverviewDto }) {
  const week = o.days.slice(-7);
  const done = week.reduce((s, d) => s + d.done, 0);
  const sent = week.reduce((s, d) => s + d.sent, 0);
  const top = o.work.slice(0, 3);
  const most = Math.max(1, ...top.map((w) => w.count));

  return (
    <section className="panel flex min-w-0 flex-col gap-5 p-5 sm:p-6" aria-labelledby="week-title">
      <PanelHead
        title={<span id="week-title">This week</span>}
        subtitle={`${o.work.length} ${o.work.length === 1 ? 'kind' : 'kinds'} of work · last 7 days`}
      >
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Open chat"
          title="Open chat"
          className="bg-white text-ink shadow-raised hover:bg-raised"
          nativeButton={false}
          render={<Link to="/chat" />}
        >
          <Open />
        </Button>
      </PanelHead>

      <dl className="flex flex-wrap items-end gap-x-10 gap-y-4">
        <div className="flex flex-col gap-1.5">
          <dd className="flex items-baseline gap-1">
            <Rolling value={done} className="text-[52px] leading-none font-normal" />
            <span className="text-xl text-ink-2">done</span>
          </dd>
          <dt className="text-xs text-ink-2">Steps Friday finished</dt>
        </div>
        <div className="flex flex-col gap-1.5">
          <dd>
            <Rolling value={sent} className="text-[28px] leading-none" />
          </dd>
          <dt className="text-xs text-ink-2">Messages sent for you</dt>
        </div>
        <div className="flex flex-col gap-1.5">
          <dd>
            <Rolling value={o.decided} className="text-[28px] leading-none" />
          </dd>
          <dt className="text-xs text-ink-2">Approvals you answered</dt>
        </div>
      </dl>

      {top.length > 0 ? (
        <ul className="grid gap-4 rounded-[20px] bg-white p-4 shadow-raised sm:grid-cols-3">
          {top.map((w, i) => (
            <li key={w.family} className="flex min-w-0 flex-col gap-1">
              <span className="truncate text-sm font-medium">{family(w.family).label}</span>
              <span className="text-xs text-ink-2">
                {w.count} {w.count === 1 ? 'step' : 'steps'}
              </span>
              <div className="mt-2 flex items-center gap-1.5">
                <Meter value={w.count / most} signal={SIGNALS[i] ?? 'teal'} className="flex-1" />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-[20px] bg-white/70 p-4 text-[13px] text-ink-2">
          When Friday works for you, the kinds of work it did this week show here.
        </p>
      )}
    </section>
  );
}
