import { elapsed, workSummary } from '@friday/api-client';
import type { ActivityItem } from '@friday/contracts';
import {
  Ban,
  Check,
  ChevronRight,
  Hand,
  Hourglass,
  type LucideIcon,
  Wrench,
  X,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, View } from 'react-native';
import { haptic } from './haptics';
import { theme as t, type } from './theme';
import { Press } from './ui';

const STATUS: Record<
  Exclude<ActivityItem['status'], 'running'>,
  { icon: LucideIcon; color: string; label: string }
> = {
  done: { icon: Check, color: t.good, label: 'Done' },
  error: { icon: X, color: t.bad, label: 'Failed' },
  waiting: { icon: Hand, color: t.warn, label: 'Waiting for you' },
  background: { icon: Hourglass, color: t.muted, label: 'In the background' },
  cancelled: { icon: Ban, color: t.faint, label: 'Stopped' },
};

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

function Step({ item, now }: { item: ActivityItem; now: number }) {
  const ms = (item.endedAt ? Date.parse(item.endedAt) : now) - Date.parse(item.startedAt);
  const s = item.status === 'running' ? null : STATUS[item.status];
  return (
    <View style={{ flexDirection: 'row', gap: 10, paddingVertical: 6 }}>
      <View style={{ width: 16, alignItems: 'center', paddingTop: 2 }}>
        {s ? (
          <s.icon size={15} color={s.color} accessibilityLabel={s.label} />
        ) : (
          <ActivityIndicator size="small" color={t.brand} style={{ transform: [{ scale: 0.7 }] }} />
        )}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
          <Text style={[type.footnote, { color: t.ink, fontWeight: '600', flexShrink: 1 }]}>
            {item.title}
          </Text>
          {Number.isFinite(ms) && (
            <Text style={[type.caption, { color: t.faint, marginLeft: 'auto' }]}>
              {elapsed(ms)}
            </Text>
          )}
        </View>
        {item.detail && (
          <Text
            numberOfLines={2}
            style={{ fontFamily: 'monospace', fontSize: 12, lineHeight: 17, color: t.muted }}
          >
            {item.detail}
          </Text>
        )}
        {item.note && (
          <Text style={[type.caption, { color: item.status === 'error' ? t.bad : t.muted }]}>
            {item.note}
          </Text>
        )}
      </View>
    </View>
  );
}

/** Friday's steps on a turn: open while it works, folded into one tappable line afterwards. */
export function WorkLog({
  activity,
  live,
  durationMs,
}: {
  activity: readonly ActivityItem[];
  live?: boolean;
  durationMs?: number | undefined;
}) {
  const [open, setOpen] = useState(false);
  const now = useNow(!!live && activity.some((a) => a.status === 'running'));
  if (activity.length === 0) return null;
  const failed = activity.filter((a) => a.status === 'error').length;
  const expanded = live || open;
  return (
    <View style={{ marginBottom: 6 }}>
      {!live && (
        <Press
          onPress={() => {
            haptic.tick();
            setOpen((o) => !o);
          }}
          accessibilityState={{ expanded: open }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 4 }}
        >
          <ChevronRight
            size={14}
            color={t.muted}
            style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}
          />
          <Wrench size={12} color={t.muted} />
          <Text style={[type.footnote, { color: t.muted }]}>
            {workSummary(activity, durationMs)}
            {failed ? <Text style={{ color: t.bad }}> · {failed} failed</Text> : null}
          </Text>
        </Press>
      )}
      {expanded && (
        <View
          style={{
            borderLeftWidth: 1,
            borderLeftColor: t.line,
            paddingLeft: 10,
            marginLeft: live ? 2 : 6,
          }}
        >
          {activity.map((a) => (
            <Step key={a.id} item={a} now={now} />
          ))}
        </View>
      )}
    </View>
  );
}
