import { X } from 'phosphor-react-native';
import { type ReactNode, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  type PressableProps,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  type TextStyle,
  View,
  type ViewStyle,
} from 'react-native';
import { c, f, lift, r, t } from './theme';

type Variant = keyof typeof t;

export function T({
  v = 'body',
  color = c.ink,
  style,
  children,
  lines,
}: {
  v?: Variant;
  color?: string;
  style?: StyleProp<TextStyle>;
  children: ReactNode;
  lines?: number;
}) {
  return (
    <Text numberOfLines={lines} style={[t[v], { color }, style]}>
      {children}
    </Text>
  );
}

type Kind = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  label,
  onPress,
  kind = 'secondary',
  icon,
  busy,
  disabled,
  size = 'm',
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: Kind;
  icon?: ReactNode;
  busy?: boolean;
  disabled?: boolean;
  size?: 'm' | 'l';
  style?: StyleProp<ViewStyle>;
}) {
  const bg = { primary: c.accent, secondary: c.surface, ghost: 'transparent', danger: c.badSoft }[
    kind
  ];
  const fg = { primary: c.accentInk, secondary: c.ink, ghost: c.ink, danger: c.bad }[kind];
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || busy}
      style={({ pressed }) => [
        s.button,
        size === 'l' && s.buttonL,
        { backgroundColor: bg, opacity: disabled ? 0.45 : 1 },
        kind === 'secondary' && s.outlined,
        pressed && { transform: [{ scale: 0.97 }] },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={fg} /> : icon}
      <Text style={[size === 'l' ? t.heading : t.strong, { color: fg }]}>{label}</Text>
    </Pressable>
  );
}

export function Press({
  style,
  children,
  ...rest
}: PressableProps & { style?: StyleProp<ViewStyle>; children: ReactNode }) {
  return (
    <Pressable {...rest} style={({ pressed }) => [style, pressed && { opacity: 0.7 }]}>
      {children}
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  error,
  style,
  ...input
}: TextInputProps & {
  label: string;
  hint?: string;
  error?: string | null;
  style?: StyleProp<ViewStyle>;
}) {
  const [focus, setFocus] = useState(false);
  return (
    <View style={[{ gap: 6 }, style]}>
      <T v="label" color={c.ink2}>
        {label}
      </T>
      <TextInput
        placeholderTextColor={c.ink3}
        {...input}
        onFocus={(e) => {
          setFocus(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocus(false);
          input.onBlur?.(e);
        }}
        style={[s.input, focus && { borderColor: c.accent }, error ? { borderColor: c.bad } : null]}
      />
      {error ? (
        <T v="small" color={c.bad}>
          {error}
        </T>
      ) : hint ? (
        <T v="small" color={c.ink3}>
          {hint}
        </T>
      ) : null}
    </View>
  );
}

/** A centred panel over a dimmed screen, for one task at a time. */
export function Sheet({
  open,
  onClose,
  title,
  children,
  width = 560,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  width?: number;
  footer?: ReactNode;
}) {
  return (
    <Modal
      visible={open}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <View style={s.scrim}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        <View style={[s.sheet, lift, { width, maxWidth: '94%' }]}>
          {title ? (
            <View style={s.sheetHead}>
              <T v="title" style={{ flex: 1 }}>
                {title}
              </T>
              <Press onPress={onClose} accessibilityLabel="Close" style={s.close} hitSlop={10}>
                <X size={20} color={c.ink2} />
              </Press>
            </View>
          ) : null}
          <ScrollView
            style={{ flexGrow: 0 }}
            contentContainerStyle={{ gap: 16 }}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
          {footer ? <View style={s.sheetFoot}>{footer}</View> : null}
        </View>
      </View>
    </Modal>
  );
}

export function Pill({
  label,
  tone = 'plain',
}: {
  label: string;
  tone?: 'plain' | 'good' | 'warn' | 'bad' | 'accent';
}) {
  const bg = {
    plain: c.sunk,
    good: c.goodSoft,
    warn: c.warnSoft,
    bad: c.badSoft,
    accent: c.accentSoft,
  }[tone];
  const fg = { plain: c.ink2, good: c.good, warn: c.warn, bad: c.bad, accent: c.accent }[tone];
  return (
    <View style={[s.pill, { backgroundColor: bg }]}>
      <Text style={[t.label, { color: fg }]}>{label}</Text>
    </View>
  );
}

export function Chips<V extends string>({
  value,
  options,
  onChange,
}: {
  value: V;
  options: readonly { value: V; label: string }[];
  onChange: (v: V) => void;
}) {
  return (
    <View style={s.chips}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[s.chip, on && { backgroundColor: c.ink }]}
          >
            <Text style={[t.label, { fontSize: 15, color: on ? c.surface : c.ink2 }]}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Empty({
  title,
  body,
  action,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
}) {
  return (
    <View style={s.empty}>
      <T v="heading">{title}</T>
      {body ? (
        <T color={c.ink2} style={{ textAlign: 'center', maxWidth: 380 }}>
          {body}
        </T>
      ) : null}
      {action}
    </View>
  );
}

export function Loading() {
  return (
    <View style={s.empty}>
      <ActivityIndicator color={c.ink3} />
    </View>
  );
}

export function ErrorNote({ error }: { error: unknown }) {
  if (!error) return null;
  return (
    <View style={s.error}>
      <T v="small" color={c.bad}>
        {error instanceof Error ? error.message : String(error)}
      </T>
    </View>
  );
}

/** A number with its label underneath, for the overview. */
export function Stat({
  label,
  value,
  note,
  tone,
}: {
  label: string;
  value: string;
  note?: string;
  tone?: string;
}) {
  return (
    <View style={s.stat}>
      <T v="label" color={c.ink2}>
        {label}
      </T>
      <Text style={[t.display, { color: tone ?? c.ink }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      {note ? (
        <T v="small" color={c.ink3}>
          {note}
        </T>
      ) : null}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

/** Goes away by itself after `ms`. */
export function useFlash(ms = 3200): [string | null, (m: string) => void] {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!msg) return;
    const id = setTimeout(() => setMsg(null), ms);
    return () => clearTimeout(id);
  }, [msg, ms]);
  return [msg, setMsg];
}

export const s = StyleSheet.create({
  button: {
    minHeight: 48,
    paddingHorizontal: 20,
    borderRadius: r.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  buttonL: { minHeight: 64, paddingHorizontal: 28 },
  outlined: { borderWidth: 1, borderColor: c.line },
  input: {
    minHeight: 52,
    borderRadius: r.s,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.surface,
    paddingHorizontal: 14,
    fontFamily: f.regular,
    fontSize: 17,
    color: c.ink,
  },
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(21,24,26,0.38)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheet: { backgroundColor: c.surface, borderRadius: r.l, padding: 28, gap: 20, maxHeight: '92%' },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sheetFoot: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  close: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: c.sunk,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pill: {
    borderRadius: r.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
    alignSelf: 'flex-start',
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderRadius: r.pill,
    paddingHorizontal: 16,
    paddingVertical: 9,
    backgroundColor: c.sunk,
  },
  empty: { alignItems: 'center', justifyContent: 'center', gap: 10, padding: 40, flex: 1 },
  error: { backgroundColor: c.badSoft, borderRadius: r.s, padding: 12 },
  stat: {
    flex: 1,
    minWidth: 170,
    gap: 4,
    backgroundColor: c.surface,
    borderRadius: r.m,
    padding: 18,
  },
  card: { backgroundColor: c.surface, borderRadius: r.m, padding: 20, gap: 14 },
});
