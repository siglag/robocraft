import { elapsed } from '@friday/api-client';
import type { ActivityItem } from '@friday/contracts';
import {
  RobotIcon as Bot,
  BrainIcon as Brain,
  CalendarDotsIcon as CalendarClock,
  CaretDownIcon as ChevronDown,
  CaretRightIcon as ChevronRight,
  GlobeIcon as Globe,
  HandIcon as Hand,
  HourglassIcon as Hourglass,
  KeyIcon as KeyRound,
  type Icon as LucideIcon,
  EnvelopeSimpleIcon as Mail,
  ChatCircleIcon as MessageCircle,
  MonitorIcon as Monitor,
  PackageIcon as Package,
  PhoneIcon as Phone,
  MagnifyingGlassIcon as Search,
  TerminalWindowIcon as SquareTerminal,
  UsersIcon as Users,
  WrenchIcon as Wrench,
  XIcon as X,
} from 'phosphor-react-native';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { haptic } from './haptics';
import { font, theme as t, themed, type } from './theme';
import { Press } from './ui';

/** Ticks once a second while `on`. */
export function useNow(on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

/** A tool's icon, from words in its id; any tool gets one. */
const ICONS: [RegExp, LucideIcon][] = [
  [/terminal|shell|command/, SquareTerminal],
  [/claude|subagent|agent/, Bot],
  [/research|search|lookup|find/, Search],
  [/mail|gmail/, Mail],
  [/whatsapp|discord|sms|message|chat/, MessageCircle],
  [/browser|web|page|site/, Globe],
  [/market|client|lead|competitor|contact/, Users],
  [/memory|remember|note/, Brain],
  [/stock|inventory|order|supplier/, Package],
  [/schedule|routine|calendar|remind/, CalendarClock],
  [/call|phone|ring/, Phone],
  [/desktop|window|app/, Monitor],
  [/vault|login|card/, KeyRound],
];
export const toolIcon = (toolId: string): LucideIcon =>
  ICONS.find(([re]) => re.test(toolId))?.[1] ?? Wrench;

/** Text that breathes while something runs (still under reduced motion). */
export function Shimmer({ text, style }: { text: string; style?: object }) {
  const reduced = useReducedMotion();
  return (
    <Animated.Text
      numberOfLines={1}
      style={[
        type.callout,
        { fontSize: 14, lineHeight: 19, color: t.ink },
        style,
        !reduced && {
          animationName: { '0%': { opacity: 1 }, '50%': { opacity: 0.4 }, '100%': { opacity: 1 } },
          animationDuration: 1600,
          animationIterationCount: 'infinite',
          animationTimingFunction: 'ease-in-out',
        },
      ]}
    >
      {text}
    </Animated.Text>
  );
}

function Row({ item }: { item: ActivityItem }) {
  const [open, setOpen] = useState(false);
  const Icon = toolIcon(item.toolId);
  const running = item.status === 'running';
  const failed = item.status === 'error';
  const Status = item.status === 'waiting' ? Hand : item.status === 'background' ? Hourglass : null;
  const ms = item.endedAt ? Date.parse(item.endedAt) - Date.parse(item.startedAt) : null;
  const more = !!(item.detail || item.note);
  return (
    <View>
      <Press
        disabled={!more}
        scaleTo={1}
        onPress={() => {
          haptic.tick();
          setOpen((o) => !o);
        }}
        style={styles.row}
        accessibilityState={{ expanded: open }}
      >
        <View style={styles.icon}>
          {failed ? (
            <X size={12} color={t.bad} weight="bold" />
          ) : (
            <Icon size={14} color={running ? t.ink : t.muted} />
          )}
        </View>
        {running ? (
          <Shimmer
            style={{ flexShrink: 1 }}
            text={item.detail ? `${item.title}  ${item.detail}` : item.title}
          />
        ) : (
          <Text numberOfLines={1} style={[styles.label, failed && { color: t.bad }]}>
            {item.title}
            {item.detail ? <Text style={styles.inlineDetail}>{`  ${item.detail}`}</Text> : null}
          </Text>
        )}
        {Status && (
          <View style={{ marginLeft: 6 }}>
            <Status size={12} color={t.warn} />
          </View>
        )}
        {ms !== null && <Text style={styles.time}>{elapsed(ms)}</Text>}
      </Press>
      {open && (
        <View style={styles.detail}>
          <Text style={styles.toolId}>{item.toolId}</Text>
          {item.detail && (
            <Text selectable style={styles.mono}>
              {item.detail}
            </Text>
          )}
          {item.note && (
            <Text style={[styles.mono, { color: failed ? t.bad : t.muted }]}>{item.note}</Text>
          )}
        </View>
      )}
    </View>
  );
}

/**
 * Friday's work on a turn, under one fold: "Working for 12s" while it runs (open), then
 * "Worked for 1m 31s · 3 steps" (folded, tap to open).
 */
export function TurnWork({
  activity,
  live,
  startedAt,
  durationMs,
  status,
}: {
  activity: readonly ActivityItem[];
  live?: boolean;
  startedAt?: string;
  durationMs?: number | undefined;
  /** While live and no step is running: "Thinking", "Writing". */
  status?: string | undefined;
}) {
  const [open, setOpen] = useState(false);
  const now = useNow(!!live);
  if (!live && activity.length === 0) return null;
  const expanded = live || open;
  const failed = activity.filter((a) => a.status === 'error').length;
  const steps = `${activity.length} ${activity.length === 1 ? 'step' : 'steps'}`;
  const label = live
    ? `Working for ${elapsed(now - Date.parse(startedAt ?? new Date().toISOString()))}`
    : `Worked for ${elapsed(durationMs ?? 0)} · ${steps}`;
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const running = activity.some((a) => a.status === 'running');
  return (
    <View style={{ marginBottom: 8 }}>
      <Press
        scaleTo={1}
        disabled={live}
        onPress={() => {
          haptic.tick();
          setOpen((o) => !o);
        }}
        style={styles.fold}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={label}
      >
        <Chevron size={12} color={t.muted} />
        <Text style={styles.foldLabel}>
          {label}
          {failed ? <Text style={{ color: t.bad }}>{` · ${failed} failed`}</Text> : null}
        </Text>
      </Press>
      {expanded && (activity.length > 0 || (live && status)) && (
        <ScrollView
          style={{ maxHeight: 256 }}
          nestedScrollEnabled
          contentContainerStyle={{ paddingTop: 4 }}
        >
          {activity.map((a) => (
            <Row key={a.id} item={a} />
          ))}
          {live && !running && status && (
            <View style={styles.row}>
              <View style={styles.icon}>
                <View style={styles.dot} />
              </View>
              <Shimmer style={{ color: t.muted }} text={status} />
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}

const styles = themed(() => ({
  fold: {
    height: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: t.line,
  },
  foldLabel: {
    flexShrink: 1,
    fontFamily: font.medium,
    fontSize: 14,
    lineHeight: 19,
    color: t.muted,
    fontVariant: ['tabular-nums'],
  },
  row: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 2 },
  icon: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
  label: { flexShrink: 1, fontFamily: font.regular, fontSize: 14, lineHeight: 19, color: t.muted },
  inlineDetail: { fontFamily: font.mono, fontSize: 12, color: t.faint },
  time: {
    marginLeft: 'auto',
    paddingLeft: 8,
    fontFamily: font.regular,
    fontSize: 12,
    color: t.faint,
    fontVariant: ['tabular-nums'],
  },
  detail: {
    marginLeft: 32,
    marginBottom: 6,
    padding: 10,
    gap: 6,
    borderRadius: 12,
    backgroundColor: t.card,
  },
  toolId: { fontFamily: font.medium, fontSize: 11, color: t.faint },
  mono: { fontFamily: font.mono, fontSize: 12, lineHeight: 18, color: t.ink },
  dot: { width: 5, height: 5, borderRadius: 3, backgroundColor: t.muted },
}));
