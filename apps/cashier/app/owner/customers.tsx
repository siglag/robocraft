import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'phosphor-react-native';
import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useApi } from '../../src/api';
import { initials, money, when } from '../../src/format';
import { list, Page } from '../../src/page';
import { c, f, r, t } from '../../src/theme';
import { Button, Chips, Empty, ErrorNote, Field, Loading, Pill, Sheet, T } from '../../src/ui';

const FILTERS = [
  { value: 'all', label: 'Everyone' },
  { value: 'owing', label: 'Owe money' },
] as const;

export default function Customers() {
  const api = useApi();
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
      <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <TextInput
          value={search}
          onChangeText={setSearch}
          placeholder="Name or phone"
          placeholderTextColor={c.ink3}
          style={{
            flex: 1,
            minWidth: 220,
            height: 46,
            borderRadius: r.pill,
            backgroundColor: c.surface,
            paddingHorizontal: 18,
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
              style={({ pressed }) => [list.row, pressed && { backgroundColor: c.sunk }]}
            >
              <View
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  backgroundColor: c.sunk,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <T v="label">{initials(x.name)}</T>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <T v="strong">{x.name}</T>
                <T v="small" color={c.ink2}>
                  {x.phone ?? 'No phone'} · {x.visits} {x.visits === 1 ? 'visit' : 'visits'}
                  {x.lastVisit ? ` · last ${when(x.lastVisit)}` : ''}
                </T>
              </View>
              {x.tabBalance > 0 ? (
                <View style={{ alignItems: 'flex-end' }}>
                  <T v="label" color={c.warn}>
                    Owes
                  </T>
                  <Text style={[t.price, { fontSize: 20, color: c.warn }]}>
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
          setOpen(id);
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
  const d = useQuery({
    queryKey: ['customer', id],
    queryFn: () => api.customer(id ?? ''),
    enabled: !!id,
  });
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState<'cash' | 'cliq'>('cash');
  const [limit, setLimit] = useState('');
  useEffect(() => {
    if (!id) return;
    setAmount('');
    setLimit(d.data?.ownTabLimit != null ? String(d.data.ownTabLimit) : '');
  }, [id, d.data?.ownTabLimit]);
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
  const x = d.data;
  const m = (n: number) => money(n, currency);

  return (
    <Sheet open={!!id} onClose={onClose} title={x?.name ?? ' '} width={720}>
      {!x ? (
        <Loading />
      ) : (
        <>
          <T color={c.ink2}>
            {x.phone ?? 'No phone'} · customer since{' '}
            {new Date(x.since).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}
          </T>
          <View style={{ flexDirection: 'row', gap: 12, flexWrap: 'wrap' }}>
            <Fig
              label="Owes"
              value={m(x.tabBalance)}
              tone={x.tabBalance > 0 ? c.warn : c.ink}
              note={`Tab limit ${m(x.tabLimit)}`}
            />
            <Fig label="Spent" value={m(x.spent)} note={`${x.visits} visits`} />
            <Fig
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
            <View style={{ gap: 10, backgroundColor: c.sunk, borderRadius: r.m, padding: 16 }}>
              <T v="strong">Record a payment on the tab</T>
              <View
                style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}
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
              style={{ width: 200 }}
            />
            <Button
              label="Save limit"
              busy={saveLimit.isPending}
              onPress={() => saveLimit.mutate()}
            />
          </View>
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
              .map((h) => (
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
              ))}
          </View>
        </>
      )}
    </Sheet>
  );
}

function Fig({
  label,
  value,
  note,
  tone,
  small,
}: {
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
        minWidth: 180,
        backgroundColor: c.sunk,
        borderRadius: r.m,
        padding: 16,
        gap: 2,
      }}
    >
      <T v="label" color={c.ink2}>
        {label}
      </T>
      <Text
        style={[small ? t.heading : t.display, { color: tone ?? c.ink, fontSize: small ? 20 : 30 }]}
        numberOfLines={1}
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
