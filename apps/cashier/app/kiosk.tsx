import { useQuery } from '@tanstack/react-query';
import {
  LockSimple,
  MagnifyingGlass,
  Minus,
  Plus,
  ShoppingBag,
  Sparkle,
  X,
} from 'phosphor-react-native';
import { useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, {
  FadeInDown,
  FadeOutDown,
  FadeOutUp,
  LinearTransition,
} from 'react-native-reanimated';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApi } from '../src/api';
import { money } from '../src/format';
import { useLastActivity } from '../src/live';
import { PaySheet } from '../src/pay';
import { c, f, lift, r, t } from '../src/theme';
import type { Product } from '../src/types';
import { Chips, ErrorNote, Loading, Sheet, T, useViewport } from '../src/ui';
import { UnlockSheet } from '../src/unlock';

export type Basket = Map<string, number>;

/** The self checkout: customers tap what they took, check the basket and pay. */
export default function Kiosk() {
  const api = useApi();
  const { width, compact, narrow } = useViewport();
  const insets = useSafeAreaInsets();
  const wide = !narrow;
  const shop = useQuery({ queryKey: ['shop'], queryFn: api.shop });
  const catalog = useQuery({
    queryKey: ['catalog'],
    queryFn: api.catalog,
    refetchInterval: 60_000,
  });
  const [category, setCategory] = useState('all');
  const [search, setSearch] = useState('');
  const [basket, setBasket] = useState<Basket>(new Map());
  const [paying, setPaying] = useState(false);
  const [owner, setOwner] = useState(false);
  const [basketOpen, setBasketOpen] = useState(false);
  const currency = shop.data?.currency ?? 'JOD';

  const products = catalog.data?.products ?? [];
  const byId = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);
  const shown = products.filter(
    (p) =>
      (category === 'all' || p.category === category) &&
      (!search.trim() || p.name.toLowerCase().includes(search.trim().toLowerCase())),
  );
  const lines = [...basket].flatMap(([id, qty]) => {
    const p = byId.get(id);
    return p ? [{ p, qty }] : [];
  });
  const count = lines.reduce((s, l) => s + l.qty, 0);
  const total = Math.round(lines.reduce((s, l) => s + l.p.price * l.qty, 0) * 1000) / 1000;

  // Keep the basket honest when stock changes under it (someone else bought the last one).
  useEffect(() => {
    setBasket((b) => {
      let changed = false;
      const next = new Map(b);
      for (const [id, qty] of b) {
        const p = byId.get(id);
        const cap = p ? Math.max(0, p.stock) : 0;
        if (qty > cap) {
          changed = true;
          if (cap === 0) next.delete(id);
          else next.set(id, cap);
        }
      }
      return changed ? next : b;
    });
  }, [byId]);

  const add = (p: Product, by = 1) =>
    setBasket((b) => {
      const next = new Map(b);
      const qty = Math.min(p.stock, (b.get(p.id) ?? 0) + by);
      if (qty <= 0) next.delete(p.id);
      else next.set(p.id, qty);
      return next;
    });

  const columns = wide
    ? Math.max(2, Math.floor((width - 380) / 195))
    : compact
      ? 2
      : Math.max(3, Math.floor(width / 200));

  const searchBox = (
    <View style={[st.search, compact && st.searchCompact]}>
      <MagnifyingGlass size={compact ? 18 : 20} color={c.ink3} />
      <TextInput
        value={search}
        onChangeText={setSearch}
        placeholder="Search items"
        placeholderTextColor={c.ink3}
        style={[st.searchInput, compact && { height: 44, fontSize: 15 }]}
        returnKeyType="search"
      />
      {search.length > 0 ? (
        <Pressable
          onPress={() => setSearch('')}
          accessibilityLabel="Clear search"
          hitSlop={8}
          style={st.searchClear}
        >
          <X size={14} color={c.ink2} weight="bold" />
        </Pressable>
      ) : null}
    </View>
  );

  return (
    <SafeAreaView style={st.screen} edges={['top', 'left', 'right']}>
      <View style={[st.shelf, compact && { gap: 10 }, wide && { paddingRight: 12 }]}>
        <View style={[st.headWrap, compact && st.headWrapCompact]}>
          <View style={st.head}>
            <View style={{ flex: 1, gap: 2 }}>
              <T v="title" lines={1} style={compact ? { fontSize: 22, lineHeight: 27 } : undefined}>
                {shop.data?.name ?? ' '}
              </T>
              <T v="small" color={c.ink2} lines={1}>
                Tap what you're taking, then pay.
              </T>
            </View>
            {!compact ? searchBox : null}
            <Pressable
              onPress={() => setOwner(true)}
              accessibilityRole="button"
              accessibilityLabel="Owner"
              style={({ pressed }) => [
                st.lock,
                compact && st.lockCompact,
                pressed && { backgroundColor: c.line },
              ]}
            >
              <LockSimple size={compact ? 20 : 22} color={c.ink2} />
            </Pressable>
          </View>
          {compact ? searchBox : null}
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ paddingHorizontal: compact ? 16 : 24 }}
        >
          <Chips
            wrap={false}
            value={category}
            onChange={setCategory}
            options={[
              { value: 'all', label: 'Everything' },
              ...(catalog.data?.categories ?? []).map((x) => ({ value: x, label: x })),
            ]}
          />
        </ScrollView>
        {catalog.isLoading ? (
          <Loading />
        ) : catalog.error ? (
          <View style={{ padding: compact ? 16 : 24 }}>
            <ErrorNote error={catalog.error} />
          </View>
        ) : (
          <FlatList
            key={columns}
            // Blank cells keep the last row's tiles the same width as the rest.
            data={[
              ...shown,
              ...Array<null>((columns - (shown.length % columns)) % columns).fill(null),
            ]}
            numColumns={columns}
            keyExtractor={(p, i) => p?.id ?? `blank-${i}`}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[
              st.grid,
              compact && st.gridCompact,
              {
                paddingBottom:
                  !wide && count > 0 ? 104 + insets.bottom : Math.max(28, insets.bottom + 16),
              },
            ]}
            columnWrapperStyle={{ gap: compact ? 10 : 12 }}
            renderItem={({ item }) =>
              item ? (
                <Tile
                  p={item}
                  qty={basket.get(item.id) ?? 0}
                  currency={currency}
                  compact={compact}
                  onPress={() => add(item)}
                />
              ) : (
                <View style={{ flex: 1 }} />
              )
            }
            ListEmptyComponent={
              <T color={c.ink2} style={{ padding: compact ? 16 : 24 }}>
                Nothing matches "{search}".
              </T>
            }
          />
        )}
      </View>

      {wide ? (
        <View style={[st.side, { paddingBottom: Math.max(24, insets.bottom + 12) }]}>
          <BasketPanel
            lines={lines}
            total={total}
            currency={currency}
            onAdd={add}
            onPay={() => setPaying(true)}
            onClear={() => setBasket(new Map())}
          />
        </View>
      ) : count > 0 ? (
        <Animated.View
          entering={FadeInDown.duration(180)}
          exiting={FadeOutDown.duration(140)}
          style={[st.barWrap, { bottom: Math.max(14, insets.bottom + 8) }, lift]}
        >
          <Pressable
            onPress={() => setBasketOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="View basket"
            style={({ pressed }) => [st.barMain, pressed && { opacity: 0.85 }]}
          >
            <View style={st.barCount}>
              <ShoppingBag size={16} color={c.accent} weight="bold" />
              <Text style={[t.label, { color: c.accent, fontFamily: f.numBold }]}>{count}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text
                style={[t.strong, { color: c.accentInk, fontFamily: f.numBold, fontSize: 18 }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {money(total, currency)} {currency}
              </Text>
              <Text style={[t.label, { color: 'rgba(255,255,255,0.78)', fontSize: 12 }]}>
                Tap to view basket
              </Text>
            </View>
          </Pressable>
          <Pressable
            onPress={() => setPaying(true)}
            accessibilityRole="button"
            accessibilityLabel="Pay now"
            style={({ pressed }) => [st.barPay, pressed && { transform: [{ scale: 0.96 }] }]}
          >
            <Text style={[t.strong, { color: c.accent }]}>Pay</Text>
          </Pressable>
        </Animated.View>
      ) : null}

      <Sheet
        open={basketOpen && !wide}
        onClose={() => setBasketOpen(false)}
        title="Your basket"
        headerAction={
          lines.length ? (
            <Pressable
              onPress={() => {
                setBasket(new Map());
                setBasketOpen(false);
              }}
              hitSlop={8}
              style={{ paddingHorizontal: 8, paddingVertical: 4 }}
            >
              <T v="label" color={c.ink2}>
                Clear
              </T>
            </Pressable>
          ) : null
        }
        footer={
          <View style={{ gap: 12, width: '100%' }}>
            <View style={st.perforation} />
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'baseline',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <T v="label" color={c.ink2}>
                Total, {currency}
              </T>
              <Text
                style={[t.display, { fontSize: 32, lineHeight: 36, color: c.ink }]}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {money(total, currency)}
              </Text>
            </View>
            <Pressable
              onPress={() => {
                setBasketOpen(false);
                setTimeout(() => setPaying(true), 220);
              }}
              disabled={!lines.length}
              accessibilityRole="button"
              style={({ pressed }) => [
                st.pay,
                st.payCompact,
                !lines.length && { opacity: 0.35 },
                pressed && { transform: [{ scale: 0.98 }] },
              ]}
            >
              <Text style={[t.heading, { color: c.accentInk, fontSize: 19 }]}>Pay</Text>
            </Pressable>
          </View>
        }
      >
        <BasketLines lines={lines} currency={currency} onAdd={add} />
      </Sheet>

      <PaySheet
        open={paying}
        lines={lines}
        total={total}
        shop={shop.data}
        onClose={() => setPaying(false)}
        onPaid={() => setBasket(new Map())}
      />
      <UnlockSheet open={owner} onClose={() => setOwner(false)} />
      <LiveNotice />
    </SafeAreaView>
  );
}

function Tile({
  p,
  qty,
  currency,
  compact,
  onPress,
}: {
  p: Product;
  qty: number;
  currency: string;
  compact: boolean;
  onPress: () => void;
}) {
  const out = p.stock <= 0;
  const full = qty >= p.stock;
  return (
    <Pressable
      onPress={onPress}
      disabled={out || full}
      accessibilityRole="button"
      accessibilityLabel={`${p.name}, ${money(p.price, currency)}${out ? ', sold out' : ''}`}
      style={({ pressed }) => [
        st.tile,
        compact && st.tileCompact,
        qty > 0 && st.tileOn,
        out && { opacity: 0.5 },
        pressed && { transform: [{ scale: 0.97 }] },
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 6 }}>
        <T
          v="strong"
          style={{
            flex: 1,
            fontSize: compact ? 15 : 17,
            lineHeight: compact ? 20 : 23,
          }}
          lines={2}
        >
          {p.name}
        </T>
        {qty > 0 ? (
          <View style={[st.badge, compact && st.badgeCompact]}>
            <Text style={[t.label, { color: c.accentInk, fontSize: compact ? 12 : 14 }]}>
              {qty}
            </Text>
          </View>
        ) : null}
      </View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: 6,
          flexWrap: 'wrap',
        }}
      >
        <Text
          style={[
            t.price,
            compact && { fontSize: 20, lineHeight: 24, letterSpacing: -0.4 },
            { color: c.ink },
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {money(p.price, currency)}
        </Text>
        {out ? (
          <T v="label" color={c.bad} style={compact ? { fontSize: 12 } : undefined}>
            Sold out
          </T>
        ) : p.status === 'low' ? (
          <T v="label" color={c.warn} style={compact ? { fontSize: 12 } : undefined}>
            {p.stock} left
          </T>
        ) : null}
      </View>
    </Pressable>
  );
}

function BasketLines({
  lines,
  currency,
  onAdd,
}: {
  lines: { p: Product; qty: number }[];
  currency: string;
  onAdd: (p: Product, by: number) => void;
}) {
  if (lines.length === 0) {
    return (
      <T color={c.ink3} style={{ paddingVertical: 24 }}>
        Your items show up here.
      </T>
    );
  }
  return (
    <View style={{ gap: 2 }}>
      {lines.map(({ p, qty }) => (
        <Animated.View
          key={p.id}
          layout={LinearTransition.duration(180)}
          entering={FadeInDown.duration(160)}
          style={st.line}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <T v="strong" lines={1}>
              {p.name}
            </T>
            <T v="small" color={c.ink2}>
              {money(p.price, currency)} each
            </T>
          </View>
          <View style={st.stepper}>
            <Pressable
              onPress={() => onAdd(p, -1)}
              accessibilityLabel={`One less ${p.name}`}
              style={st.step}
              hitSlop={6}
            >
              <Minus size={16} color={c.ink} weight="bold" />
            </Pressable>
            <Text style={[t.strong, { minWidth: 24, textAlign: 'center', fontFamily: f.num }]}>
              {qty}
            </Text>
            <Pressable
              onPress={() => onAdd(p, 1)}
              disabled={qty >= p.stock}
              accessibilityLabel={`One more ${p.name}`}
              style={[st.step, qty >= p.stock && { opacity: 0.35 }]}
              hitSlop={6}
            >
              <Plus size={16} color={c.ink} weight="bold" />
            </Pressable>
          </View>
        </Animated.View>
      ))}
    </View>
  );
}

function BasketPanel({
  lines,
  total,
  currency,
  onAdd,
  onPay,
  onClear,
}: {
  lines: { p: Product; qty: number }[];
  total: number;
  currency: string;
  onAdd: (p: Product, by: number) => void;
  onPay: () => void;
  onClear: () => void;
}) {
  return (
    <View style={{ flex: 1, gap: 16 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <T v="heading" style={{ flex: 1 }}>
          Your basket
        </T>
        {lines.length ? (
          <Pressable onPress={onClear} hitSlop={8}>
            <T v="label" color={c.ink2}>
              Clear
            </T>
          </Pressable>
        ) : null}
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: 2 }}>
        <BasketLines lines={lines} currency={currency} onAdd={onAdd} />
      </ScrollView>
      <View style={st.perforation} />
      <View style={{ gap: 2 }}>
        <T v="label" color={c.ink2}>
          Total, {currency}
        </T>
        <Text style={[t.hero, { color: c.ink }]} numberOfLines={1} adjustsFontSizeToFit>
          {money(total, currency)}
        </Text>
      </View>
      <Pressable
        onPress={onPay}
        disabled={!lines.length}
        accessibilityRole="button"
        style={({ pressed }) => [
          st.pay,
          !lines.length && { opacity: 0.35 },
          pressed && { transform: [{ scale: 0.98 }] },
        ]}
      >
        <Text style={[t.heading, { color: c.accentInk, fontSize: 21 }]}>Pay</Text>
      </Pressable>
    </View>
  );
}

/** A short note when the owner or Friday changes something, so the counter sees it happen. */
function LiveNotice() {
  const last = useLastActivity();
  const { compact } = useViewport();
  const insets = useSafeAreaInsets();
  const [shown, setShown] = useState<typeof last>(null);
  useEffect(() => {
    if (!last || last.actorKind === 'kiosk') return;
    setShown(last);
    const id = setTimeout(() => setShown(null), 5000);
    return () => clearTimeout(id);
  }, [last]);
  if (!shown) return null;
  const friday = shown.actorKind === 'integration';
  return (
    <View
      pointerEvents="none"
      style={[
        st.noticeHost,
        { top: Math.max(14, insets.top + 8) },
        compact && { paddingHorizontal: 14 },
      ]}
    >
      <Animated.View
        key={shown.at}
        entering={FadeInDown.duration(220)}
        exiting={FadeOutUp.duration(160)}
        style={[st.notice, compact && st.noticeCompact, lift]}
      >
        {friday ? <Sparkle size={18} color={c.friday} weight="fill" /> : null}
        <Text style={[t.strong, { color: friday ? c.friday : c.ink }]} numberOfLines={1}>
          {shown.actor}
        </Text>
        <T color={c.ink2} lines={1} style={{ flexShrink: 1 }}>
          {shown.summary}
        </T>
      </Animated.View>
    </View>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, flexDirection: 'row', backgroundColor: c.ground },
  shelf: { flex: 1, gap: 14 },
  headWrap: { paddingHorizontal: 24, paddingTop: 20, gap: 10 },
  headWrapCompact: { paddingHorizontal: 16, paddingTop: 12, gap: 10 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: c.surface,
    borderRadius: r.pill,
    paddingHorizontal: 16,
    height: 48,
    width: 260,
    maxWidth: '40%',
  },
  searchCompact: {
    width: '100%',
    maxWidth: '100%',
    height: 44,
    paddingHorizontal: 14,
  },
  searchInput: { flex: 1, fontFamily: f.regular, fontSize: 16, color: c.ink, height: 48 },
  searchClear: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: c.sunk,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lock: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.sunk,
  },
  lockCompact: {
    width: 44,
    height: 44,
    borderRadius: 22,
  },
  grid: { padding: 24, paddingTop: 4, gap: 12, paddingBottom: 120 },
  gridCompact: { paddingHorizontal: 16, paddingTop: 4, gap: 10 },
  tile: {
    flex: 1,
    minHeight: 132,
    backgroundColor: c.surface,
    borderRadius: r.m,
    padding: 16,
    justifyContent: 'space-between',
    borderWidth: 2,
    borderColor: c.surface,
    gap: 10,
  },
  tileCompact: {
    minHeight: 108,
    padding: 13,
    gap: 8,
  },
  tileOn: { borderColor: c.accent },
  badge: {
    minWidth: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: c.accent,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 7,
  },
  badgeCompact: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    paddingHorizontal: 6,
  },
  side: { width: 380, backgroundColor: c.surface, padding: 24, paddingTop: 28 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  stepper: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: c.sunk,
    borderRadius: r.pill,
    padding: 4,
  },
  step: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: c.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perforation: { borderTopWidth: 2, borderStyle: 'dashed', borderColor: c.line },
  pay: {
    height: 72,
    borderRadius: r.m,
    backgroundColor: c.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  payCompact: { height: 56 },
  barWrap: {
    position: 'absolute',
    left: 14,
    right: 14,
    borderRadius: r.m,
    backgroundColor: c.accent,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 14,
    paddingRight: 8,
    paddingVertical: 8,
    gap: 10,
  },
  barMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
  },
  barCount: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: c.surface,
    borderRadius: r.pill,
    paddingHorizontal: 10,
    height: 34,
  },
  barPay: {
    backgroundColor: c.surface,
    borderRadius: r.s + 2,
    paddingHorizontal: 20,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noticeHost: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  notice: {
    maxWidth: 520,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: c.surface,
    borderRadius: r.pill,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  noticeCompact: {
    width: '100%',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
});
