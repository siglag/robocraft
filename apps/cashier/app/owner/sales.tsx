import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useApi } from '../../src/api';
import { money, when } from '../../src/format';
import { list, Page } from '../../src/page';
import { c, t } from '../../src/theme';
import type { Sale } from '../../src/types';
import {
  Button,
  Chips,
  Empty,
  ErrorNote,
  Loading,
  Pill,
  Sheet,
  T,
  useViewport,
} from '../../src/ui';

const METHODS = [
  { value: 'all', label: 'All' },
  { value: 'cash', label: 'Cash' },
  { value: 'cliq', label: 'CliQ' },
  { value: 'tab', label: 'Tab' },
] as const;
const methodLabel = { cash: 'Cash', cliq: 'CliQ', tab: 'Tab' } as const;

export default function Sales() {
  const api = useApi();
  const { compact } = useViewport();
  const [method, setMethod] = useState<'all' | 'cash' | 'cliq' | 'tab'>('all');
  const [open, setOpen] = useState<Sale | null>(null);
  const shop = useQuery({ queryKey: ['shop'], queryFn: api.shop });
  const sales = useQuery({
    queryKey: ['sales', method],
    queryFn: () => api.sales({ limit: 100, ...(method === 'all' ? {} : { method }) }),
  });
  const cur = shop.data?.currency ?? 'JOD';

  return (
    <Page
      title="Sales"
      note="Every checkout at the counter, newest first."
      actions={<Chips value={method} options={METHODS} onChange={setMethod} />}
    >
      <ErrorNote error={sales.error} />
      {sales.isLoading ? (
        <Loading />
      ) : !sales.data?.length ? (
        <Empty title="No sales yet" body="Sales show up here as customers pay at the counter." />
      ) : (
        <View style={list.box}>
          {sales.data.map((s) =>
            compact ? (
              <Pressable
                key={s.id}
                onPress={() => setOpen(s)}
                style={({ pressed }) => [
                  list.row,
                  list.rowCompact,
                  { flexDirection: 'column', alignItems: 'stretch', gap: 6 },
                  pressed && { backgroundColor: c.sunk },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                  <Text style={[t.price, { fontSize: 15, lineHeight: 20, color: c.ink3 }]}>
                    #{s.number}
                  </Text>
                  <T v="strong" style={{ flex: 1, minWidth: 0 }} lines={1}>
                    {s.items.map((i) => (i.qty > 1 ? `${i.qty}× ${i.name}` : i.name)).join(', ')}
                  </T>
                  <Text
                    style={[
                      t.price,
                      {
                        fontSize: 18,
                        lineHeight: 22,
                        color: s.status === 'refunded' ? c.ink3 : c.ink,
                      },
                    ]}
                  >
                    {money(s.total, cur)}
                  </Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <T v="small" color={c.ink2} style={{ flex: 1, minWidth: 0 }} lines={1}>
                    {when(s.at)}
                    {s.customer ? ` · ${s.customer.name}` : ''}
                  </T>
                  {s.status === 'refunded' ? (
                    <Pill label="Refunded" tone="bad" />
                  ) : (
                    <Pill
                      label={methodLabel[s.method]}
                      tone={s.method === 'tab' ? 'warn' : 'plain'}
                    />
                  )}
                </View>
              </Pressable>
            ) : (
              <Pressable
                key={s.id}
                onPress={() => setOpen(s)}
                style={({ pressed }) => [list.row, pressed && { backgroundColor: c.sunk }]}
              >
                <Text style={[t.price, { fontSize: 18, width: 64, color: c.ink3 }]}>
                  #{s.number}
                </Text>
                <View style={{ flex: 1, gap: 2 }}>
                  <T v="strong" lines={1}>
                    {s.items.map((i) => (i.qty > 1 ? `${i.qty}× ${i.name}` : i.name)).join(', ')}
                  </T>
                  <T v="small" color={c.ink2}>
                    {when(s.at)}
                    {s.customer ? ` · ${s.customer.name}` : ''}
                  </T>
                </View>
                {s.status === 'refunded' ? (
                  <Pill label="Refunded" tone="bad" />
                ) : (
                  <Pill
                    label={methodLabel[s.method]}
                    tone={s.method === 'tab' ? 'warn' : 'plain'}
                  />
                )}
                <Text
                  style={[
                    t.price,
                    {
                      fontSize: 20,
                      width: 96,
                      textAlign: 'right',
                      color: s.status === 'refunded' ? c.ink3 : c.ink,
                    },
                  ]}
                >
                  {money(s.total, cur)}
                </Text>
              </Pressable>
            ),
          )}
        </View>
      )}
      <SaleSheet sale={open} currency={cur} onClose={() => setOpen(null)} />
    </Page>
  );
}

function SaleSheet({
  sale,
  currency,
  onClose,
}: {
  sale: Sale | null;
  currency: string;
  onClose: () => void;
}) {
  const api = useApi();
  const qc = useQueryClient();
  const [sure, setSure] = useState(false);
  const refund = useMutation({
    mutationFn: () => api.refund(sale?.id ?? ''),
    onSuccess: () => {
      void qc.invalidateQueries();
      setSure(false);
      onClose();
    },
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset modal state when switching sales
  useEffect(() => {
    setSure(false);
    refund.reset();
  }, [sale?.id]);
  if (!sale) return null;
  return (
    <Sheet
      open={!!sale}
      onClose={() => {
        setSure(false);
        onClose();
      }}
      title={`Sale #${sale.number}`}
    >
      <T color={c.ink2}>
        {when(sale.at)} · {methodLabel[sale.method]}
        {sale.customer ? ` · ${sale.customer.name}` : ''}
        {sale.reference ? ` · ref ${sale.reference}` : ''}
      </T>
      <View style={{ gap: 8 }}>
        {sale.items.map((i) => (
          <View key={i.productId} style={{ flexDirection: 'row', gap: 10 }}>
            <T style={{ flex: 1 }}>
              {i.qty} × {i.name}
            </T>
            <T>{money(i.price * i.qty, currency)}</T>
          </View>
        ))}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'baseline',
            borderTopWidth: 1,
            borderColor: c.line,
            paddingTop: 10,
          }}
        >
          <T v="strong" style={{ flex: 1 }}>
            Total
          </T>
          <Text style={[t.price, { color: c.ink }]}>{money(sale.total, currency)}</Text>
        </View>
      </View>
      <ErrorNote error={refund.error} />
      {sale.status === 'refunded' ? (
        <Pill label="Refunded" tone="bad" />
      ) : sure ? (
        <View style={{ gap: 10 }}>
          <T color={c.ink2}>
            The items go back into stock
            {sale.method === 'tab'
              ? ' and the amount comes off the tab'
              : `; give back ${money(sale.total, currency)} ${currency}`}
            .
          </T>
          <View
            style={{ flexDirection: 'row', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}
          >
            <Button label="Keep it" kind="ghost" onPress={() => setSure(false)} />
            <Button
              label="Refund"
              kind="danger"
              busy={refund.isPending}
              onPress={() => refund.mutate()}
            />
          </View>
        </View>
      ) : (
        <Button
          label="Refund this sale"
          kind="danger"
          onPress={() => setSure(true)}
          style={{ alignSelf: 'flex-start' }}
        />
      )}
    </Sheet>
  );
}
