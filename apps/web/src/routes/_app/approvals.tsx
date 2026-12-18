import { PencilLineIcon as PenLine } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ApprovalCard } from '../../components/ApprovalCard';
import { EmptyState, PageHeader } from '../../components/page';
import { api } from '../../lib/api';

export const Route = createFileRoute('/_app/approvals')({ component: Approvals });

function Approvals() {
  const [show, setShow] = useState<'open' | 'all'>('open');
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ['approvals', show], queryFn: () => api.approvals(show) });
  const done = () => void queryClient.invalidateQueries({ queryKey: ['approvals'] });
  const decide = useMutation({
    mutationFn: (v: { id: string; d: 'approve' | 'reject' }) => api.decide(v.id, v.d),
    onSettled: done,
  });
  const confirm = useMutation({
    mutationFn: (v: { id: string; d: 'approve' | 'reject' }) => api.confirm(v.id, v.d),
    onSettled: done,
  });
  const busy = decide.isPending || confirm.isPending;
  const error = decide.error ?? confirm.error;

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-6">
      <PageHeader
        title="Approvals"
        description="What Friday wants to do that needs your yes. It asks here first, then sends a notification, then calls."
      >
        <Tabs value={show} onValueChange={(v) => setShow(v as 'open' | 'all')}>
          <TabsList aria-label="Show">
            <TabsTrigger value="open">Waiting</TabsTrigger>
            <TabsTrigger value="all">History</TabsTrigger>
          </TabsList>
        </Tabs>
      </PageHeader>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error.message}
        </p>
      )}
      <div className="border-t *:border-b *:border-border/60 *:last:border-b-0">
        {list.data?.length === 0 && (
          <EmptyState icon={<PenLine />} title="Nothing needs you right now">
            {show === 'open' ? 'When something does, it shows up here.' : 'No decisions yet.'}
          </EmptyState>
        )}
        {list.data?.map((a) => (
          <ApprovalCard
            key={a.id}
            approval={a}
            busy={busy}
            onDecide={(d) => decide.mutate({ id: a.id, d })}
            onConfirm={(d) => confirm.mutate({ id: a.id, d })}
          />
        ))}
      </div>
    </section>
  );
}
