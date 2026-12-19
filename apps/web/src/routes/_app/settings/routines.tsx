import { TrashIcon as Trash2 } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Row, RowNote, Section } from '@/components/page';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';

export const Route = createFileRoute('/_app/settings/routines')({ component: Routines });

function Routines() {
  const queryClient = useQueryClient();
  const routines = useQuery({ queryKey: ['routines'], queryFn: api.routines });
  const stop = useMutation({
    mutationFn: api.removeRoutine,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['routines'] }),
  });
  return (
    <Section
      title="Routines"
      description='Ask Friday in chat, e.g. "every evening at 9, send me a summary of the day on WhatsApp".'
    >
      {routines.data?.length === 0 && <RowNote>No routines yet.</RowNote>}
      {routines.data?.map((r) => (
        <Row
          key={r.id}
          title={<span dir="auto">{r.title}</span>}
          description={r.when}
          control={
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Stop ${r.title}`}
              onClick={() => stop.mutate(r.id)}
            >
              <Trash2 aria-hidden />
            </Button>
          }
        />
      ))}
    </Section>
  );
}
