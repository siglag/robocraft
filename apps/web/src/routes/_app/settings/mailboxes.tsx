import { createFileRoute } from '@tanstack/react-router';
import { MailboxesPanel } from '@/components/MailboxesPanel';
import { Section } from '@/components/page';

export const Route = createFileRoute('/_app/settings/mailboxes')({ component: Mailboxes });

function Mailboxes() {
  return (
    <Section
      title="Mailboxes"
      description="Your email addresses and what each is for. Friday reads and writes from the one that fits: quotes from sales, family from personal."
    >
      <MailboxesPanel />
    </Section>
  );
}
