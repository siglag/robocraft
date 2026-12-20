import { Backspace } from 'phosphor-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { c, f, r } from './theme';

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
  return (
    <View style={st.grid}>
      {KEYS.map((k) =>
        k === '' ? (
          <View key="blank" style={st.key} />
        ) : (
          <Pressable
            key={k}
            accessibilityRole="button"
            accessibilityLabel={k === 'del' ? 'Delete' : k}
            onPress={() => onChange(k === 'del' ? value.slice(0, -1) : (value + k).slice(0, max))}
            style={({ pressed }) => [st.key, st.face, pressed && { backgroundColor: c.line }]}
          >
            {k === 'del' ? <Backspace size={26} color={c.ink} /> : <Text style={st.num}>{k}</Text>}
          </Pressable>
        ),
      )}
    </View>
  );
}

export function Dots({ length, filled }: { length: number; filled: number }) {
  return (
    <View style={st.dots}>
      {Array.from({ length }, (_, i) => ({ id: `dot${i}`, on: i < filled })).map((d) => (
        <View key={d.id} style={[st.dot, d.on && { backgroundColor: c.ink, borderColor: c.ink }]} />
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', width: 312, gap: 12, alignSelf: 'center' },
  key: { width: 96, height: 72 },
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
