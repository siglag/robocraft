import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'phosphor-react-native';
import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useApi } from '../../src/api';
import { money, when } from '../../src/format';
import { list, Page } from '../../src/page';
import { c, f, r, t } from '../../src/theme';
import type { Product } from '../../src/types';
import {
  Button,
  Chips,
  Empty,
  ErrorNote,
  Field,
  Loading,
  Pill,
  Sheet,
  T,
  useViewport,
} from '../../src/ui';

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'low', label: 'Low or sold out' },
] as const;

export default function Stock() {
  const api = useApi();
  const { compact } = useViewport();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'low'>('all');
  const [open, setOpen] = useState<Product | 'new' | null>(null);
  const shop = useQuery({ queryKey: ['shop'], queryFn: api.shop });
  const products = useQuery({
    queryKey: ['products', search, filter],
    queryFn: () =>
      api.products({ search: search.trim(), ...(filter === 'low' ? { status: 'low' } : {}) }),
  });
  const cur = shop.data?.currency ?? 'JOD';

  return (
    <Page
      title="Stock"
      note="Tap a product to restock it, count it or change it."
      actions={
        <Button
          label="Add product"
          kind="primary"
          icon={<Plus size={18} color={c.accentInk} weight="bold" />}
          onPress={() => setOpen('new')}
        />
      }
    >
      <View
        style={{
          flexDirection: compact ? 'column' : 'row',
          gap: compact ? 10 : 12,
          flexWrap: compact ? 'nowrap' : 'wrap',
          alignItems: compact ? 'stretch' : 'center',
        }}
      >
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Search products"
          placeholderTextColor={c.ink3}
          style={{
            flex: compact ? undefined : 1,
            minWidth: compact ? undefined : 220,
            height: 44,
            borderRadius: r.pill,
            backgroundColor: c.surface,
            paddingHorizontal: 16,
            fontFamily: f.regular,
            fontSize: 16,
            color: c.ink,
          }}
        />
        <Chips value={filter} options={FILTERS} onChange={setFilter} />
      </View>
      <ErrorNote error={products.error} />
      {products.isLoading ? (
        <Loading />
      ) : !products.data?.length ? (
        <Empty
          title={search ? 'Nothing matches' : 'No products yet'}
          body={search ? undefined : 'Add what you sell, with its price and how many you have.'}
        />
      ) : (
        <View style={list.box}>
          {products.data.map((p) =>
            compact ? (
              <Pressable
                key={p.id}
                onPress={() => setOpen(p)}
                style={({ pressed }) => [
                  list.row,
                  list.rowCompact,
                  { flexDirection: 'column', alignItems: 'stretch', gap: 6 },
                  pressed && { backgroundColor: c.sunk },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}>
                  <T v="strong" style={{ flex: 1, minWidth: 0 }} lines={1}>
                    {p.name}
                  </T>
                  <Text style={[t.price, { fontSize: 18, lineHeight: 22, color: c.ink }]}>
                    {money(p.price, cur)}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  <T v="small" color={c.ink2} style={{ flex: 1, minWidth: 0 }} lines={1}>
                    {p.category}
                    {p.cost != null ? ` · cost ${money(p.cost, cur)}` : ''}
                  </T>
                  <Level stock={p.stock} lowAt={p.lowAt ?? 5} width={48} />
                  {p.status === 'ok' ? (
                    <T v="label" color={c.ink2}>
                      {p.stock} in stock
                    </T>
                  ) : (
                    <Pill
                      label={p.status === 'out' ? 'Sold out' : `${p.stock} left`}
                      tone={p.status === 'out' ? 'bad' : 'warn'}
                    />
                  )}
                </View>
              </Pressable>
            ) : (
              <Pressable
                key={p.id}
                onPress={() => setOpen(p)}
                style={({ pressed }) => [list.row, pressed && { backgroundColor: c.sunk }]}
              >
                <View style={{ flex: 1, gap: 2 }}>
                  <T v="strong" lines={1}>
                    {p.name}
                  </T>
                  <T v="small" color={c.ink2}>
                    {p.category}
                    {p.cost != null ? ` · costs ${money(p.cost, cur)}` : ''}
                  </T>
                </View>
                <Level stock={p.stock} lowAt={p.lowAt ?? 5} />
                <View style={{ width: 92, alignItems: 'flex-end' }}>
                  {p.status === 'ok' ? (
                    <T v="strong">{p.stock}</T>
                  ) : (
                    <Pill
                      label={p.status === 'out' ? 'Sold out' : `${p.stock} left`}
                      tone={p.status === 'out' ? 'bad' : 'warn'}
                    />
                  )}
                </View>
                <Text
                  style={[t.price, { fontSize: 20, width: 90, textAlign: 'right', color: c.ink }]}
                >
                  {money(p.price, cur)}
                </Text>
              </Pressable>
            ),
          )}
        </View>
      )}
      <ProductSheet product={open} currency={cur} onClose={() => setOpen(null)} />
    </Page>
  );
}

/** How full the shelf is, relative to its low mark. */
function Level({ stock, lowAt, width = 90 }: { stock: number; lowAt: number; width?: number }) {
  const full = Math.max(lowAt * 4, 1);
  const pct = Math.max(0, Math.min(1, stock / full));
  const tone = stock <= 0 ? c.bad : stock <= lowAt ? c.warn : c.good;
  return (
    <View
      style={{ width, height: 6, borderRadius: 3, backgroundColor: c.sunk, overflow: 'hidden' }}
    >
      <View style={{ width: `${pct * 100}%`, height: 6, backgroundColor: tone }} />
    </View>
  );
}

function ProductSheet({
  product,
  currency,
  onClose,
}: {
  product: Product | 'new' | null;
  currency: string;
  onClose: () => void;
}) {
  const api = useApi();
  const qc = useQueryClient();
  const { compact } = useViewport();
  const isNew = product === 'new';
  const p = product && product !== 'new' ? product : null;
  const detail = useQuery({
    queryKey: ['product', p?.id],
    queryFn: () => api.product(p?.id ?? ''),
    enabled: !!p,
  });
  const [form, setForm] = useState({
    name: '',
    category: '',
    price: '',
    cost: '',
    lowAt: '5',
    stock: '0',
    barcode: '',
  });
  const [add, setAdd] = useState('');
  const [counted, setCounted] = useState('');

  useEffect(() => {
    if (!product) return;
    setAdd('');
    setCounted('');
    setForm(
      p
        ? {
            name: p.name,
            category: p.category,
            price: String(p.price),
            cost: p.cost == null ? '' : String(p.cost),
            lowAt: String(p.lowAt ?? 5),
            stock: String(p.stock),
            barcode: p.barcode ?? '',
          }
        : { name: '', category: '', price: '', cost: '', lowAt: '5', stock: '0', barcode: '' },
    );
  }, [product, p]);

  const done = () => {
    void qc.invalidateQueries({ queryKey: ['products'] });
    void qc.invalidateQueries({ queryKey: ['product'] });
    void qc.invalidateQueries({ queryKey: ['catalog'] });
  };
  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: form.name.trim(),
        category: form.category.trim() || 'Other',
        price: Number(form.price),
        cost: form.cost.trim() ? Number(form.cost) : null,
        lowAt: Number(form.lowAt) || 0,
        barcode: form.barcode.trim() || null,
      };
      return p
        ? api.patchProduct(p.id, body)
        : api.addProduct({ ...body, stock: Number(form.stock) || 0 });
    },
    onSuccess: () => {
      done();
      onClose();
    },
  });
  const restock = useMutation({
    mutationFn: () => api.restock(p?.id ?? '', Number(add)),
    onSuccess: () => {
      setAdd('');
      done();
    },
  });
  const count = useMutation({
    mutationFn: () => api.count(p?.id ?? '', Number(counted)),
    onSuccess: () => {
      setCounted('');
      done();
    },
  });
  const remove = useMutation({
    mutationFn: () => api.patchProduct(p?.id ?? '', { active: false }),
    onSuccess: () => {
      done();
      onClose();
    },
  });
  const set = (k: keyof typeof form) => (v: string) => setForm((x) => ({ ...x, [k]: v }));
  // biome-ignore lint/correctness/useExhaustiveDependencies: clear stale errors when switching products
  useEffect(() => {
    save.reset();
    restock.reset();
    count.reset();
    remove.reset();
  }, [product]);
  const live = detail.data ?? p;

  return (
    <Sheet
      open={!!product}
      onClose={onClose}
      title={isNew ? 'New product' : (p?.name ?? '')}
      width={640}
    >
      {live ? (
        <View
          style={{
            gap: 12,
            backgroundColor: c.sunk,
            borderRadius: r.m,
            padding: compact ? 14 : 16,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text
              style={[t.display, compact && { fontSize: 32, lineHeight: 36 }, { color: c.ink }]}
            >
              {live.stock}
            </Text>
            <T color={c.ink2}>in stock</T>
          </View>
          {compact ? (
            <View style={{ gap: 10 }}>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                <Field
                  label="Delivery: add"
                  value={add}
                  onChangeText={(v) => setAdd(v.replace(/\D/g, ''))}
                  keyboardType="number-pad"
                  style={{ flex: 1 }}
                />
                <Button
                  label="Restock"
                  kind="primary"
                  busy={restock.isPending}
                  disabled={!Number(add)}
                  onPress={() => restock.mutate()}
                />
              </View>
              <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                <Field
                  label="Counted on shelf"
                  value={counted}
                  onChangeText={(v) => setCounted(v.replace(/\D/g, ''))}
                  keyboardType="number-pad"
                  style={{ flex: 1 }}
                />
                <Button
                  label="Set"
                  busy={count.isPending}
                  disabled={counted === ''}
                  onPress={() => count.mutate()}
                />
              </View>
            </View>
          ) : (
            <View
              style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}
            >
              <Field
                label="Delivery: add"
                value={add}
                onChangeText={(v) => setAdd(v.replace(/\D/g, ''))}
                keyboardType="number-pad"
                style={{ width: 140 }}
              />
              <Button
                label="Restock"
                kind="primary"
                busy={restock.isPending}
                disabled={!Number(add)}
                onPress={() => restock.mutate()}
              />
              <Field
                label="Counted on the shelf"
                value={counted}
                onChangeText={(v) => setCounted(v.replace(/\D/g, ''))}
                keyboardType="number-pad"
                style={{ width: 170 }}
              />
              <Button
                label="Set"
                busy={count.isPending}
                disabled={counted === ''}
                onPress={() => count.mutate()}
              />
            </View>
          )}
          <ErrorNote error={restock.error ?? count.error} />
          {detail.data?.moves.length ? (
            <View style={{ gap: 4 }}>
              {detail.data.moves.slice(0, 4).map((m) => (
                <T key={m.at + m.delta} v="small" color={c.ink2}>
                  {when(m.at)} · {m.delta > 0 ? `+${m.delta}` : m.delta}{' '}
                  {{ sale: 'sold', restock: 'restocked', adjust: 'counted', refund: 'refunded' }[
                    m.reason
                  ] ?? m.reason}{' '}
                  by {m.actor}
                </T>
              ))}
            </View>
          ) : null}
        </View>
      ) : null}
      <Field label="Name" value={form.name} onChangeText={set('name')} />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Field
          label="Category"
          value={form.category}
          onChangeText={set('category')}
          style={{ flex: 1 }}
          placeholder="Other"
        />
        <Field
          label="Barcode (optional)"
          value={form.barcode}
          onChangeText={set('barcode')}
          style={{ flex: 1 }}
        />
      </View>
      {compact ? (
        <>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Field
              label={`Price, ${currency}`}
              value={form.price}
              onChangeText={set('price')}
              keyboardType="decimal-pad"
              style={{ flex: 1 }}
            />
            <Field
              label={`Cost, ${currency}`}
              value={form.cost}
              onChangeText={set('cost')}
              keyboardType="decimal-pad"
              style={{ flex: 1 }}
              hint="What you pay"
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Field
              label="Low at"
              value={form.lowAt}
              onChangeText={set('lowAt')}
              keyboardType="number-pad"
              style={{ flex: 1 }}
            />
            {isNew ? (
              <Field
                label="In stock"
                value={form.stock}
                onChangeText={set('stock')}
                keyboardType="number-pad"
                style={{ flex: 1 }}
              />
            ) : (
              <View style={{ flex: 1 }} />
            )}
          </View>
        </>
      ) : (
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Field
            label={`Price, ${currency}`}
            value={form.price}
            onChangeText={set('price')}
            keyboardType="decimal-pad"
            style={{ flex: 1 }}
          />
          <Field
            label={`Cost, ${currency}`}
            value={form.cost}
            onChangeText={set('cost')}
            keyboardType="decimal-pad"
            style={{ flex: 1 }}
            hint="What you pay for it"
          />
          <Field
            label="Low at"
            value={form.lowAt}
            onChangeText={set('lowAt')}
            keyboardType="number-pad"
            style={{ flex: 1 }}
          />
          {isNew ? (
            <Field
              label="In stock"
              value={form.stock}
              onChangeText={set('stock')}
              keyboardType="number-pad"
              style={{ flex: 1 }}
            />
          ) : null}
        </View>
      )}
      <ErrorNote error={save.error ?? remove.error} />
      <View
        style={{
          flexDirection: 'row',
          gap: 10,
          justifyContent: 'space-between',
          flexWrap: 'wrap',
        }}
      >
        {p ? (
          <Button
            label="Take off sale"
            kind="danger"
            busy={remove.isPending}
            onPress={() => remove.mutate()}
          />
        ) : (
          <View />
        )}
        <Button
          label={isNew ? 'Add product' : 'Save'}
          kind="primary"
          busy={save.isPending}
          disabled={!form.name.trim() || !(Number(form.price) >= 0) || form.price === ''}
          onPress={() => save.mutate()}
        />
      </View>
    </Sheet>
  );
}
