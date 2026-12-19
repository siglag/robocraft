import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { RowNote, Section } from '@/components/page';
import { api } from '@/lib/api';
import { useMe } from '../../_app';

export const Route = createFileRoute('/_app/settings/activity')({ component: Activity });

function Activity() {
  const me = useMe().data;
  const audit = useQuery({ queryKey: ['audit'], queryFn: api.audit });
  return (
    <Section title="Activity" description="Everything Friday did, and who decided.">
      {audit.data?.length === 0 && <RowNote>Nothing yet.</RowNote>}
      <ol className="text-sm *:border-b *:border-hairline *:last:border-b-0">
        {audit.data?.map((a) => (
          <li
            key={`${a.at}-${a.action}-${JSON.stringify(a.data).length}`}
            className="flex items-baseline gap-4 py-2.5"
          >
            <span className="w-28 shrink-0 text-xs whitespace-nowrap text-ink-2 tabular-nums">
              {new Date(a.at).toLocaleString(undefined, {
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
            <span className="min-w-0 flex-1 truncate font-mono text-xs" title={a.action}>
              {a.action}
            </span>
            <span className="shrink-0 text-xs text-ink-2">{actorName(a.actor, me?.member.id)}</span>
          </li>
        ))}
      </ol>
    </Section>
  );
}

/** "member:<id>" → a person; "friday" and "system" read as Friday. */
function actorName(actor: string, myId: string | undefined): string {
  if (actor.startsWith('member:')) return actor === `member:${myId}` ? 'You' : 'Team';
  return actor === 'system' ? 'System' : 'Friday';
}
