import {
  DEFAULT_VOICE,
  VOICE_SPEED,
  VOICES,
  type VoiceSettings,
  type VoiceSettingsInput,
} from '@friday/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import {
  AudioLines,
  CalendarClock,
  Check,
  CircleOff,
  GraduationCap,
  LogOut,
  Minus,
  Play,
  Plus,
  ShieldCheck,
  Volume2,
} from 'lucide-react-native';
import { useState } from 'react';
import { Alert, ScrollView, Text, View } from 'react-native';
import { useClient } from '../../src/client';
import { haptic } from '../../src/haptics';
import { appVersion } from '../../src/push';
import { API_URL, useSession } from '../../src/session';
import { theme as t, type } from '../../src/theme';
import { IconButton, Row, Screen, Section } from '../../src/ui';
import { VaultSection } from '../../src/vault';

export default function Settings() {
  const { api } = useClient();
  const session = useSession();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const rules = useQuery({ queryKey: ['rules'], queryFn: api.rules });
  const onboarding = useQuery({ queryKey: ['onboarding'], queryFn: api.onboarding });
  const queryClient = useQueryClient();
  const review = useMutation({ mutationFn: api.review, onSuccess: () => haptic.success() });
  const decideRule = useMutation({
    mutationFn: (v: { id: string; ok: boolean }) =>
      v.ok ? api.confirmRule(v.id) : api.rejectRule(v.id),
    onSuccess: (_, v) => {
      if (v.ok) haptic.success();
      void queryClient.invalidateQueries({ queryKey: ['rules'] });
    },
  });
  const askRule = (id: string, sentence: string) =>
    Alert.alert('Let Friday work this way?', sentence, [
      { text: 'Not now', style: 'cancel' },
      { text: 'Reject', style: 'destructive', onPress: () => decideRule.mutate({ id, ok: false }) },
      { text: 'Confirm', onPress: () => decideRule.mutate({ id, ok: true }) },
    ]);
  const daily = useMutation({
    mutationFn: (on: boolean) => api.dailyReview(on, 9),
    onSuccess: () => haptic.success(),
  });

  const name = me.data?.member.displayName ?? '';
  const learning = (onboarding.data?.next.length ?? 0) > 0;
  const signOut = () =>
    Alert.alert('Sign out?', 'Friday stops ringing this phone until you sign in again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          haptic.firm();
          void session.signOut();
          router.replace('/sign-in');
        },
      },
    ]);

  return (
    <Screen>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 28, paddingBottom: 48 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingTop: 4 }}>
          <View
            style={{
              width: 56,
              height: 56,
              borderRadius: 28,
              backgroundColor: t.brandSoft,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text style={[type.title, { color: t.brand }]}>{initials(name)}</Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[type.title, { color: t.ink }]} numberOfLines={1}>
              {name || ' '}
            </Text>
            <Text style={[type.callout, { color: t.muted }]} numberOfLines={1}>
              {me.data ? `${me.data.tenant.name} · ${me.data.member.role}` : ' '}
            </Text>
          </View>
        </View>

        {learning && (
          <Section footer="A few questions so Friday knows how your business works and what it may do alone.">
            <Row
              icon={GraduationCap}
              title="Teach Friday about your business"
              value={`${onboarding.data?.trustPercent ?? 0}%`}
              onPress={() => router.push('/first-day')}
            />
          </Section>
        )}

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

        <Section
          title="Voice on calls"
          footer="You can also tell Friday on a call: “slow down”, “you can go faster”, “keep it shorter”. It remembers."
        >
          <VoicePicker />
          <SpeakingSpeed />
        </Section>

        <Section
          title="What Friday may do alone"
          footer="To change a rule, just ask Friday. New rules wait here until you confirm them."
        >
          {(rules.data ?? []).length === 0 ? (
            <Row title="No rules yet" subtitle="Friday asks you before anything that matters." />
          ) : (
            (rules.data ?? []).map((r) => {
              const sentence =
                r.sentence ??
                `${r.riskTier}: ${r.mode}${r.spendLimit !== null ? ` up to ${r.spendLimit} ${r.currency ?? ''}` : ''}`;
              const proposed = r.state === 'Proposed';
              return (
                <Row
                  key={r.id}
                  icon={ShieldCheck}
                  tint={r.state === 'Active' ? t.good : proposed ? t.warn : t.faint}
                  title={sentence}
                  subtitle={
                    proposed
                      ? 'Waiting for you · tap to confirm'
                      : r.state === 'Active'
                        ? undefined
                        : r.state
                  }
                  busy={decideRule.isPending && decideRule.variables.id === r.id}
                  {...(proposed ? { onPress: () => askRule(r.id, sentence) } : {})}
                />
              );
            })
          )}
        </Section>

        <VaultSection />

        <Section>
          <Row icon={LogOut} title="Sign out" destructive onPress={signOut} />
        </Section>

        <Text style={[type.caption, { color: t.faint, textAlign: 'center' }]}>
          Friday {appVersion()} · {API_URL.replace(/^https?:\/\//, '')}
        </Text>
      </ScrollView>
    </Screen>
  );
}

/** The business's voice settings, changed a part at a time and shown at once. */
function useVoiceSettings() {
  const { api } = useClient();
  const queryClient = useQueryClient();
  const voice = useQuery({ queryKey: ['voice'], queryFn: api.voiceSettings });
  const set = useMutation({
    mutationFn: (change: VoiceSettingsInput) => api.setVoiceSettings(change),
    onMutate: (change) =>
      queryClient.setQueryData<VoiceSettings>(
        ['voice'],
        (now) => now && { speed: change.speed ?? now.speed, voice: change.voice ?? now.voice },
      ),
    onSuccess: (v) => queryClient.setQueryData(['voice'], v),
    onError: () => void queryClient.invalidateQueries({ queryKey: ['voice'] }),
  });
  return { voice, set };
}

/** Which voice Friday speaks with: tap to see them all, tap one to switch. */
function VoicePicker() {
  const { voice, set } = useVoiceSettings();
  const [open, setOpen] = useState(false);
  const chosen = VOICES.find((v) => v.id === (voice.data?.voice ?? DEFAULT_VOICE)) ?? VOICES[0];
  return (
    <>
      <Row
        title="Voice"
        subtitle={chosen.note}
        icon={AudioLines}
        value={chosen.name}
        chevron
        onPress={() => setOpen((o) => !o)}
      />
      {open &&
        VOICES.map((v) => (
          <Row
            key={v.id}
            title={v.name}
            subtitle={v.note}
            {...(v.id === chosen.id ? { icon: Check } : {})}
            onPress={() => {
              haptic.tick();
              if (v.id !== chosen.id) set.mutate({ voice: v.id });
              setOpen(false);
            }}
          />
        ))}
    </>
  );
}

/** − 0.9× +: steps of 0.1 between the slowest and fastest pace that still sound natural. */
function SpeakingSpeed() {
  const { voice, set } = useVoiceSettings();
  const speed = voice.data?.speed ?? VOICE_SPEED.default;
  const step = (d: number) => {
    const next = Number((speed + d * VOICE_SPEED.step).toFixed(1));
    if (next < VOICE_SPEED.min || next > VOICE_SPEED.max) return;
    haptic.tick();
    set.mutate({ speed: next });
  };
  const label =
    speed < 0.85 ? 'Slower' : speed < 0.95 ? 'Relaxed' : speed < 1.05 ? 'Natural' : 'Faster';
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 16,
        paddingVertical: 10,
      }}
    >
      <View
        style={{
          width: 30,
          height: 30,
          borderRadius: 8,
          backgroundColor: t.brandSoft,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Volume2 size={17} color={t.brand} strokeWidth={2.25} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.body, { color: t.ink }]}>Speaking speed</Text>
        <Text style={[type.footnote, { color: t.muted, fontVariant: ['tabular-nums'] }]}>
          {label} · {speed.toFixed(1)}×
        </Text>
      </View>
      <IconButton
        icon={Minus}
        label="Speak slower"
        kind="secondary"
        size={34}
        disabled={speed <= VOICE_SPEED.min}
        onPress={() => step(-1)}
      />
      <IconButton
        icon={Plus}
        label="Speak faster"
        kind="secondary"
        size={34}
        disabled={speed >= VOICE_SPEED.max}
        onPress={() => step(1)}
      />
    </View>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join('') || '·';
