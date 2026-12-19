import { CaretRightIcon as ChevronRight, type Icon as LucideIcon } from 'phosphor-react-native';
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
import Svg, { Circle, Defs, Ellipse, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { EASE_OUT, font, lift, radius, theme as t, themed, type, useAppearance } from './theme';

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
/** Black for the one main action, white for the rest, teal for done (DESIGN.md). */
/** A function, so it reads the palette in use now (light or dark). */
const fill = (): Record<Kind, { bg: string; fg: string }> => ({
  primary: { bg: t.brand, fg: t.brandInk },
  secondary: { bg: t.raised, fg: t.ink },
  ghost: { bg: 'transparent', fg: t.ink },
  danger: { bg: t.badSoft, fg: t.bad },
  good: { bg: t.teal, fg: t.onSignal },
});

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
  const { bg, fg } = fill()[props.kind ?? 'primary'];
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
        { backgroundColor: bg, minHeight: props.size === 'lg' ? 52 : 44 },
        props.kind === 'secondary' && lift,
        props.style,
      ]}
    >
      {props.busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {Icon && <Icon size={18} color={fg} />}
          <Text style={[type.callout, { color: fg, fontFamily: font.semibold }]} numberOfLines={1}>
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
  const { bg, fg } = fill()[props.kind ?? 'ghost'];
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
        ...(props.kind === 'secondary' ? lift : null),
      }}
    >
      <Icon size={Math.round(size * 0.45)} color={fg} />
    </Press>
  );
}

/** A block of content on the page: a soft panel, like the website's. */
export function Block({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.block, style]}>{children}</View>;
}

/**
 * A titled group of rows: a title and a line of help above a panel, rows inside it with hairlines
 * between them, like the website's panels.
 */
export function Section(props: { title?: string; footer?: string; children: ReactNode }) {
  const rows = Children.toArray(props.children).filter(Boolean);
  return (
    <View style={{ gap: 6 }}>
      {props.title && (
        <Text style={[type.headline, { color: t.ink, fontSize: 17, letterSpacing: -0.3 }]}>
          {props.title}
        </Text>
      )}
      {props.footer && <Text style={[type.footnote, { color: t.muted }]}>{props.footer}</Text>}
      <View style={styles.group}>
        {rows.map((row, i) => (
          <View key={(row as { key?: string }).key ?? i}>
            {i > 0 && <View style={styles.divider} />}
            {row}
          </View>
        ))}
      </View>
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
  const body = (
    <>
      {Icon && <Icon size={20} color={props.destructive ? t.bad : (props.tint ?? t.muted)} />}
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
        <Icon size={24} color={t.ink} />
      </View>
      <Text style={[type.headline, { color: t.ink, textAlign: 'center' }]}>{props.title}</Text>
      <Text style={[type.callout, { color: t.muted, textAlign: 'center' }]}>{props.body}</Text>
    </View>
  );
}

export function Screen({ children }: { children: ReactNode }) {
  return (
    <View style={{ flex: 1, backgroundColor: t.paper }}>
      <Backdrop />
      {children}
    </View>
  );
}

/**
 * The page's soft light, the same as the website's: peach pooling in from the top right, blue
 * from the bottom left, a little lilac top left. Drawn once behind a page; off in Appearance.
 */
export function Backdrop() {
  const { backdrop } = useAppearance();
  if (!backdrop) return null;
  const glow = (id: string, color: string) => (
    <RadialGradient id={id} cx="50%" cy="50%" r="50%">
      <Stop offset="0" stopColor={color} />
      <Stop offset="0.7" stopColor={color} stopOpacity={0} />
    </RadialGradient>
  );
  return (
    <Svg
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      width="100%"
      height="100%"
      preserveAspectRatio="none"
      viewBox="0 0 100 100"
    >
      <Defs>
        {glow('a', t.glowA)}
        {glow('b', t.glowB)}
        {glow('c', t.glowC)}
      </Defs>
      <Ellipse cx="92" cy="-5" rx="65" ry="48" fill="url(#a)" />
      <Ellipse cx="-5" cy="105" rx="60" ry="45" fill="url(#b)" />
      <Ellipse cx="18" cy="0" rx="48" ry="36" fill="url(#c)" />
    </Svg>
  );
}

/** Friday's mark, the same drawing as the app icon and the website's logo. */
export function Mark({ size = 32 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 1024 1024">
      <Rect width={1024} height={1024} rx={232} fill={t.brand} />
      <Path
        d="M629.6 352.4 L415.4 352.4 L415.4 671.6"
        fill="none"
        stroke={t.brandInk}
        strokeWidth={100.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Circle cx={587.6} cy={520.4} r={56.7} fill={t.brandInk} />
    </Svg>
  );
}

const styles = themed(() => ({
  button: {
    flexDirection: 'row',
    gap: 8,
    borderRadius: radius.pill,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  block: {
    backgroundColor: t.card,
    borderRadius: radius.lg,
    padding: 18,
  },
  group: {
    marginTop: 6,
    backgroundColor: t.card,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: t.line, marginHorizontal: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 56,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  field: {
    ...type.body,
    color: t.ink,
    backgroundColor: t.raised,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 48,
  },
  empty: { alignItems: 'center', gap: 10, paddingHorizontal: 32, paddingTop: 72 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: t.raised,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
    ...lift,
  },
}));
