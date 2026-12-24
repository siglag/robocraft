import { VOICE_SPEED, type VoiceSettings, type VoiceSettingsInput } from '@friday/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  HeartIcon as Heart,
  MinusIcon as Minus,
  PlusIcon as Plus,
  SpeakerHighIcon as Volume2,
} from 'phosphor-react-native';
import { Switch, Text, View } from 'react-native';
import { useClient } from '../../src/client';
import { haptic } from '../../src/haptics';
import { SettingsPage } from '../../src/page';
import { theme as t, type } from '../../src/theme';
import { IconButton, Section } from '../../src/ui';
import { VoicePicker } from '../../src/voices';

export default function Voice() {
  return (
    <SettingsPage title="Voice on calls">
      <Section
        title="Voice on calls"
        footer="You can also tell Friday on a call: “slow down”, “you can go faster”, “keep it shorter”. It remembers."
      >
        <VoiceChoice />
        <SpeakingSpeed />
        <MoodSensing />
      </Section>
    </SettingsPage>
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
        (now) =>
          now && {
            speed: change.speed ?? now.speed,
            voice: change.voice ?? now.voice,
            senseEmotion: change.senseEmotion ?? now.senseEmotion,
          },
      ),
    onSuccess: (v) => queryClient.setQueryData(['voice'], v),
    onError: () => void queryClient.invalidateQueries({ queryKey: ['voice'] }),
  });
  return { voice, set };
}

/** Which voice Friday speaks with, with a preview of each. */
function VoiceChoice() {
  const { voice, set } = useVoiceSettings();
  return <VoicePicker value={voice.data?.voice} onChange={(v) => set.mutate({ voice: v })} />;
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
        gap: 14,
        minHeight: 56,
        paddingHorizontal: 16,
        paddingVertical: 10,
      }}
    >
      <Volume2 size={20} color={t.muted} />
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

/** Off by default for sharper Deepgram transcription; turn on to detect laughs, sighs, and mood. */
function MoodSensing() {
  const { voice, set } = useVoiceSettings();
  const enabled = voice.data?.senseEmotion ?? false;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        minHeight: 56,
        paddingHorizontal: 16,
        paddingVertical: 10,
      }}
    >
      <Heart size={20} color={t.muted} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.body, { color: t.ink }]}>Sense how I sound</Text>
        <Text style={[type.footnote, { color: t.muted }]}>
          Listen for laughs, sighs, and mood. Off by default for sharper transcription.
        </Text>
      </View>
      <Switch
        accessibilityLabel="Sense how I sound"
        value={enabled}
        disabled={!voice.data}
        onValueChange={(on) => {
          haptic.tick();
          set.mutate({ senseEmotion: on });
        }}
        trackColor={{ true: t.ink, false: t.subtle }}
        thumbColor={t.raised}
      />
    </View>
  );
}
