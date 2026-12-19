import { createFileRoute } from '@tanstack/react-router';
import { Section } from '@/components/page';
import { TalkStylePanel } from '@/components/TalkStylePanel';

export const Route = createFileRoute('/_app/settings/talk')({ component: Talk });

function Talk() {
  return (
    <Section
      title="How Friday talks to you"
      description="Friday learns how you write from your messages and talks to you, and for you, the same way. Only for this account."
    >
      <TalkStylePanel />
    </Section>
  );
}
