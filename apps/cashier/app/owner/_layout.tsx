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
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSession } from '../../src/session';
import { c, r, t } from '../../src/theme';
import { T, useViewport } from '../../src/ui';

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
  const { compact, narrow } = useViewport();
  if (!owner || ownerUntil < Date.now()) return <Redirect href="/kiosk" />;

  const leave = () => {
    lock();
    router.replace('/kiosk');
  };

  const navItems = NAV.map(({ href, label, icon: Icon }) => {
    const on = href === '/owner' ? path === '/owner' : path.startsWith(href);
    return (
      <Pressable
        key={href}
        onPress={() => router.navigate(href as never)}
        accessibilityRole="link"
        accessibilityState={{ selected: on }}
        style={({ pressed }) => [
          st.item,
          compact && st.itemCompact,
          on && st.itemOn,
          pressed && !on && { backgroundColor: c.sunk },
        ]}
      >
        <Icon
          size={compact ? 18 : 22}
          color={on ? c.surface : c.ink2}
          weight={on ? 'fill' : 'regular'}
        />
        <Text
          style={[
            compact ? t.label : t.strong,
            compact && { fontSize: 14 },
            { color: on ? c.surface : c.ink },
          ]}
        >
          {label}
        </Text>
      </Pressable>
    );
  });

  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[st.screen, narrow && { flexDirection: 'column' }]}
    >
      {compact ? (
        <View style={st.topCompact}>
          <View style={st.topRow}>
            <T v="heading" style={{ flex: 1 }}>
              Back office
            </T>
            <Pressable
              onPress={leave}
              accessibilityRole="button"
              style={({ pressed }) => [st.leaveCompact, pressed && { backgroundColor: c.line }]}
            >
              <Storefront size={18} color={c.ink} />
              <Text style={[t.label, { fontSize: 14, color: c.ink }]}>Checkout</Text>
            </Pressable>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={st.tabsCompact}
          >
            {navItems}
          </ScrollView>
        </View>
      ) : (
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
            style={{ flex: 1 }}
          >
            {navItems}
          </ScrollView>
          <Pressable
            onPress={leave}
            accessibilityRole="button"
            style={({ pressed }) => [st.item, st.leave, pressed && { backgroundColor: c.line }]}
          >
            <Storefront size={22} color={c.ink2} />
            <Text style={[t.strong, { color: c.ink }]}>
              {narrow ? 'Checkout' : 'Back to checkout'}
            </Text>
          </Pressable>
        </View>
      )}
      <Animated.View key={path} entering={FadeIn.duration(140)} style={{ flex: 1 }}>
        <Slot />
      </Animated.View>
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
    gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.line,
  },
  topCompact: {
    backgroundColor: c.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.line,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
    gap: 10,
  },
  tabsCompact: {
    paddingHorizontal: 16,
    paddingBottom: 10,
    gap: 6,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    height: 48,
    borderRadius: r.s,
  },
  itemCompact: {
    gap: 6,
    paddingHorizontal: 12,
    height: 38,
    borderRadius: r.pill,
  },
  itemOn: { backgroundColor: c.ink },
  leave: { backgroundColor: c.sunk },
  leaveCompact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: c.sunk,
    borderRadius: r.pill,
    paddingHorizontal: 12,
    height: 36,
  },
});
