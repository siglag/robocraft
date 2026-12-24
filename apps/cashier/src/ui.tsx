import { X } from 'phosphor-react-native';
import { type ReactNode, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  type PressableProps,
  ScrollView,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  type TextStyle,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { c, f, lift, r, t } from './theme';

export function useViewport() {
  const { width, height } = useWindowDimensions();
  return {
    width,
    height,
    compact: width < 640,
    tablet: width >= 768,
    narrow: width < 900,
    short: height < 700,
  };
}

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
  const { compact } = useViewport();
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
        compact && s.buttonCompact,
        size === 'l' && (compact ? s.buttonLCompact : s.buttonL),
        { backgroundColor: bg, opacity: disabled ? 0.45 : 1 },
        kind === 'secondary' && s.outlined,
        pressed && { transform: [{ scale: 0.97 }] },
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={fg} /> : icon}
      <Text
        numberOfLines={1}
        style={[
          size === 'l' ? (compact ? t.strong : t.heading) : t.strong,
          compact && size === 'm' && { fontSize: 15, lineHeight: 20 },
          { color: fg },
        ]}
      >
        {label}
      </Text>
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

/** A centred panel over a dimmed screen on tablets, or a bottom sheet on phones. */
export function Sheet({
  open,
  onClose,
  title,
  headerAction,
  children,
  width = 560,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  headerAction?: ReactNode;
  children: ReactNode;
  width?: number;
  footer?: ReactNode;
}) {
  const { compact } = useViewport();
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={open}
      transparent
      animationType={compact ? 'slide' : 'fade'}
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={
          Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined
        }
      >
        <View style={[s.scrim, compact && s.scrimBottom]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
          <View
            style={[
              s.sheet,
              lift,
              compact
                ? [s.sheetBottom, { paddingBottom: Math.max(18, insets.bottom + 12) }]
                : { width, maxWidth: '94%' },
            ]}
          >
            {compact ? <View style={s.handle} /> : null}
            {title ? (
              <View style={s.sheetHead}>
                <T
                  v={compact ? 'heading' : 'title'}
                  style={[{ flex: 1 }, compact && { fontSize: 21, lineHeight: 26 }]}
                  lines={1}
                >
                  {title}
                </T>
                {headerAction}
                <Press onPress={onClose} accessibilityLabel="Close" style={s.close} hitSlop={10}>
                  <X size={20} color={c.ink2} />
                </Press>
              </View>
            ) : null}
            <ScrollView
              style={{ flexGrow: 0 }}
              contentContainerStyle={{ gap: compact ? 14 : 16 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={!compact}
            >
              {children}
            </ScrollView>
            {footer ? (
              <View style={[s.sheetFoot, compact && s.sheetFootCompact]}>{footer}</View>
            ) : null}
          </View>
        </View>
      </KeyboardAvoidingView>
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
  wrap = true,
}: {
  value: V;
  options: readonly { value: V; label: string }[];
  onChange: (v: V) => void;
  wrap?: boolean;
}) {
  const { compact } = useViewport();
  return (
    <View style={[s.chips, !wrap && { flexWrap: 'nowrap' }, compact && { gap: 6 }]}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            style={[s.chip, compact && s.chipCompact, on && { backgroundColor: c.ink }]}
          >
            <Text
              style={[t.label, { fontSize: compact ? 14 : 15, color: on ? c.surface : c.ink2 }]}
            >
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
  const { compact } = useViewport();
  return (
    <View style={[s.empty, compact && { padding: 24 }]}>
      <T v="heading" style={{ textAlign: 'center' }}>
        {title}
      </T>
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
  const { compact } = useViewport();
  return (
    <View style={[s.stat, compact && s.statCompact]}>
      <T v="label" color={c.ink2} lines={1}>
        {label}
      </T>
      <Text
        style={[
          t.display,
          compact && { fontSize: 28, lineHeight: 33, letterSpacing: -0.9 },
          { color: tone ?? c.ink },
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      {note ? (
        <T
          v="small"
          color={c.ink3}
          lines={2}
          style={compact ? { fontSize: 13, lineHeight: 17 } : undefined}
        >
          {note}
        </T>
      ) : null}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const { compact } = useViewport();
  return <View style={[s.card, compact && s.cardCompact, style]}>{children}</View>;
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
  buttonCompact: { minHeight: 44, paddingHorizontal: 16, gap: 6 },
  buttonL: { minHeight: 64, paddingHorizontal: 28 },
  buttonLCompact: { minHeight: 54, paddingHorizontal: 20 },
  outlined: { borderWidth: 1, borderColor: c.line },
  input: {
    minHeight: 48,
    borderRadius: r.s,
    borderWidth: 1,
    borderColor: c.line,
    backgroundColor: c.surface,
    paddingHorizontal: 14,
    fontFamily: f.regular,
    fontSize: 16,
    color: c.ink,
  },
  scrim: {
    flex: 1,
    backgroundColor: 'rgba(21,24,26,0.38)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrimBottom: {
    alignItems: 'stretch',
    justifyContent: 'flex-end',
  },
  sheet: { backgroundColor: c.surface, borderRadius: r.l, padding: 28, gap: 20, maxHeight: '92%' },
  sheetBottom: {
    width: '100%',
    maxWidth: '100%',
    borderBottomLeftRadius: 0,
    borderBottomRightRadius: 0,
    paddingHorizontal: 18,
    paddingTop: 10,
    gap: 14,
    maxHeight: '92%',
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.line,
    alignSelf: 'center',
    marginBottom: 2,
  },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sheetFoot: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10 },
  sheetFootCompact: { flexDirection: 'column', alignItems: 'stretch', gap: 10 },
  close: {
    width: 38,
    height: 38,
    borderRadius: 19,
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
  chipCompact: {
    paddingHorizontal: 13,
    paddingVertical: 8,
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
  statCompact: {
    minWidth: 145,
    padding: 14,
    gap: 3,
  },
  card: { backgroundColor: c.surface, borderRadius: r.m, padding: 20, gap: 14 },
  cardCompact: { padding: 16, gap: 12 },
});
