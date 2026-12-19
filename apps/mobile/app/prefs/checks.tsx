import { useMutation } from '@tanstack/react-query';
import {
  CalendarDotsIcon as CalendarClock,
  ProhibitIcon as CircleOff,
  PlayIcon as Play,
} from 'phosphor-react-native';
import { useClient } from '../../src/client';
import { haptic } from '../../src/haptics';
import { SettingsPage } from '../../src/page';
import { theme as t } from '../../src/theme';
import { Row, Section } from '../../src/ui';

export default function Checks() {
  const { api } = useClient();
  const review = useMutation({ mutationFn: api.review, onSuccess: () => haptic.success() });
  const daily = useMutation({
    mutationFn: (on: boolean) => api.dailyReview(on, 9),
    onSuccess: () => haptic.success(),
  });
  return (
    <SettingsPage title="Checks">
      <Section
        title="Daily check"
        footer="Friday looks over the business, does what it may do alone, and asks about the rest."
      >
        <Row
          icon={Play}
          title="Run it now"
          value={review.isSuccess ? 'Started' : undefined}
          busy={review.isPending}
          chevron={false}
          onPress={() => review.mutate()}
        />
        <Row
          icon={CalendarClock}
          title="Every day at 9:00"
          value={daily.isSuccess && daily.variables ? 'On' : undefined}
          busy={daily.isPending && daily.variables === true}
          chevron={false}
          onPress={() => daily.mutate(true)}
        />
        <Row
          icon={CircleOff}
          tint={t.muted}
          title="Turn off"
          value={daily.isSuccess && !daily.variables ? 'Off' : undefined}
          busy={daily.isPending && daily.variables === false}
          chevron={false}
          onPress={() => daily.mutate(false)}
        />
      </Section>
    </SettingsPage>
  );
}
