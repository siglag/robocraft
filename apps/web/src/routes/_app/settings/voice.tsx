import {
  DEFAULT_VOICE,
  VOICE_SPEED,
  type VoiceSettings,
  type VoiceSettingsInput,
} from '@friday/contracts';
import { MinusIcon as Minus, PlusIcon as Plus } from '@phosphor-icons/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Row, Section } from '@/components/page';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { VoicePicker } from '@/components/VoicePicker';
import { api } from '@/lib/api';

export const Route = createFileRoute('/_app/settings/voice')({ component: Voice });

function Voice() {
  return (
    <Section
      title="Voice on calls"
      description="Which voice Friday speaks with, and how fast. You can also tell it on a call: “slow down”, “keep it shorter”. It remembers."
    >
      <VoiceOnCalls />
    </Section>
  );
}

function VoiceOnCalls() {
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
  const speed = voice.data?.speed ?? VOICE_SPEED.default;
  const chosen = voice.data?.voice ?? DEFAULT_VOICE;
  const senseEmotion = voice.data?.senseEmotion ?? false;
  const step = (d: number) =>
    set.mutate({ speed: Number((speed + d * VOICE_SPEED.step).toFixed(1)) });
  return (
    <>
      <VoicePicker
        value={chosen}
        disabled={!voice.data}
        onChange={(v) => set.mutate({ voice: v })}
      />
      <Row
        title="Speed"
        description={
          speed < 0.85 ? 'Slower' : speed < 0.95 ? 'Relaxed' : speed < 1.05 ? 'Natural' : 'Faster'
        }
        control={
          <>
            <Button
              variant="outline"
              size="icon"
              aria-label="Speak slower"
              disabled={speed <= VOICE_SPEED.min}
              onClick={() => step(-1)}
            >
              <Minus />
            </Button>
            <span className="w-14 text-center text-sm font-medium tabular-nums">
              {speed.toFixed(1)}×
            </span>
            <Button
              variant="outline"
              size="icon"
              aria-label="Speak faster"
              disabled={speed >= VOICE_SPEED.max}
              onClick={() => step(1)}
            >
              <Plus />
            </Button>
          </>
        }
      />
      <Row
        title="Sense how I sound"
        description="Listen for laughs, sighs, and mood in your voice. Off by default for sharper transcription."
        control={
          <Switch
            checked={senseEmotion}
            disabled={!voice.data}
            onCheckedChange={(on) => set.mutate({ senseEmotion: on })}
            aria-label="Sense how I sound"
          />
        }
      />
    </>
  );
}
