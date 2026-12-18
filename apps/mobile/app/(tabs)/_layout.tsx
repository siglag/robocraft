import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Tabs } from 'expo-router';
import {
  BrainIcon as Brain,
  TrayIcon as Inbox,
  type Icon as LucideIcon,
  ChatCircleIcon as MessageCircle,
  PhoneIcon as Phone,
  GearSixIcon as Settings,
  UsersIcon as Users,
} from 'phosphor-react-native';
import { type ColorValue, Text, View } from 'react-native';
import { useCall } from '../../src/call';
import { useClient, useServerEvents } from '../../src/client';
import { font, theme as t, type } from '../../src/theme';
import { IconButton } from '../../src/ui';

const icon =
  (Icon: LucideIcon) =>
  ({ color, focused }: { color: ColorValue; focused: boolean }) => (
    <Icon size={23} color={color as string} weight={focused ? 'fill' : 'regular'} />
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
      screenOptions={{
        // Tabs are peers: switching never animates (it happens dozens of times a day).
        animation: 'none',
        headerStyle: { backgroundColor: t.paper },
        headerShadowVisible: false,
        headerTintColor: t.ink,
        headerTitleAlign: 'left',
        headerTitleStyle: { ...type.title, color: t.ink },
        tabBarHideOnKeyboard: true,
        tabBarStyle: { backgroundColor: t.paper, borderTopColor: t.line },
        tabBarActiveTintColor: t.ink,
        tabBarInactiveTintColor: t.faint,
        tabBarLabelStyle: { ...type.caption, fontFamily: font.medium },
        tabBarBadgeStyle: { backgroundColor: t.brand, color: t.brandInk, ...type.caption },
        sceneStyle: { backgroundColor: t.paper },
      }}
    >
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
