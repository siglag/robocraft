import { SettingsPage } from '../../src/page';
import { TalkStyleSection } from '../../src/talk-style';

export default function Talk() {
  return (
    <SettingsPage title="How Friday talks">
      <TalkStyleSection />
    </SettingsPage>
  );
}
