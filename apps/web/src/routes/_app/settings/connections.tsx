import { createFileRoute } from '@tanstack/react-router';
import { ConnectionsPanel } from '@/components/ConnectionsPanel';
import { Section } from '@/components/page';

export const Route = createFileRoute('/_app/settings/connections')({ component: Connections });

function Connections() {
  return (
    <Section
      title="Connections"
      description="Other systems Friday works in through their API, like your till. Remove one to cut Friday off from it."
    >
      <ConnectionsPanel />
    </Section>
  );
}
