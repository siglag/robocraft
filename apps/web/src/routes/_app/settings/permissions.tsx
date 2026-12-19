import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Row, RowNote, Section } from '@/components/page';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';

export const Route = createFileRoute('/_app/settings/permissions')({ component: Permissions });

function Permissions() {
  const queryClient = useQueryClient();
  const rules = useQuery({ queryKey: ['rules'], queryFn: api.rules });
  const rule = useMutation({
    mutationFn: (v: { id: string; ok: boolean }) =>
      v.ok ? api.confirmRule(v.id) : api.rejectRule(v.id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['rules'] }),
  });
  return (
    <Section
      title="What Friday may do on its own"
      description="Set during the first day, or when Friday asks. Until you confirm, it asks before spending money or writing to anyone."
    >
      {rules.data?.length === 0 && <RowNote>No rules yet: Friday uses the safe defaults.</RowNote>}
      {rules.data?.map((r) => (
        <Row
          key={r.id}
          title={<span dir="auto">{r.sentence ?? `${r.riskTier}: ${r.mode}`}</span>}
          description={<RuleState state={r.state} />}
          control={
            r.state === 'Proposed' && (
              <>
                <Button size="sm" onClick={() => rule.mutate({ id: r.id, ok: true })}>
                  Confirm
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => rule.mutate({ id: r.id, ok: false })}
                >
                  Not this
                </Button>
              </>
            )
          }
        />
      ))}
    </Section>
  );
}

/** A rule's state as a word with its dot: never colour alone. */
function RuleState({ state }: { state: string }) {
  const tone =
    state === 'Active' ? 'bg-success' : state === 'Proposed' ? 'bg-warning' : 'bg-muted-foreground';
  const word = state === 'Active' ? 'On' : state === 'Proposed' ? 'Waiting for you' : state;
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className={`size-1.5 rounded-full ${tone}`} />
      {word}
    </span>
  );
}
