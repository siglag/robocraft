import type { RoutineDto } from '@friday/api-client';
import { DotsThreeVerticalIcon as More, ArrowUpRightIcon as Open } from '@phosphor-icons/react';
import { queryOptions, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { startTransition, ViewTransition } from 'react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { api } from '@/lib/api';
import { ago } from '@/lib/format';
import { PanelHead } from '../kit';

export const routinesQuery = queryOptions({ queryKey: ['routines'], queryFn: api.routines });

/**
 * Work Friday does on a schedule, as a small stack: the next one in front, the others peeking
 * out behind it (DESIGN.md: stacked report cards).
 */
export function Routines() {
  const queryClient = useQueryClient();
  const list = useQuery(routinesQuery);
  const remove = useMutation({
    mutationFn: api.removeRoutine,
    onSuccess: () =>
      startTransition(() => {
        void queryClient.invalidateQueries({ queryKey: ['routines'] });
      }),
  });
  const routines = list.data ?? [];
  const [front, ...rest] = routines;
  const behind = rest.slice(0, 2);

  return (
    <section
      className="panel flex min-w-0 flex-col gap-4 overflow-hidden p-5 sm:p-6"
      aria-labelledby="routines-title"
    >
      <PanelHead
        title={<span id="routines-title">Routines</span>}
        subtitle={routines.length ? `${routines.length} on a schedule` : 'Nothing scheduled yet'}
      >
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Ask Friday for a routine"
          title="Ask Friday for a routine"
          className="bg-white text-ink shadow-raised hover:bg-raised"
          nativeButton={false}
          render={<Link to="/chat" />}
        >
          <Open />
        </Button>
      </PanelHead>

      {!front ? (
        <div className="flex flex-1 flex-col justify-center gap-1 rounded-[20px] bg-white/70 p-5">
          <p className="text-sm font-medium">Ask for one in chat</p>
          <p className="text-[13px] text-ink-2">
            “Every morning at 9, check my inbox and tell me what needs me.”
          </p>
        </div>
      ) : (
        <div className="relative flex flex-1 flex-col justify-center pt-12 pb-10">
          {behind.map((r, i) => (
            <Peek key={r.id} r={r} depth={i + 1} />
          ))}
          <ViewTransition key={front.id}>
            <article className="relative z-10 flex items-center justify-between gap-3 rounded-[20px] bg-white p-5 shadow-pop">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium">{front.title}</p>
                <p className="truncate text-xs text-ink-2">
                  {front.when}
                  {front.lastRunAt ? ` · ran ${ago(front.lastRunAt)} ago` : ''}
                </p>
              </div>
              <DropdownMenu>
                <DropdownMenuTrigger
                  aria-label={`${front.title}, more`}
                  className="flex size-8 shrink-0 items-center justify-center rounded-full text-ink-2 hover:bg-well hover:text-ink"
                >
                  <More weight="bold" className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  <DropdownMenuItem variant="destructive" onClick={() => remove.mutate(front.id)}>
                    Stop this routine
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </article>
          </ViewTransition>
        </div>
      )}
    </section>
  );
}

/** A routine behind the front card: one above it, one below, each a little smaller. */
function Peek({ r, depth }: { r: RoutineDto; depth: number }) {
  const above = depth === 1;
  return (
    <div
      aria-hidden
      className="absolute inset-x-8 rounded-2xl bg-white/80 px-4 py-2.5 shadow-raised"
      style={{
        [above ? 'top' : 'bottom']: 0,
        transform: `scale(${1 - depth * 0.04})`,
        transformOrigin: above ? 'top' : 'bottom',
      }}
    >
      <p className="truncate text-[11px] text-ink-2">{r.when}</p>
      <p className="truncate text-sm font-medium text-teal-text">{r.title}</p>
    </div>
  );
}
