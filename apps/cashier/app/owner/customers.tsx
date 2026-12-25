import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'phosphor-react-native';
import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useApi } from '../../src/api';
import { initials, money, when } from '../../src/format';
import { list, Page } from '../../src/page';
import { c, f, r, t } from '../../src/theme';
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
  { value: 'all', label: 'Everyone' },
  { value: 'owing', label: 'Owe money' },
] as const;

export default function Customers() {
  const api = useApi();
  const { compact } = useViewport();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'owing'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const shop = useQuery({ queryKey: ['shop'], queryFn: api.shop });
  const rows = useQuery({
    queryKey: ['customers', search, filter],
    queryFn: () =>
      api.customers({ search: search.trim(), ...(filter === 'owing' ? { owing: true } : {}) }),
  });
  const cur = shop.data?.currency ?? 'JOD';
  const owed = (rows.data ?? []).reduce((s, x) => s + Math.max(0, x.tabBalance), 0);

  return (
    <Page
      title="Customers"
      note={
        filter === 'owing'
          ? `${money(owed, cur)} ${cur} owed in total`
          : 'People who gave their number at the counter.'
      }
      actions={
        <Button
          label="Add customer"
          icon={<Plus size={18} color={c.ink} weight="bold" />}
          onPress={() => setAdding(true)}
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
          placeholder="Name or phone"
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
      <ErrorNote error={rows.error} />
      {rows.isLoading ? (
        <Loading />
      ) : !rows.data?.length ? (
        <Empty title={filter === 'owing' ? 'Nobody owes anything' : 'No customers yet'} />
      ) : (
        <View style={list.box}>
          {rows.data.map((x) => (
            <Pressable
              key={x.id}
              onPress={() => setOpen(x.id)}
              style={({ pressed }) => [
                list.row,
                compact && list.rowCompact,
                pressed && { backgroundColor: c.sunk },
              ]}
            >
              <View
                style={{
                  width: compact ? 36 : 40,
                  height: compact ? 36 : 40,
                  borderRadius: compact ? 18 : 20,
                  backgroundColor: c.sunk,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <T v="label">{initials(x.name)}</T>
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <T v="strong" lines={1}>
                  {x.name}
                </T>
                <T v="small" color={c.ink2} lines={2}>
                  {x.phone ?? 'No phone'} · {x.visits} {x.visits === 1 ? 'visit' : 'visits'}
                  {x.lastVisit ? ` · last ${when(x.lastVisit)}` : ''}
                </T>
              </View>
              {x.tabBalance > 0 ? (
                <View style={{ alignItems: 'flex-end' }}>
                  <T v="label" color={c.warn}>
                    Owes
                  </T>
                  <Text
                    style={[
                      t.price,
                      { fontSize: compact ? 18 : 20, lineHeight: compact ? 22 : 24, color: c.warn },
                    ]}
                  >
                    {money(x.tabBalance, cur)}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          ))}
        </View>
      )}
      <CustomerSheet id={open} currency={cur} onClose={() => setOpen(null)} />
      <AddCustomer
        open={adding}
        onClose={() => setAdding(false)}
        onAdded={(id) => {
          setAdding(false);
          setTimeout(() => setOpen(id), 220);
        }}
      />
    </Page>
  );
}

function CustomerSheet({
  id,
  currency,
  onClose,
}: {
  id: string | null;
  currency: string;
  onClose: () => void;
}) {
  const api = useApi();
  const qc = useQueryClient();
  const { compact } = useViewport();
  const d = useQuery({
    queryKey: ['customer', id],
    queryFn: () => api.customer(id ?? ''),
    enabled: !!id,
  });
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'cash' | 'cliq'>('cash');
  const [limit, setLimit] = useState('');
  const pay = useMutation({
    mutationFn: () => api.payTab(id ?? '', Number(amount), method),
    onSuccess: () => {
      setAmount('');
      void qc.invalidateQueries({ queryKey: ['customer'] });
      void qc.invalidateQueries({ queryKey: ['customers'] });
    },
  });
  const saveLimit = useMutation({
    mutationFn: () =>
      api.patchCustomer(id ?? '', { tabLimit: limit.trim() === '' ? null : Number(limit) }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['customer'] }),
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset form and errors only when switching customers
  useEffect(() => {
    if (!id) return;
    setAmount('');
    pay.reset();
    saveLimit.reset();
  }, [id]);
  useEffect(() => {
    if (!id) return;
    setLimit(d.data?.ownTabLimit != null ? String(d.data.ownTabLimit) : '');
  }, [id, d.data?.ownTabLimit]);
  const x = d.data;
  const m = (n: number) => money(n, currency);

  return (
    <Sheet open={!!id} onClose={onClose} title={x?.name ?? ' '} width={720}>
      {!x ? (
        <Loading />
      ) : (
        <>
          <T color={c.ink2} v={compact ? 'small' : 'body'}>
            {x.phone ?? 'No phone'} · customer since{' '}
            {new Date(x.since).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
          </T>
          <View style={{ flexDirection: 'row', gap: compact ? 10 : 12, flexWrap: 'wrap' }}>
            <Fig
              compact={compact}
              label="Owes"
              value={m(x.tabBalance)}
              tone={x.tabBalance > 0 ? c.warn : c.ink}
              note={`Limit ${m(x.tabLimit)}`}
            />
            <Fig compact={compact} label="Spent" value={m(x.spent)} note={`${x.visits} visits`} />
            <Fig
              compact={compact}
              label="Buys most"
              value={x.favourites[0]?.name ?? '–'}
              note={x.favourites
                .slice(1, 3)
                .map((v) => v.name)
                .join(', ')}
              small
            />
          </View>
          {x.tabBalance > 0 ? (
            <View
              style={{
                gap: 10,
                backgroundColor: c.sunk,
                borderRadius: r.m,
                padding: compact ? 14 : 16,
              }}
            >
              <T v="strong">Record a payment on the tab</T>
              {compact ? (
                <View style={{ gap: 10 }}>
                  <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                    <Field
                      label={`Amount, ${currency}`}
                      value={amount}
                      onChangeText={setAmount}
                      keyboardType="decimal-pad"
                      placeholder={m(x.tabBalance)}
                      style={{ flex: 1 }}
                    />
                    <Button
                      label="All of it"
                      kind="ghost"
                      onPress={() => setAmount(String(x.tabBalance))}
                    />
                  </View>
                  <View
                    style={{
                      flexDirection: 'row',
                      gap: 10,
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                    }}
                  >
                    <Chips
                      value={method}
                      onChange={setMethod}
                      options={[
                        { value: 'cash', label: 'Cash' },
                        { value: 'cliq', label: 'CliQ' },
                      ]}
                    />
                    <Button
                      label="Record"
                      kind="primary"
                      style={{ flex: 1, minWidth: 110 }}
                      busy={pay.isPending}
                      disabled={!(Number(amount) > 0)}
                      onPress={() => pay.mutate()}
                    />
                  </View>
                </View>
              ) : (
                <View
                  style={{
                    flexDirection: 'row',
                    gap: 10,
                    alignItems: 'flex-end',
                    flexWrap: 'wrap',
                  }}
                >
                  <Field
                    label={`Amount, ${currency}`}
                    value={amount}
                    onChangeText={setAmount}
                    keyboardType="decimal-pad"
                    placeholder={m(x.tabBalance)}
                    style={{ width: 160 }}
                  />
                  <Chips
                    value={method}
                    onChange={setMethod}
                    options={[
                      { value: 'cash', label: 'Cash' },
                      { value: 'cliq', label: 'CliQ' },
                    ]}
                  />
                  <Button
                    label="Record"
                    kind="primary"
                    busy={pay.isPending}
                    disabled={!(Number(amount) > 0)}
                    onPress={() => pay.mutate()}
                  />
                  <Button
                    label="All of it"
                    kind="ghost"
                    onPress={() => setAmount(String(x.tabBalance))}
                  />
                </View>
              )}
              <ErrorNote error={pay.error} />
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end' }}>
            <Field
              label={`Own tab limit, ${currency}`}
              value={limit}
              onChangeText={setLimit}
              keyboardType="decimal-pad"
              placeholder="Shop default"
              style={compact ? { flex: 1, minWidth: 140 } : { width: 200 }}
            />
            <Button
              label="Save limit"
              busy={saveLimit.isPending}
              onPress={() => saveLimit.mutate()}
            />
          </View>
          <ErrorNote error={saveLimit.error} />
          <T v="heading">History</T>
          <View style={{ gap: 0 }}>
            {[
              ...x.sales.map((s) => ({
                at: s.at,
                key: s.id,
                text: `Sale #${s.number}: ${s.items.map((i) => (i.qty > 1 ? `${i.qty}× ${i.name}` : i.name)).join(', ')}`,
                right: `${m(s.total)}${s.method === 'tab' ? ' on tab' : ''}${s.status === 'refunded' ? ' (refunded)' : ''}`,
              })),
              ...x.tab
                .filter((e) => e.amount < 0)
                .map((e) => ({
                  at: e.at,
                  key: e.id,
                  text: e.method
                    ? `Paid back ${e.method === 'cliq' ? 'by CliQ' : 'in cash'}${e.note ? ` (${e.note})` : ''}`
                    : `Taken off the tab${e.note ? `: ${e.note}` : ''}`,
                  right: m(-e.amount),
                })),
              ...x.feedback.map((fb) => ({
                at: fb.at,
                key: fb.id,
                text: `Rated ${'★'.repeat(fb.rating)}${fb.comment ? `: "${fb.comment}"` : ''}`,
                right: '',
              })),
            ]
              .sort((a, b) => b.at.localeCompare(a.at))
              .slice(0, 30)
              .map((h) =>
                compact ? (
                  <View
                    key={h.key}
                    style={{
                      gap: 3,
                      paddingVertical: 9,
                      borderBottomWidth: 1,
                      borderColor: c.line,
                    }}
                  >
                    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                      <T v="small" style={{ flex: 1, minWidth: 0 }}>
                        {h.text}
                      </T>
                      {h.right ? (
                        <T v="label" color={c.ink}>
                          {h.right}
                        </T>
                      ) : null}
                    </View>
                    <T v="small" color={c.ink3} style={{ fontSize: 12 }}>
                      {when(h.at)}
                    </T>
                  </View>
                ) : (
                  <View
                    key={h.key}
                    style={{
                      flexDirection: 'row',
                      gap: 12,
                      paddingVertical: 8,
                      borderBottomWidth: 1,
                      borderColor: c.line,
                    }}
                  >
                    <T v="small" color={c.ink3} style={{ width: 110 }}>
                      {when(h.at)}
                    </T>
                    <T v="small" style={{ flex: 1 }}>
                      {h.text}
                    </T>
                    <T v="small" color={c.ink2}>
                      {h.right}
                    </T>
                  </View>
                ),
              )}
          </View>
        </>
      )}
    </Sheet>
  );
}

function Fig({
  compact,
  label,
  value,
  note,
  tone,
  small,
}: {
  compact: boolean;
  label: string;
  value: string;
  note?: string;
  tone?: string;
  small?: boolean;
}) {
  return (
    <View
      style={{
        flex: 1,
        minWidth: compact ? 135 : 180,
        backgroundColor: c.sunk,
        borderRadius: r.m,
        padding: compact ? 13 : 16,
        gap: 2,
      }}
    >
      <T v="label" color={c.ink2}>
        {label}
      </T>
      <Text
        style={[
          small ? t.heading : t.display,
          { color: tone ?? c.ink, fontSize: small ? (compact ? 17 : 20) : compact ? 24 : 30 },
        ]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {value}
      </Text>
      {note ? (
        <T v="small" color={c.ink3} lines={1}>
          {note}
        </T>
      ) : null}
    </View>
  );
}

function AddCustomer({
  open,
  onClose,
  onAdded,
}: {
  open: boolean;
  onClose: () => void;
  onAdded: (id: string) => void;
}) {
  const api = useApi();
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const add = useMutation({
    mutationFn: () =>
      api.addCustomer({ name: name.trim(), ...(phone.trim() ? { phone: phone.trim() } : {}) }),
    onSuccess: (x) => {
      setName('');
      setPhone('');
      void qc.invalidateQueries({ queryKey: ['customers'] });
      onAdded(x.id);
    },
  });
  return (
    <Sheet open={open} onClose={onClose} title="New customer" width={480}>
      <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" />
      <Field
        label="Phone"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
        hint="They use it to put things on their tab."
      />
      <ErrorNote error={add.error} />
      <Pill label="Tabs use the shop's limit unless you set one" />
      <Button
        label="Add customer"
        kind="primary"
        busy={add.isPending}
        disabled={name.trim().length < 2}
        onPress={() => add.mutate()}
      />
    </Sheet>
  );
}
