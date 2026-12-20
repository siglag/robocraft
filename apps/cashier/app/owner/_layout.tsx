import { Redirect, router, Slot, usePathname } from 'expo-router';
import {
  ChartLineUp,
  ChatCircleText,
  GearSix,
  IdentificationBadge,
  Package,
  Receipt,
  Sparkle,
  Storefront,
  Users,
} from 'phosphor-react-native';
import type { ComponentType } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSession } from '../../src/session';
import { c, r, t } from '../../src/theme';
import { T } from '../../src/ui';

type Icon = ComponentType<{ size?: number; color?: string; weight?: 'regular' | 'fill' | 'bold' }>;
const NAV: { href: string; label: string; icon: Icon }[] = [
  { href: '/owner', label: 'Overview', icon: ChartLineUp },
  { href: '/owner/stock', label: 'Stock', icon: Package },
  { href: '/owner/sales', label: 'Sales', icon: Receipt },
  { href: '/owner/customers', label: 'Customers', icon: Users },
  { href: '/owner/staff', label: 'Staff', icon: IdentificationBadge },
  { href: '/owner/feedback', label: 'Feedback', icon: ChatCircleText },
  { href: '/owner/friday', label: 'Friday', icon: Sparkle },
  { href: '/owner/settings', label: 'Settings', icon: GearSix },
];

/** The back office: only while the owner has it unlocked. */
export default function OwnerLayout() {
  const { owner, ownerUntil, lock } = useSession();
  const path = usePathname();
  const narrow = useWindowDimensions().width < 900;
  if (!owner || ownerUntil < Date.now()) return <Redirect href="/kiosk" />;

  const leave = () => {
    lock();
    router.replace('/kiosk');
  };

  return (
    <SafeAreaView style={[st.screen, narrow && { flexDirection: 'column' }]}>
      <View style={[st.rail, narrow && st.railNarrow]}>
        {!narrow ? (
          <T v="heading" style={{ paddingHorizontal: 14, paddingBottom: 14 }}>
            Back office
          </T>
        ) : null}
        <ScrollView
          horizontal={narrow}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 4 }}
          style={{ flexGrow: narrow ? 0 : 1 }}
        >
          {NAV.map(({ href, label, icon: Icon }) => {
            const on = href === '/owner' ? path === '/owner' : path.startsWith(href);
            return (
              <Pressable
                key={href}
                onPress={() => router.navigate(href as never)}
                accessibilityRole="link"
                accessibilityState={{ selected: on }}
                style={({ pressed }) => [
                  st.item,
                  on && st.itemOn,
                  pressed && !on && { backgroundColor: c.sunk },
                ]}
              >
                <Icon size={22} color={on ? c.surface : c.ink2} weight={on ? 'fill' : 'regular'} />
                <Text style={[t.strong, { color: on ? c.surface : c.ink }]}>{label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
        <Pressable
          onPress={leave}
          style={({ pressed }) => [st.item, st.leave, pressed && { backgroundColor: c.line }]}
        >
          <Storefront size={22} color={c.ink2} />
          <Text style={[t.strong, { color: c.ink }]}>
            {narrow ? 'Checkout' : 'Back to checkout'}
          </Text>
        </Pressable>
      </View>
      <View style={{ flex: 1 }}>
        <Slot />
      </View>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, flexDirection: 'row', backgroundColor: c.ground },
  rail: { width: 250, padding: 16, paddingTop: 28, backgroundColor: c.surface, gap: 6 },
  railNarrow: {
    width: 'auto',
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 12,
    paddingVertical: 10,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    height: 48,
    borderRadius: r.s,
  },
  itemOn: { backgroundColor: c.ink },
  leave: { backgroundColor: c.sunk },
});
