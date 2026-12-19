import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { ActivityChart } from '@/components/overview/ActivityChart';
import { Calendar } from '@/components/overview/Calendar';
import { Picker, usePicker } from '@/prototypes/Picker';
import { useSampleQueue } from '@/prototypes/queue/data';
import { Ledger } from '@/prototypes/queue/Ledger';
import { Notched } from '@/prototypes/queue/Notched';
import { Thread } from '@/prototypes/queue/Thread';
import { overviewQuery } from '../overview';

/**
 * Prototype: three shapes for the "Waiting on you" cards, flipped with the picker at the bottom
 * (1–3 or ←/→, R replays). Sample data only; nothing here is sent. Delete once one is chosen.
 */
export const Route = createFileRoute('/_app/prototypes/queue')({ component: Prototype });

const VARIANTS = [
  { name: 'Ledger', Component: Ledger },
  { name: 'Thread', Component: Thread },
  { name: 'Notched', Component: Notched },
];

function Prototype() {
  const p = usePicker(VARIANTS.length);
  const o = useQuery(overviewQuery).data;
  const V = VARIANTS[p.current] ?? VARIANTS[0];
  return (
    <>
      {/* The same frame as the overview, so each variant is judged beside its real neighbours. */}
      <div className="grid gap-6 pb-20 lg:grid-cols-[minmax(260px,300px)_minmax(0,1fr)] lg:items-start">
        <aside className="flex flex-col">
          {V && <Variant key={p.mount} Component={V.Component} />}
        </aside>
        <div className="flex min-w-0 flex-col gap-4">
          {o && (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
              <Calendar days={o.days} today={o.today} />
              <ActivityChart hours={o.hours} days={o.days} />
            </div>
          )}
        </div>
      </div>
      <Picker
        names={VARIANTS.map((v) => v.name)}
        current={p.current}
        onSelect={p.select}
        onReplay={p.replay}
      />
    </>
  );
}

function Variant({ Component }: { Component: (typeof VARIANTS)[number]['Component'] }) {
  const q = useSampleQueue();
  return <Component q={q} />;
}
