import type { ApprovalDto, OverviewDto, OverviewHour } from '@friday/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import {
  ArrowUpRightIcon as ArrowUpRight,
  CheckIcon as Check,
  XIcon as X,
} from 'phosphor-react-native';
import { type ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Animated, { Easing, FadeIn, LinearTransition } from 'react-native-reanimated';
import Svg, { Circle, Defs, Mask, Rect } from 'react-native-svg';
import { useClient } from '../../src/client';
import { ago, family, pct } from '../../src/format';
import { haptic } from '../../src/haptics';
import { EASE_OUT, font, lift, radius, theme as t, themed, type } from '../../src/theme';
import { Backdrop, IconButton, Press } from '../../src/ui';

/** Panels fade in once their numbers arrive, on the strong ease-out. */
const appear = FadeIn.duration(240).easing(Easing.bezier(0.23, 1, 0.32, 1));

/**
 * The home dashboard, as on the website: today's numbers, what is waiting on you, Friday's last
 * 24 hours and the week. Everything comes from the account's own records (GET /overview).
 */
export default function Today() {
  const { api } = useClient();
  const queryClient = useQueryClient();
  const overview = useQuery({
    queryKey: ['overview'],
    queryFn: api.overview,
    refetchInterval: 30_000,
  });
  const open = useQuery({ queryKey: ['approvals'], queryFn: () => api.approvals('open') });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['overview'] });
    void queryClient.invalidateQueries({ queryKey: ['approvals'] });
  };
  const o = overview.data;

  return (
    <View style={{ flex: 1, backgroundColor: t.paper }}>
      <Backdrop />
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 16 }}
        refreshControl={
          <RefreshControl
            refreshing={overview.isRefetching}
            onRefresh={refresh}
            tintColor={t.muted}
            colors={[t.brand]}
            progressBackgroundColor={t.raised}
          />
        }
      >
        {o ? <Stats o={o} /> : <Placeholder height={236} />}
        <Waiting items={open.data} />
        {o ? <Day hours={o.hours} /> : <Placeholder height={220} />}
        {o ? <Week o={o} /> : <Placeholder height={260} />}
      </ScrollView>
    </View>
  );
}

function Placeholder({ height }: { height: number }) {
  return <View style={[styles.panel, { height, opacity: 0.6 }]} />;
}

function Panel(props: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Animated.View entering={appear} style={styles.panel}>
      <View style={styles.head}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={[type.headline, { color: t.ink, fontSize: 18, letterSpacing: -0.4 }]}>
            {props.title}
          </Text>
          {props.subtitle && (
            <Text style={[type.footnote, { color: t.muted }]}>{props.subtitle}</Text>
          )}
        </View>
        {props.action}
      </View>
      {props.children}
    </Animated.View>
  );
}

/** A thin bar for a share: the signal colour on a quiet track. */
function Meter({ value, color }: { value: number | null; color: string }) {
  const width = `${Math.round(Math.min(1, Math.max(0, value ?? 0)) * 100)}%` as const;
  return (
    <View style={styles.track} accessibilityRole="progressbar">
      <Animated.View
        style={{
          width,
          height: '100%',
          borderRadius: radius.pill,
          backgroundColor: color,
          transitionProperty: 'width',
          transitionDuration: 600,
          transitionTimingFunction: EASE_OUT,
        }}
      />
    </View>
  );
}

/** Today against yesterday, as a small chip: green when up, red when down. */
function Delta({ now, before }: { now: number; before: number }) {
  if (now === before) return null;
  const up = now > before;
  const text =
    before === 0 ? `+${now}` : `${up ? '+' : ''}${Math.round(((now - before) / before) * 100)}%`;
  return (
    <View style={[styles.delta, { backgroundColor: up ? t.mint : t.badSoft }]}>
      <Text style={[type.caption, { color: up ? t.good : t.bad, fontFamily: font.semibold }]}>
        {text}
      </Text>
    </View>
  );
}

function Stats({ o }: { o: OverviewDto }) {
  const rows = [
    {
      key: 'done',
      value: o.done.today,
      before: o.done.yesterday,
      label: 'Done today',
      meter: 'Worked first time',
      rate: o.done.successRate,
      color: t.lime,
    },
    {
      key: 'sent',
      value: o.sent.today,
      before: o.sent.yesterday,
      label: 'Messages sent',
      meter: 'Approved by you',
      rate: o.sent.approvedRate,
      color: t.teal,
    },
    {
      key: 'clients',
      value: o.clients.today,
      before: o.clients.yesterday,
      label: o.clients.total === 1 ? 'Client' : 'Clients',
      meter: 'In touch this week',
      rate: o.clients.contactedRate,
      color: t.sky,
    },
  ];
  return (
    <Animated.View entering={appear} style={styles.panel}>
      {rows.map((r, i) => (
        <View key={r.key} style={[{ gap: 10 }, i > 0 && styles.divided]}>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 10 }}>
            <Text style={[type.display, { color: t.ink, fontVariant: ['tabular-nums'] }]}>
              {r.key === 'clients' ? o.clients.total : r.value}
            </Text>
            <Text style={[type.callout, { color: t.muted, flex: 1, marginBottom: 6 }]}>
              {r.label}
            </Text>
            <View style={{ marginBottom: 8 }}>
              <Delta now={r.value} before={r.before} />
            </View>
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={[type.footnote, { color: t.muted }]}>{r.meter}</Text>
            <Text style={[type.footnote, { color: t.ink, fontFamily: font.semibold }]}>
              {pct(r.rate)}
            </Text>
          </View>
          <Meter value={r.rate} color={r.color} />
        </View>
      ))}
    </Animated.View>
  );
}

/** Rotating tints, read when drawn so they follow the theme. */
const tints = () => [t.mint, t.limeSoft, t.skySoft];
const signed = (a: ApprovalDto) =>
  a.riskTier === 'T2_FINANCIAL' || a.riskTier === 'T3_LEGAL_IRREVERSIBLE';

function Waiting({ items }: { items: ApprovalDto[] | undefined }) {
  const { api } = useClient();
  const queryClient = useQueryClient();
  const list = items ?? [];
  const [open, setOpen] = useState<string | null>(null);
  const [flash, setFlash] = useState<Record<string, 'Approved' | 'Rejected'>>({});
  const decide = useMutation({
    mutationFn: (v: { id: string; d: 'approve' | 'reject' }) => api.decide(v.id, v.d, 'app'),
    onSuccess: (_, v) => {
      v.d === 'approve' ? haptic.success() : haptic.firm();
      setFlash((f) => ({ ...f, [v.id]: v.d === 'approve' ? 'Approved' : 'Rejected' }));
      // Hold the green check for a beat, then let the list catch up.
      setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ['approvals'] });
        void queryClient.invalidateQueries({ queryKey: ['overview'] });
      }, 700);
    },
    onError: (e) => Alert.alert('Could not do that', e instanceof Error ? e.message : ''),
  });
  return (
    <Panel
      title="Waiting on you"
      subtitle={
        items === undefined
          ? ' '
          : list.length === 0
            ? 'Nothing right now'
            : `${list.length} ${list.length === 1 ? 'thing' : 'things'} to look at`
      }
      action={
        <IconButton
          icon={ArrowUpRight}
          label="Open approvals"
          kind="secondary"
          size={36}
          onPress={() => router.push('/approvals')}
        />
      }
    >
      {list.length === 0 && items !== undefined ? (
        <View style={styles.clear}>
          <View style={styles.clearIcon}>
            <Check size={18} color={t.ink} weight="bold" />
          </View>
          <Text style={[type.callout, { color: t.muted, flex: 1 }]}>
            Friday asks here before it sends, spends or does anything it can't undo.
          </Text>
        </View>
      ) : (
        <View style={{ gap: 10 }}>
          {list.slice(0, 4).map((a, i) => (
            <Tile
              key={a.id}
              a={a}
              tint={tints()[i % 3] ?? t.mint}
              expanded={open === a.id}
              flash={flash[a.id]}
              busy={decide.isPending && decide.variables?.id === a.id}
              onToggle={() => {
                haptic.tick();
                setOpen(open === a.id ? null : a.id);
              }}
              onDecide={(d) => decide.mutate({ id: a.id, d })}
            />
          ))}
        </View>
      )}
    </Panel>
  );
}

/** The notch: a 27px circle cut 24px in from the top-right corner; the 44px button sits in it. */
const NOTCH = { r: 27, inset: 24, button: 44 };

/**
 * A waiting item as a notched tile, the same as the website: the yes button nested in the cut-out
 * corner, the age large, two lines of the draft. Tap the tile to read all of it and to say no.
 */
function Tile({
  a,
  tint,
  expanded,
  flash,
  busy,
  onToggle,
  onDecide,
}: {
  a: ApprovalDto;
  tint: string;
  expanded: boolean;
  flash: 'Approved' | 'Rejected' | undefined;
  busy: boolean;
  onToggle: () => void;
  onDecide: (d: 'approve' | 'reject') => void;
}) {
  const [box, setBox] = useState({ w: 0, h: 0 });
  const f = family(a.toolId);
  const Icon = f.icon;
  const field = (re: RegExp) => a.details?.find((d) => re.test(d.label))?.value;
  const to = field(/^(to|recipient|chat|contact|phone|email|name)$/i);
  const subject = field(/^subject$/i);
  const body = field(/^(text|message|body|content|caption)$/i) ?? subject ?? a.summary;
  const approved = flash === 'Approved';
  const fillColor = approved ? t.mint : flash === 'Rejected' ? t.subtle : tint;
  const mask = `notch-${a.id}`;
  const message = a.riskTier === 'T1_MESSAGE';
  return (
    <Animated.View layout={LinearTransition.duration(220).easing(Easing.bezier(0.23, 1, 0.32, 1))}>
      <View
        onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      >
        {box.w > 0 && (
          <Svg pointerEvents="none" width={box.w} height={box.h} style={StyleSheet.absoluteFill}>
            <Defs>
              <Mask id={mask}>
                <Rect width={box.w} height={box.h} fill="#fff" />
                <Circle cx={box.w - NOTCH.inset} cy={NOTCH.inset} r={NOTCH.r} fill="#000" />
              </Mask>
            </Defs>
            <Rect width={box.w} height={box.h} rx={24} fill={fillColor} mask={`url(#${mask})`} />
          </Svg>
        )}
        <Press
          accessibilityLabel={`${to ?? f.label}. ${body}`}
          accessibilityState={{ expanded }}
          accessibilityHint={expanded ? 'Shows less' : 'Shows all of it'}
          scaleTo={0.99}
          onPress={onToggle}
          style={styles.tile}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 48 }}>
            <View style={styles.icon}>
              <Icon size={17} color={t.ink} />
            </View>
            <Text
              numberOfLines={1}
              style={[type.callout, { color: t.ink, fontFamily: font.semibold, flex: 1 }]}
            >
              {to ?? f.label}
            </Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 12 }}>
            <View style={{ flex: 1 }}>
              {subject && subject !== body && (
                <Text style={[type.footnote, { color: t.ink, fontFamily: font.semibold }]}>
                  {subject}
                </Text>
              )}
              <Text
                numberOfLines={expanded ? undefined : 2}
                style={[type.footnote, { color: t.muted, lineHeight: 19 }]}
              >
                {body}
              </Text>
            </View>
            <Text style={[type.title, styles.age]}>
              {a.amount !== null ? `${Math.round(a.amount)}` : ago(a.createdAt)}
              {a.amount !== null && (
                <Text style={[type.caption, { color: t.muted }]}> {a.currency}</Text>
              )}
            </Text>
          </View>
        </Press>
        {expanded && (
          <Animated.View
            entering={appear}
            style={{
              flexDirection: 'row',
              gap: 8,
              paddingHorizontal: 14,
              paddingBottom: 14,
              marginTop: -2,
            }}
          >
            <Press
              accessibilityLabel="Not this one"
              disabled={busy || !!flash}
              onPress={() => onDecide('reject')}
              style={styles.chip}
            >
              <X size={14} color={t.muted} />
              <Text style={[type.footnote, { color: t.muted }]}>Not this one</Text>
            </Press>
            <Press
              accessibilityLabel="All details"
              onPress={() => router.push('/approvals')}
              style={styles.chip}
            >
              <ArrowUpRight size={14} color={t.muted} />
              <Text style={[type.footnote, { color: t.muted }]}>All details</Text>
            </Press>
          </Animated.View>
        )}
      </View>
      {signed(a) ? (
        <Press
          accessibilityLabel="Review and sign"
          scaleTo={0.92}
          onPress={() => router.push('/approvals')}
          style={[styles.notchButton, { backgroundColor: t.brand }]}
        >
          <ArrowUpRight size={18} color={t.brandInk} />
        </Press>
      ) : (
        <Press
          accessibilityLabel={
            approved ? (message ? 'Sent' : 'Approved') : message ? 'Approve and send' : 'Approve'
          }
          accessibilityState={{ busy, disabled: busy || !!flash }}
          disabled={busy || !!flash}
          scaleTo={0.92}
          onPress={() => onDecide('approve')}
          style={[styles.notchButton, { backgroundColor: approved ? t.teal : t.brand, opacity: 1 }]}
        >
          {busy ? (
            <ActivityIndicator size="small" color={t.brandInk} />
          ) : (
            <Check size={18} weight="bold" color={approved ? t.onSignal : t.brandInk} />
          )}
        </Press>
      )}
    </Animated.View>
  );
}

/** The last 24 hours as paired bars: teal for work Friday finished, ink for your messages. */
function Day({ hours }: { hours: OverviewHour[] }) {
  const [width, setWidth] = useState(0);
  const height = 120;
  const max = Math.max(1, ...hours.map((h) => Math.max(h.done, h.yours)));
  const done = hours.reduce((n, h) => n + h.done, 0);
  const slot = width / Math.max(1, hours.length);
  const bar = Math.max(2, Math.min(6, slot / 3));
  const labels = hours.map((h, i) => ({ i, at: new Date(h.at) })).filter(({ i }) => i % 6 === 0);
  return (
    <Panel title="Friday's day" subtitle={`${done} done · last 24 hours`}>
      <View style={{ flexDirection: 'row', gap: 14 }}>
        <Legend color={t.teal} label="Done by Friday" />
        <Legend color={t.ink} label="From you" />
      </View>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height }}>
        {width > 0 && (
          <Svg
            width={width}
            height={height}
            accessibilityLabel={`${done} steps done in the last day`}
          >
            {hours.flatMap((h, i) => {
              const x = i * slot + slot / 2;
              const tall = (n: number) => Math.max(2, (n / max) * (height - 8));
              return [
                <Rect
                  key={`${h.at}:done`}
                  x={x - bar - 0.5}
                  y={height - tall(h.done)}
                  width={bar}
                  height={tall(h.done)}
                  rx={bar / 2}
                  fill={h.done ? t.teal : t.subtle}
                />,
                <Rect
                  key={`${h.at}:yours`}
                  x={x + 0.5}
                  y={height - tall(h.yours)}
                  width={bar}
                  height={tall(h.yours)}
                  rx={bar / 2}
                  fill={h.yours ? t.ink : t.subtle}
                />,
              ];
            })}
          </Svg>
        )}
      </View>
      <View style={{ flexDirection: 'row' }}>
        {labels.map(({ i, at }) => (
          <Text key={i} style={[type.caption, { color: t.faint, flex: 1 }]}>
            {at.toLocaleTimeString(undefined, {
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            })}
          </Text>
        ))}
      </View>
    </Panel>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <View style={{ width: 12, height: 3, borderRadius: 2, backgroundColor: color }} />
      <Text style={[type.caption, { color: t.muted }]}>{label}</Text>
    </View>
  );
}

function Week({ o }: { o: OverviewDto }) {
  const week = o.days.slice(-7);
  const done = week.reduce((n, d) => n + d.done, 0);
  const sent = week.reduce((n, d) => n + d.sent, 0);
  const top = o.work.slice(0, 3);
  const most = Math.max(1, ...top.map((w) => w.count));
  return (
    <Panel title="This week" subtitle={`${o.work.length} kinds of work · last 7 days`}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 8 }}>
        <Text style={[type.display, { color: t.ink, fontSize: 52, lineHeight: 56 }]}>{done}</Text>
        <Text style={[type.title, { color: t.muted, fontFamily: font.regular, marginBottom: 6 }]}>
          done
        </Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <Figure value={sent} label="Messages sent for you" />
        <Figure value={o.decided} label="Approvals you answered" />
      </View>
      {top.length > 0 && (
        <View style={[styles.inset, { gap: 14 }]}>
          {top.map((w) => {
            const f = family(w.family);
            const Icon = f.icon;
            return (
              <View key={w.family} style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <Icon size={16} color={t.ink} />
                  <Text style={[type.callout, { color: t.ink, flex: 1 }]}>{f.label}</Text>
                  <Text style={[type.callout, { color: t.ink, fontFamily: font.semibold }]}>
                    {w.count}
                  </Text>
                </View>
                <Meter value={w.count / most} color={t.teal} />
              </View>
            );
          })}
        </View>
      )}
    </Panel>
  );
}

function Figure({ value, label }: { value: number; label: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <Text style={[type.largeTitle, { color: t.ink }]}>{value}</Text>
      <Text style={[type.footnote, { color: t.muted }]}>{label}</Text>
    </View>
  );
}

const styles = themed(() => ({
  panel: {
    backgroundColor: t.card,
    borderRadius: radius.lg,
    padding: 18,
    gap: 16,
  },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  divided: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: t.line,
    paddingTop: 16,
  },
  track: {
    height: 6,
    borderRadius: radius.pill,
    backgroundColor: t.subtle,
    overflow: 'hidden',
  },
  delta: { borderRadius: radius.pill, paddingHorizontal: 8, paddingVertical: 2 },
  tile: { padding: 14, paddingRight: 16, gap: 12 },
  age: {
    color: t.ink,
    fontFamily: font.regular,
    fontSize: 24,
    lineHeight: 26,
    letterSpacing: -0.6,
    fontVariant: ['tabular-nums'],
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 32,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    backgroundColor: t.raised,
  },
  notchButton: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: t.raised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clear: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  clearIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: t.raised,
    alignItems: 'center',
    justifyContent: 'center',
    ...lift,
  },
  inset: { backgroundColor: t.raised, borderRadius: radius.md, padding: 16 },
}));
