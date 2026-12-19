import { CheckIcon } from 'phosphor-react-native';
import { Switch, Text, View } from 'react-native';
import { haptic } from '../../src/haptics';
import { SettingsPage } from '../../src/page';
import {
  radius,
  setBackdrop,
  setThemeChoice,
  type ThemeChoice,
  theme as t,
  type,
  useAppearance,
} from '../../src/theme';
import { Press, Section } from '../../src/ui';

const THEMES: { value: ThemeChoice; label: string; note: string }[] = [
  { value: 'light', label: 'Light', note: 'Bright, for daytime' },
  { value: 'dark', label: 'Dark', note: 'Easy on the eyes at night' },
  { value: 'system', label: 'System', note: 'Follows this phone' },
];

const SWATCH = {
  light: { ground: '#eef1f6', panel: '#fbfcfd', ink: '#15171c' },
  dark: { ground: '#0b0d12', panel: '#1d2027', ink: '#eceef2' },
};

export default function Appearance() {
  const { choice, backdrop } = useAppearance();
  return (
    <SettingsPage title="Appearance">
      <Section title="Theme" footer="How Friday looks on this phone.">
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 10, padding: 12 }}>
          {THEMES.map((th) => {
            const on = choice === th.value;
            return (
              <Press
                key={th.value}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={`${th.label}. ${th.note}`}
                onPress={() => {
                  haptic.tick();
                  // Every screen redraws in the new colours; the root brings you back here.
                  setThemeChoice(th.value, '/prefs/appearance');
                }}
                style={{
                  flex: 1,
                  gap: 8,
                  padding: 6,
                  paddingBottom: 10,
                  borderRadius: radius.md,
                  backgroundColor: on ? t.raised : 'transparent',
                  borderWidth: 1.5,
                  borderColor: on ? t.ink : 'transparent',
                }}
              >
                <Preview kind={th.value} />
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[type.footnote, { color: t.ink, flex: 1, fontWeight: '600' }]}>
                    {th.label}
                  </Text>
                  {on && <CheckIcon size={14} weight="bold" color={t.ink} />}
                </View>
              </Press>
            );
          })}
        </View>
      </Section>
      <Section title="Background">
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            paddingHorizontal: 16,
            paddingVertical: 12,
          }}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={[type.body, { color: t.ink }]}>Soft light backdrop</Text>
            <Text style={[type.footnote, { color: t.muted }]}>
              Gentle colour from the corners. Off gives a plain, flat ground.
            </Text>
          </View>
          <Switch
            accessibilityLabel="Soft light backdrop"
            value={backdrop}
            onValueChange={(on) => {
              haptic.tick();
              setBackdrop(on);
            }}
            trackColor={{ true: t.ink, false: t.subtle }}
            thumbColor={t.raised}
          />
        </View>
      </Section>
    </SettingsPage>
  );
}

/** A tiny drawing of a screen in that theme; System shows both halves. */
function Preview({ kind }: { kind: ThemeChoice }) {
  const half = (s: (typeof SWATCH)['light']) => (
    <View style={{ flex: 1, backgroundColor: s.ground, padding: 6, gap: 4 }}>
      <View style={{ width: 14, height: 4, borderRadius: 2, backgroundColor: s.ink }} />
      <View style={{ flex: 1, borderRadius: 6, backgroundColor: s.panel }} />
      <View style={{ height: 10, borderRadius: 5, backgroundColor: s.panel }} />
    </View>
  );
  return (
    <View
      style={{
        height: 76,
        borderRadius: 12,
        overflow: 'hidden',
        flexDirection: 'row',
        borderWidth: 1,
        borderColor: t.line,
      }}
    >
      {kind === 'dark' ? half(SWATCH.dark) : half(SWATCH.light)}
      {kind === 'system' && half(SWATCH.dark)}
    </View>
  );
}
