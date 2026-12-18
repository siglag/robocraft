import type { LucideIcon } from 'lucide-react-native';
import { ChevronRight } from 'lucide-react-native';
import { Children, type ComponentRef, type ReactNode, type Ref, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  type PressableProps,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  type TextInputProps,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { EASE_OUT, font, radius, theme as t, type } from './theme';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/** What a TextInput ref points at (focus, blur…). */
export type InputRef = ComponentRef<typeof TextInput>;

/**
 * Every tappable thing. Feedback lands on press-in, not release: a 0.97 scale in 120ms on a strong
 * ease-out, run as a CSS transition on the UI thread. With reduced motion it dims instead of moving.
 */
export function Press({
  style,
  scaleTo = 0.97,
  disabled,
  children,
  ...rest
}: Omit<PressableProps, 'style' | 'children'> & {
  style?: StyleProp<ViewStyle>;
  scaleTo?: number;
  children?: ReactNode;
}) {
  const [pressed, setPressed] = useState(false);
  const reduced = useReducedMotion();
  return (
    <AnimatedPressable
      accessibilityRole="button"
      pressRetentionOffset={16}
      disabled={disabled}
      {...rest}
      onPressIn={(e) => {
        setPressed(true);
        rest.onPressIn?.(e);
      }}
      onPressOut={(e) => {
        setPressed(false);
        rest.onPressOut?.(e);
      }}
      style={[
        style,
        {
          transform: [{ scale: pressed && !reduced ? scaleTo : 1 }],
          opacity: disabled ? 0.4 : pressed && reduced ? 0.7 : 1,
          transitionProperty: ['transform', 'opacity'],
          transitionDuration: 120,
          transitionTimingFunction: EASE_OUT,
        },
      ]}
    >
      {children}
    </AnimatedPressable>
  );
}

type Kind = 'primary' | 'secondary' | 'ghost' | 'danger' | 'good';
const fill: Record<Kind, { bg: string; fg: string }> = {
  primary: { bg: t.brand, fg: t.brandInk },
  secondary: { bg: t.subtle, fg: t.ink },
  ghost: { bg: 'transparent', fg: t.ink },
  danger: { bg: t.badSoft, fg: t.bad },
  good: { bg: t.good, fg: '#06180e' },
};

export function Button(props: {
  title: string;
  onPress: () => void;
  kind?: Kind;
  icon?: LucideIcon;
  size?: 'md' | 'lg';
  disabled?: boolean;
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}) {
  const { bg, fg } = fill[props.kind ?? 'primary'];
  const Icon = props.icon;
  return (
    <Press
      testID={props.testID}
      accessibilityLabel={props.title}
      accessibilityState={{ disabled: props.disabled, busy: props.busy }}
      disabled={props.disabled || props.busy}
      onPress={props.onPress}
      style={[
        styles.button,
        { backgroundColor: bg, minHeight: props.size === 'lg' ? 54 : 46 },
        props.style,
      ]}
    >
      {props.busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {Icon && <Icon size={18} color={fg} strokeWidth={2.25} />}
          <Text style={[type.headline, { color: fg }]} numberOfLines={1}>
            {props.title}
          </Text>
        </>
      )}
    </Press>
  );
}

/** A round icon button: 40 visible, 48 to the finger. */
export function IconButton(props: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'ghost';
  size?: number;
  disabled?: boolean;
  testID?: string;
}) {
  const size = props.size ?? 40;
  const { bg, fg } = fill[props.kind ?? 'ghost'];
  const Icon = props.icon;
  return (
    <Press
      testID={props.testID}
      accessibilityLabel={props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      hitSlop={Math.max(0, (48 - size) / 2)}
      scaleTo={0.92}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: bg,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Icon size={Math.round(size * 0.5)} color={fg} strokeWidth={2.25} />
    </Press>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

/** A titled group of rows, like the system settings: one card, hairlines between rows. */
export function Section(props: { title?: string; footer?: string; children: ReactNode }) {
  const rows = Children.toArray(props.children).filter(Boolean);
  return (
    <View style={{ gap: 8 }}>
      {props.title && (
        <Text style={[type.footnote, styles.sectionTitle, { color: t.muted }]}>{props.title}</Text>
      )}
      <View style={styles.group}>
        {rows.map((row, i) => (
          <View key={(row as { key?: string }).key ?? i}>
            {i > 0 && <View style={styles.divider} />}
            {row}
          </View>
        ))}
      </View>
      {props.footer && (
        <Text style={[type.footnote, styles.sectionTitle, { color: t.faint }]}>{props.footer}</Text>
      )}
    </View>
  );
}

export function Row(props: {
  title: string;
  subtitle?: string;
  icon?: LucideIcon;
  tint?: string;
  value?: string;
  onPress?: () => void;
  destructive?: boolean;
  busy?: boolean;
  chevron?: boolean;
  testID?: string;
}) {
  const Icon = props.icon;
  const tint = props.destructive ? t.bad : (props.tint ?? t.brand);
  const body = (
    <>
      {Icon && (
        <View style={[styles.rowIcon, { backgroundColor: `${tint}24` }]}>
          <Icon size={17} color={tint} strokeWidth={2.25} />
        </View>
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[type.body, { color: props.destructive ? t.bad : t.ink }]}>{props.title}</Text>
        {props.subtitle && (
          <Text style={[type.footnote, { color: t.muted }]}>{props.subtitle}</Text>
        )}
      </View>
      {props.busy ? (
        <ActivityIndicator color={t.muted} />
      ) : (
        props.value && <Text style={[type.callout, { color: t.muted }]}>{props.value}</Text>
      )}
      {props.onPress && props.chevron !== false && !props.destructive && (
        <ChevronRight size={18} color={t.faint} />
      )}
    </>
  );
  if (!props.onPress) return <View style={styles.row}>{body}</View>;
  return (
    <Press
      testID={props.testID}
      accessibilityLabel={props.title}
      onPress={props.onPress}
      disabled={props.busy}
      scaleTo={0.985}
      style={styles.row}
    >
      {body}
    </Press>
  );
}

export function Field({
  label,
  error,
  style,
  ref,
  ...input
}: TextInputProps & { label?: string; error?: string | null; ref?: Ref<InputRef> }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      {label && (
        <Text style={[type.footnote, { color: t.muted, fontFamily: font.medium }]}>{label}</Text>
      )}
      <TextInput
        ref={ref}
        placeholderTextColor={t.faint}
        selectionColor={t.brand}
        cursorColor={t.brand}
        {...input}
        onFocus={(e) => {
          setFocused(true);
          input.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          input.onBlur?.(e);
        }}
        style={[styles.field, { borderColor: error ? t.bad : focused ? t.brand : t.line }, style]}
      />
      {error && <Text style={[type.footnote, { color: t.bad }]}>{error}</Text>}
    </View>
  );
}

export function EmptyState(props: { icon: LucideIcon; title: string; body: string }) {
  const Icon = props.icon;
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon size={26} color={t.brand} strokeWidth={2} />
      </View>
      <Text style={[type.headline, { color: t.ink, textAlign: 'center' }]}>{props.title}</Text>
      <Text style={[type.callout, { color: t.muted, textAlign: 'center' }]}>{props.body}</Text>
    </View>
  );
}

export function Screen({ children }: { children: ReactNode }) {
  return <View style={{ flex: 1, backgroundColor: t.paper }}>{children}</View>;
}

/** Friday's mark, the same drawing as the app icon and the website's logo. */
export function Mark({ size = 32 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024">
      <Rect width={1024} height={1024} rx={232} fill={t.brand} />
      <Path
        d="M629.6 352.4 L415.4 352.4 L415.4 671.6"
        fill="none"
        stroke="#fff"
        strokeWidth={100.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx={587.6} cy={520.4} r={56.7} fill="#fff" />
    </Svg>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    gap: 8,
    borderRadius: radius.md,
    paddingHorizontal: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: t.card,
    borderColor: t.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    padding: 16,
  },
  group: {
    backgroundColor: t.card,
    borderColor: t.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  sectionTitle: { paddingHorizontal: 4 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: t.line, marginLeft: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 52,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  rowIcon: {
    width: 30,
    height: 30,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  field: {
    ...type.body,
    color: t.ink,
    backgroundColor: t.card,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 14,
    paddingVertical: 12,
    minHeight: 48,
  },
  empty: { alignItems: 'center', gap: 10, paddingHorizontal: 32, paddingTop: 72 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: t.brandSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
});
