import { MailboxesSection } from '../../src/mailboxes';
import { SettingsPage } from '../../src/page';

export default function Mailboxes() {
  return (
    <SettingsPage title="Mailboxes">
      <MailboxesSection />
    </SettingsPage>
  );
}
