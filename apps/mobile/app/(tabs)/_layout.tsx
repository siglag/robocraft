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
import { type ColorValue, Text, View } from 'react-native';
import { useCall } from '../../src/call';
import { useClient, useServerEvents } from '../../src/client';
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
  return (
    <View style={{ marginRight: 16 }}>
      <IconButton
        icon={Phone}
        label="Call Friday"
        kind="primary"
        size={38}
        onPress={() => void call.startCall()}
        testID="call-friday"
      />
    </View>
  );
}

/**
 * The tabs as the website's pill nav: one rounded tray, the current tab a white pill with its
 * name, the others just icons. The white pill slides between tabs.
 */
function PillBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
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
        style={{
          flexDirection: 'row',
          backgroundColor: t.card,
          borderRadius: radius.pill,
          padding: 5,
          gap: 2,
          ...lift,
        }}
      >
        {state.routes.map((route, index) => {
          const options = descriptors[route.key]?.options;
          const focused = state.index === index;
          const label = options?.title ?? route.name;
          const color = focused ? t.ink : t.muted;
          const badge = options?.tabBarBadge;
          return (
            <Press
              key={route.key}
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
                if (!focused && !event.defaultPrevented) navigateToTab(route.key);
              }}
              style={{
                flexGrow: focused ? 3 : 1,
                flexBasis: 0,
                height: 46,
                borderRadius: radius.pill,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                backgroundColor: focused ? t.raised : 'transparent',
                ...(focused ? lift : null),
              }}
            >
              {options?.tabBarIcon?.({ focused, color, size: 22 })}
              {focused && (
                <Text
                  numberOfLines={1}
                  style={[type.footnote, { color: t.ink, fontFamily: font.semibold }]}
                >
                  {label}
                </Text>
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
          );
        })}
      </View>
    </View>
  );
}
