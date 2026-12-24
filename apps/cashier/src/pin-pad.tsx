import { Backspace } from 'phosphor-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { c, f, r } from './theme';
import { useViewport } from './ui';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'] as const;

/** Big keys for a number at the counter: a PIN or a phone number. */
export function PinPad({
  value,
  onChange,
  max = 6,
}: {
  value: string;
  onChange: (v: string) => void;
  max?: number;
}) {
  const { width, compact, short } = useViewport();
  const gap = compact ? 10 : 12;
  const gridWidth = compact ? Math.min(288, Math.max(240, width - 48)) : 312;
  const keyWidth = Math.floor((gridWidth - gap * 2) / 3);
  const keyHeight = short ? 54 : compact ? 60 : 72;
  const numSize = compact ? 26 : 30;
  const iconSize = compact ? 22 : 26;

  return (
    <View style={[st.grid, { width: keyWidth * 3 + gap * 2, gap }]}>
      {KEYS.map((k) =>
        k === '' ? (
          <View key="blank" style={{ width: keyWidth, height: keyHeight }} />
        ) : (
          <Pressable
            key={k}
            accessibilityRole="button"
            accessibilityLabel={k === 'del' ? 'Delete' : k}
            onPress={() => onChange(k === 'del' ? value.slice(0, -1) : (value + k).slice(0, max))}
            style={({ pressed }) => [
              { width: keyWidth, height: keyHeight },
              st.face,
              pressed && { backgroundColor: c.line },
            ]}
          >
            {k === 'del' ? (
              <Backspace size={iconSize} color={c.ink} />
            ) : (
              <Text style={[st.num, { fontSize: numSize }]}>{k}</Text>
            )}
          </Pressable>
        ),
      )}
    </View>
  );
}

export function Dots({ length, filled }: { length: number; filled: number }) {
  const { compact } = useViewport();
  return (
    <View style={[st.dots, compact && { gap: 12, paddingVertical: 4 }]}>
      {Array.from({ length }, (_, i) => ({ id: `dot${i}`, on: i < filled })).map((d) => (
        <View
          key={d.id}
          style={[
            st.dot,
            compact && { width: 14, height: 14, borderRadius: 7 },
            d.on && { backgroundColor: c.ink, borderColor: c.ink },
          ]}
        />
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'center' },
  face: {
    borderRadius: r.m,
    backgroundColor: c.sunk,
    alignItems: 'center',
    justifyContent: 'center',
  },
  num: { fontFamily: f.num, fontSize: 30, color: c.ink },
  dots: { flexDirection: 'row', gap: 14, justifyContent: 'center', paddingVertical: 8 },
  dot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: c.ink3 },
});
