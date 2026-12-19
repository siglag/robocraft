import { createFileRoute } from '@tanstack/react-router';
import { Section } from '@/components/page';
import { VaultPanel } from '@/components/VaultPanel';

export const Route = createFileRoute('/_app/settings/vault')({ component: Vault });

function Vault() {
  return (
    <Section
      title="Cards and logins"
      description="What Friday may pay with and sign in to on your behalf."
    >
      <VaultPanel />
    </Section>
  );
}
