import { DEFAULT_VOICE, VOICES, type VoiceSettings } from '@friday/contracts';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import {
  WaveformIcon as AudioLines,
  CheckIcon as Check,
  CaretDownIcon as ChevronDown,
  PauseIcon as Pause,
  PlayIcon as Play,
  SparkleIcon as Sparkles,
} from 'phosphor-react-native';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { haptic } from './haptics';
import { API_URL } from './session';
import { font, theme as t, type } from './theme';
import { IconButton, Press, Row } from './ui';

export const sampleUrl = (id: string) => `${API_URL}/voices/${id}/sample.mp3`;

/**
 * Which voice Friday speaks with. The chosen one shows first; tap to see them all, play any
 * preview, tap a name to switch. One preview plays at a time.
 */
export function VoicePicker(props: {
  value: string | undefined;
  onChange: (voice: VoiceSettings['voice']) => void;
}) {
  const [open, setOpen] = useState(false);
  const player = useAudioPlayer(null);
  const status = useAudioPlayerStatus(player);
  const [playing, setPlaying] = useState<string | null>(null);
  const chosen = VOICES.find((v) => v.id === (props.value ?? DEFAULT_VOICE)) ?? VOICES[0];

  useEffect(() => {
    if (status.didJustFinish) setPlaying(null);
  }, [status.didJustFinish]);

  const toggle = (id: string) => {
    haptic.tick();
    if (playing === id) {
      player.pause();
      setPlaying(null);
      return;
    }
    player.replace({ uri: sampleUrl(id) });
    player.play();
    setPlaying(id);
  };

  return (
    <>
      <Row
        title="Voice"
        subtitle={chosen.note}
        icon={AudioLines}
        value={chosen.name}
        chevron={false}
        onPress={() => {
          haptic.tick();
          setOpen((o) => !o);
        }}
      />
      {open &&
        VOICES.map((v) => {
          const selected = v.id === chosen.id;
          const isPlaying = playing === v.id;
          return (
            <View
              key={v.id}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingHorizontal: 16,
                paddingVertical: 8,
                backgroundColor: selected ? t.brandSoft : undefined,
              }}
            >
              <IconButton
                icon={isPlaying ? Pause : Play}
                label={isPlaying ? `Stop ${v.name}` : `Play ${v.name}`}
                kind={isPlaying ? 'primary' : 'secondary'}
                size={36}
                onPress={() => toggle(v.id)}
              />
              <Press
                accessibilityLabel={`Use ${v.name}`}
                accessibilityState={{ selected }}
                scaleTo={0.985}
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 }}
                onPress={() => {
                  if (!selected) {
                    haptic.success();
                    props.onChange(v.id);
                  }
                  setOpen(false);
                }}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={[type.body, { color: t.ink }]}>{v.name}</Text>
                    {v.expressive && <Sparkles size={13} color={t.warn} />}
                  </View>
                  <Text style={[type.footnote, { color: t.muted }]} numberOfLines={1}>
                    {v.note}
                  </Text>
                </View>
                {selected && <Check size={18} color={t.brand} weight="bold" />}
              </Press>
            </View>
          );
        })}
      {!open && (
        <Press
          accessibilityLabel="Hear all voices"
          onPress={() => setOpen(true)}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            paddingVertical: 10,
          }}
        >
          <Text style={[type.footnote, { color: t.brand, fontFamily: font.semibold }]}>
            Hear all {VOICES.length} voices
          </Text>
          <ChevronDown size={14} color={t.brand} />
        </Press>
      )}
    </>
  );
}
