import { useQuery } from '@tanstack/react-query';
import { LockSimple, MagnifyingGlass, Minus, Plus, Sparkle } from 'phosphor-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import Animated, { FadeInDown, FadeOutUp, LinearTransition } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useApi } from '../src/api';
import { money } from '../src/format';
import { useLastActivity } from '../src/live';
import { PaySheet } from '../src/pay';
import { c, f, lift, r, t } from '../src/theme';
import type { Product } from '../src/types';
import { Chips, ErrorNote, Loading, Sheet, T } from '../src/ui';
import { UnlockSheet } from '../src/unlock';

export type Basket = Map<string, number>;

/** The self checkout: customers tap what they took, check the basket and pay. */
export default function Kiosk() {
  const api = useApi();
  const { width } = useWindowDimensions();
  const wide = width >= 900;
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

  const columns = Math.max(2, Math.floor((wide ? width - 400 : width) / 210));

  return (
    <SafeAreaView style={st.screen} edges={['top', 'bottom', 'left', 'right']}>
      <View style={[st.shelf, wide && { paddingRight: 12 }]}>
        <View style={st.head}>
          <View style={{ flex: 1, gap: 2 }}>
            <T v="title" lines={1}>
              {shop.data?.name ?? ' '}
            </T>
            <T v="small" color={c.ink2}>
              Tap what you're taking, then pay.
            </T>
          </View>
          <View style={st.search}>
            <MagnifyingGlass size={20} color={c.ink3} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search"
              placeholderTextColor={c.ink3}
              style={st.searchInput}
              returnKeyType="search"
            />
          </View>
          <Pressable
            onPress={() => setOwner(true)}
            accessibilityRole="button"
            accessibilityLabel="Owner"
            style={({ pressed }) => [st.lock, pressed && { backgroundColor: c.line }]}
          >
            <LockSimple size={22} color={c.ink2} />
          </Pressable>
        </View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ flexGrow: 0 }}
          contentContainerStyle={{ paddingHorizontal: 24 }}
        >
          <Chips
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
          <View style={{ padding: 24 }}>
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
            contentContainerStyle={st.grid}
            columnWrapperStyle={{ gap: 12 }}
            renderItem={({ item }) =>
              item ? (
                <Tile
                  p={item}
                  qty={basket.get(item.id) ?? 0}
                  currency={currency}
                  onPress={() => add(item)}
                />
              ) : (
                <View style={{ flex: 1 }} />
              )
            }
            ListEmptyComponent={
              <T color={c.ink2} style={{ padding: 24 }}>
                Nothing matches "{search}".
              </T>
            }
          />
        )}
      </View>

      {wide ? (
        <View style={st.side}>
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
        <Pressable onPress={() => setBasketOpen(true)} style={[st.bar, lift]}>
          <Text style={[t.strong, { color: c.accentInk, flex: 1 }]}>
            {count} {count === 1 ? 'item' : 'items'} · {money(total, currency)} {currency}
          </Text>
          <Text style={[t.heading, { color: c.accentInk }]}>Pay</Text>
        </Pressable>
      ) : null}

      <Sheet open={basketOpen && !wide} onClose={() => setBasketOpen(false)} title="Your basket">
        <BasketPanel
          lines={lines}
          total={total}
          currency={currency}
          onAdd={add}
          onClear={() => setBasket(new Map())}
          onPay={() => {
            setBasketOpen(false);
            setPaying(true);
          }}
        />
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
  onPress,
}: {
  p: Product;
  qty: number;
  currency: string;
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
        qty > 0 && st.tileOn,
        out && { opacity: 0.5 },
        pressed && { transform: [{ scale: 0.97 }] },
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}>
        <T v="strong" style={{ flex: 1, fontSize: 17 }} lines={2}>
          {p.name}
        </T>
        {qty > 0 ? (
          <View style={st.badge}>
            <Text style={[t.label, { color: c.accentInk, fontSize: 14 }]}>{qty}</Text>
          </View>
        ) : null}
      </View>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: 6,
        }}
      >
        <Text style={[t.price, { color: c.ink }]}>{money(p.price, currency)}</Text>
        {out ? (
          <T v="label" color={c.bad}>
            Sold out
          </T>
        ) : p.status === 'low' ? (
          <T v="label" color={c.warn}>
            {p.stock} left
          </T>
        ) : null}
      </View>
    </Pressable>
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
        {lines.length === 0 ? (
          <T color={c.ink3} style={{ paddingVertical: 24 }}>
            Your items show up here.
          </T>
        ) : (
          lines.map(({ p, qty }) => (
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
                <Text style={[t.strong, { minWidth: 22, textAlign: 'center', fontFamily: f.num }]}>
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
          ))
        )}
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
    <Animated.View
      key={shown.at}
      entering={FadeInDown.duration(220)}
      exiting={FadeOutUp.duration(160)}
      style={[st.notice, lift]}
      pointerEvents="none"
    >
      {friday ? <Sparkle size={18} color={c.friday} weight="fill" /> : null}
      <Text style={[t.strong, { color: friday ? c.friday : c.ink }]}>{shown.actor}</Text>
      <T color={c.ink2} lines={1} style={{ flexShrink: 1 }}>
        {shown.summary}
      </T>
    </Animated.View>
  );
}

const st = StyleSheet.create({
  screen: { flex: 1, flexDirection: 'row', backgroundColor: c.ground },
  shelf: { flex: 1, gap: 14 },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 24,
    paddingTop: 20,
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
  searchInput: { flex: 1, fontFamily: f.regular, fontSize: 16, color: c.ink, height: 48 },
  lock: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.sunk,
  },
  grid: { padding: 24, paddingTop: 4, gap: 12, paddingBottom: 120 },
  tile: {
    flex: 1,
    minHeight: 132,
    backgroundColor: c.surface,
    borderRadius: r.m,
    padding: 16,
    justifyContent: 'space-between',
    borderWidth: 2,
    borderColor: c.surface,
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
    width: 32,
    height: 32,
    borderRadius: 16,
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
  bar: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    height: 64,
    borderRadius: r.m,
    backgroundColor: c.accent,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 22,
  },
  notice: {
    position: 'absolute',
    top: 20,
    alignSelf: 'center',
    left: '25%',
    right: '25%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: c.surface,
    borderRadius: r.pill,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
});
