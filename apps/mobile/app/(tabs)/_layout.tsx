import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Tabs } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import {
  BrainIcon as Brain,
  TrayIcon as Inbox,
  type Icon as LucideIcon,
  ChatCircleIcon as MessageCircle,
  PhoneIcon as Phone,
  GearSixIcon as Settings,
  SquaresFourIcon as Squares,
  UsersIcon as Users,
} from 'phosphor-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { type ColorValue, Keyboard, type LayoutChangeEvent, Text, View } from 'react-native';
import Animated, {
  FadeIn,
  FadeOut,
  LinearTransition,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useCall } from '../../src/call';
import { useClient, useServerEvents } from '../../src/client';
import { haptic } from '../../src/haptics';
import { font, lift, radius, theme as t, type } from '../../src/theme';
import { IconButton, Press } from '../../src/ui';

const icon =
  (Icon: LucideIcon) =>
  ({ color, focused }: { color: ColorValue; focused: boolean }) => (
    <Icon size={21} color={color as string} weight={focused ? 'fill' : 'regular'} />
  );

export default function TabsLayout() {
  const { api } = useClient();
  const queryClient = useQueryClient();
  const approvals = useQuery({ queryKey: ['approvals'], queryFn: () => api.approvals('open') });
  useServerEvents((e) => {
    if (e.type === 'approval.requested' || e.type === 'approval.updated')
      void queryClient.invalidateQueries({ queryKey: ['approvals'] });
    if (e.type === 'onboarding.updated') queryClient.setQueryData(['onboarding'], e.progress);
  });
  const open = approvals.data?.length ?? 0;

  return (
    <Tabs
      tabBar={(props) => <PillBar {...props} />}
      screenOptions={{
        // Tabs are peers: switching never animates (it happens dozens of times a day).
        animation: 'none',
        headerStyle: { backgroundColor: t.paper },
        headerShadowVisible: false,
        headerTintColor: t.ink,
        headerTitleAlign: 'left',
        headerTitleStyle: { ...type.largeTitle, fontSize: 24, color: t.ink },
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: t.ink,
        tabBarInactiveTintColor: t.muted,
        sceneStyle: { backgroundColor: t.paper },
      }}
    >
      <Tabs.Screen name="today" options={{ title: 'Today', tabBarIcon: icon(Squares) }} />
      <Tabs.Screen
        name="chat"
        options={{
          title: 'Chat',
          tabBarIcon: icon(MessageCircle),
          headerTitle: () => <ChatTitle />,
          headerRight: () => <CallButton />,
        }}
      />
      <Tabs.Screen
        name="approvals"
        options={{
          title: 'Approvals',
          tabBarIcon: icon(Inbox),
          tabBarBadge: open > 0 ? open : undefined,
        }}
      />
      <Tabs.Screen name="market" options={{ title: 'Market', tabBarIcon: icon(Users) }} />
      <Tabs.Screen name="memory" options={{ title: 'Memory', tabBarIcon: icon(Brain) }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: icon(Settings) }} />
    </Tabs>
  );
}

/** "Friday" with a quiet status line: you can tell at a glance whether it can hear you. */
function ChatTitle() {
  const { connected } = useClient();
  return (
    <View>
      <Text style={[type.title, { color: t.ink }]}>Friday</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View
          style={{
            width: 7,
            height: 7,
            borderRadius: 4,
            backgroundColor: connected ? t.good : t.warn,
          }}
        />
        <Text style={[type.caption, { color: t.muted }]}>
          {connected ? 'Online' : 'Reconnecting…'}
        </Text>
      </View>
    </View>
  );
}

function CallButton() {
  const call = useCall();
  const busy = call.phase !== 'idle' && call.phase !== 'ended';
  return (
    <View style={{ marginRight: 16 }}>
      <IconButton
        icon={Phone}
        label="Call Friday"
        kind="primary"
        size={38}
        disabled={busy}
        onPress={() => void call.startCall()}
        testID="call-friday"
      />
    </View>
  );
}

const PILL_SPRING = { damping: 24, stiffness: 280, mass: 0.75 } as const;
const TAB_LAYOUT = LinearTransition.springify().damping(24).stiffness(280).mass(0.75);
const TRAY_PAD = 5;
const TRAY_GAP = 2;

/**
 * Computes exact pill `{ x, width }` for tab `index` from the tray width and known `flexGrow`
 * weights (3 for active, 1 for inactive), so switching tabs springs directly to the final rect
 * instead of bouncing through a stale unfocused layout frame.
 */
function pillRect(trayWidth: number, count: number, index: number) {
  const inner = trayWidth - TRAY_PAD * 2 - TRAY_GAP * Math.max(0, count - 1);
  if (inner <= 0 || count <= 0) return null;
  const totalWeight = count + 2; // one focused tab (3) + (count - 1) unfocused tabs (1)
  const unit = inner / totalWeight;
  return {
    x: TRAY_PAD + index * (unit + TRAY_GAP),
    width: unit * 3,
  };
}

/**
 * The tabs as the website's pill nav: one rounded tray, the current tab a white pill with its
 * name, the others just icons. The white active pill springs smoothly between tabs.
 */
function PillBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const trayWidthRef = useRef(0);
  const placed = useRef(false);
  const pillX = useSharedValue(0);
  const pillW = useSharedValue(0);
  const pillOpacity = useSharedValue(0);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardOpen(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardOpen(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  const syncPill = useCallback(
    (index: number, immediate = false) => {
      const rect = pillRect(trayWidthRef.current, state.routes.length, index);
      if (!rect) return;
      if (!placed.current || immediate) {
        placed.current = true;
        pillX.value = rect.x;
        pillW.value = rect.width;
        pillOpacity.value = 1;
        return;
      }
      pillX.value = withSpring(rect.x, PILL_SPRING);
      pillW.value = withSpring(rect.width, PILL_SPRING);
      pillOpacity.value = 1;
    },
    [state.routes.length, pillX, pillW, pillOpacity],
  );

  useEffect(() => {
    syncPill(state.index);
  }, [state.index, syncPill]);

  const onTrayLayout = (e: LayoutChangeEvent) => {
    const nextW = e.nativeEvent.layout.width;
    if (Math.abs(nextW - trayWidthRef.current) < 0.5) return;
    trayWidthRef.current = nextW;
    syncPill(state.index, true);
  };

  const pillStyle = useAnimatedStyle(() => ({
    opacity: pillOpacity.value,
    width: pillW.value,
    transform: [{ translateX: pillX.value }],
  }));

  if (keyboardOpen) return null;

  return (
    <View
      style={{
        backgroundColor: t.paper,
        paddingHorizontal: 16,
        paddingTop: 8,
        paddingBottom: Math.max(insets.bottom, 12),
      }}
    >
      <View
        accessibilityRole="tablist"
        onLayout={onTrayLayout}
        style={{
          position: 'relative',
          flexDirection: 'row',
          backgroundColor: t.card,
          borderRadius: radius.pill,
          padding: TRAY_PAD,
          gap: TRAY_GAP,
          ...lift,
        }}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              top: 5,
              bottom: 5,
              left: 0,
              borderRadius: radius.pill,
              backgroundColor: t.raised,
              ...lift,
            },
            pillStyle,
          ]}
        />
        {state.routes.map((route, index) => {
          const options = descriptors[route.key]?.options;
          const focused = state.index === index;
          const label = options?.title ?? route.name;
          const color = focused ? t.ink : t.muted;
          const badge = options?.tabBarBadge;
          return (
            <Animated.View
              key={route.key}
              layout={TAB_LAYOUT}
              style={{ flexGrow: focused ? 3 : 1, flexBasis: 0 }}
            >
              <Press
                accessibilityRole="tab"
                accessibilityLabel={badge ? `${label}, ${badge} waiting` : label}
                accessibilityState={{ selected: focused }}
                testID={`tab-${route.name}`}
                scaleTo={0.95}
                onPress={() => {
                  const event = emitter.emit({
                    type: 'tabPress',
                    target: route.key,
                    canPreventDefault: true,
                  });
                  if (!focused && !event.defaultPrevented) {
                    haptic.tick();
                    navigateToTab(route.key);
                  }
                }}
                style={{
                  height: 46,
                  borderRadius: radius.pill,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                }}
              >
                {options?.tabBarIcon?.({ focused, color, size: 22 })}
                {focused && (
                  <Animated.Text
                    entering={FadeIn.duration(160)}
                    exiting={FadeOut.duration(90)}
                    numberOfLines={1}
                    style={[type.footnote, { color: t.ink, fontFamily: font.semibold }]}
                  >
                    {label}
                  </Animated.Text>
                )}
                {badge !== undefined && (
                  <View
                    style={{
                      minWidth: 18,
                      height: 18,
                      borderRadius: 9,
                      paddingHorizontal: 5,
                      backgroundColor: t.ink,
                      alignItems: 'center',
                      justifyContent: 'center',
                      ...(focused ? null : { position: 'absolute', top: 4, right: '22%' }),
                    }}
                  >
                    <Text
                      style={[
                        type.caption,
                        { color: t.brandInk, fontFamily: font.bold, fontSize: 11 },
                      ]}
                    >
                      {badge}
                    </Text>
                  </View>
                )}
              </Press>
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
}
