import type { OverviewDto } from '@friday/contracts';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Delta, Meter, Rolling, type Signal } from '@/components/kit';
import { ActivityChart } from '@/components/overview/ActivityChart';
import { Calendar } from '@/components/overview/Calendar';
import { allApprovalsQuery, Queue } from '@/components/overview/Queue';
import { Routines, routinesQuery } from '@/components/overview/Routines';
import { Week } from '@/components/overview/Week';
import { api } from '@/lib/api';
import { pct } from '@/lib/format';

export const overviewQuery = queryOptions({
  queryKey: ['overview'],
  queryFn: api.overview,
  // Live: server events refresh it at once; this catches anything they don't cover.
  refetchInterval: 30_000,
});

export const Route = createFileRoute('/_app/overview')({
  // Start every request with the route (and on hover over the nav link), not after the first render.
  loader: ({ context: { queryClient } }) => {
    void queryClient.prefetchQuery(allApprovalsQuery);
    void queryClient.prefetchQuery(routinesQuery);
    return queryClient.ensureQueryData(overviewQuery);
  },
  pendingComponent: OverviewSkeleton,
  component: Overview,
});

function Overview() {
  const o = useQuery(overviewQuery).data;
  if (!o) return <OverviewSkeleton />;
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(260px,300px)_minmax(0,1fr)] lg:items-start">
      <aside className="flex flex-col lg:sticky lg:top-28 lg:max-h-[calc(100dvh-8rem)]">
        <Queue />
      </aside>
      <div className="flex min-w-0 flex-col gap-4">
        <Stats o={o} />
        <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <Calendar days={o.days} today={o.today} />
          <ActivityChart hours={o.hours} days={o.days} />
        </div>
        <div className="grid gap-4 xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <Week o={o} />
          <Routines />
        </div>
      </div>
    </div>
  );
}

function Stats({ o }: { o: OverviewDto }) {
  return (
    <div className="grid gap-x-8 gap-y-6 px-1 pt-1 pb-2 sm:grid-cols-3">
      <Stat
        value={o.done.today}
        before={o.done.yesterday}
        label="Done today"
        meterLabel="Worked first time"
        rate={o.done.successRate}
        signal="lime"
      />
      <Stat
        value={o.sent.today}
        before={o.sent.yesterday}
        label="Messages sent"
        meterLabel="Approved by you"
        rate={o.sent.approvedRate}
        signal="teal"
      />
      <Stat
        value={o.clients.total}
        before={o.clients.total}
        delta={{ now: o.clients.today, before: o.clients.yesterday, unit: 'new vs yesterday' }}
        label="Clients"
        meterLabel="In touch this week"
        rate={o.clients.contactedRate}
        signal="sky"
      />
    </div>
  );
}

function Stat({
  value,
  before,
  delta,
  label,
  meterLabel,
  rate,
  signal,
}: {
  value: number;
  before: number;
  delta?: { now: number; before: number; unit: string };
  label: string;
  meterLabel: string;
  rate: number | null;
  signal: Signal;
}) {
  return (
    <section className="flex min-w-0 flex-col gap-3" aria-label={label}>
      <div className="flex items-start justify-between gap-2 border-b border-hairline pb-3">
        <p className="flex min-w-0 items-baseline gap-2.5">
          <Rolling value={value} className="text-[46px] leading-none font-normal" />
          <span className="truncate text-[13px] text-ink-2">{label}</span>
        </p>
        <span className="mt-1">
          {delta ? <Delta {...delta} /> : <Delta now={value} before={before} />}
        </span>
      </div>
      <div className="flex items-center justify-between text-[13px]">
        <span className="text-ink-2">{meterLabel}</span>
        <span className="num">{pct(rate)}</span>
      </div>
      <Meter value={rate} signal={signal} label={meterLabel} />
    </section>
  );
}

function OverviewSkeleton() {
  return (
    <div className="grid animate-pulse gap-6 lg:grid-cols-[minmax(260px,300px)_minmax(0,1fr)]">
      <div className="flex flex-col gap-3">
        <div className="h-6 w-40 rounded-full bg-well" />
        <div className="h-11 rounded-full bg-well" />
        <div className="h-56 rounded-[22px] bg-well" />
        <div className="h-32 rounded-[22px] bg-well" />
      </div>
      <div className="flex flex-col gap-4">
        <div className="h-28 rounded-[28px] bg-well" />
        <div className="grid gap-4 xl:grid-cols-[5fr_7fr]">
          <div className="h-96 rounded-[28px] bg-well" />
          <div className="h-96 rounded-[28px] bg-well" />
        </div>
      </div>
    </div>
  );
}
