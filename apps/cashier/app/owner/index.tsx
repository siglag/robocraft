import { useQuery } from '@tanstack/react-query';
import { Sparkle } from 'phosphor-react-native';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { useApi } from '../../src/api';
import { money, when } from '../../src/format';
import { list, Page } from '../../src/page';
import { c, t } from '../../src/theme';
import { Card, Chips, ErrorNote, Loading, Pill, Stat, T, useViewport } from '../../src/ui';

const RANGES = [
  { value: '1', label: 'Today' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
] as const;

export default function Overview() {
  const api = useApi();
  const { compact, tablet } = useViewport();
  const stack = !tablet;
  const [range, setRange] = useState<'1' | '7' | '30'>('7');
  const days = Number(range);
  const shop = useQuery({ queryKey: ['shop'], queryFn: api.shop });
  const o = useQuery({ queryKey: ['stats', 'overview', days], queryFn: () => api.overview(days) });
  const stock = useQuery({ queryKey: ['stats', 'stock', 30], queryFn: () => api.stockStats(30) });
  const activity = useQuery({ queryKey: ['activity', 12], queryFn: () => api.activity(12) });
  const cur = shop.data?.currency ?? 'JOD';
  const m = (n: number) => money(n, cur);

  return (
    <Page
      title={shop.data?.name ?? 'Overview'}
      note={`Amounts in ${cur}`}
      actions={<Chips value={range} options={RANGES} onChange={setRange} />}
      refreshing={o.isFetching}
      onRefresh={() => void o.refetch()}
    >
      <ErrorNote error={o.error} />
      {!o.data ? (
        <Loading />
      ) : (
        <>
          <View style={[st.stats, compact && { gap: 10 }]}>
            <Stat
              label={days === 1 ? 'Sales today' : `Sales, last ${days} days`}
              value={m(days === 1 ? o.data.today.revenue : o.data.period.revenue)}
              note={
                days === 1
                  ? `${o.data.today.sales} sales · ${m(o.data.today.sales ? o.data.today.revenue / o.data.today.sales : 0)} avg`
                  : `${o.data.period.sales} sales · ${m(o.data.period.averageBasket)} avg`
              }
            />
            <Stat
              label="Gross profit"
              value={m(o.data.period.grossProfit)}
              note={`Expenses ${m(o.data.period.expenses)}`}
            />
            <Stat
              label="Owed on tabs"
              value={m(o.data.tabs.owed)}
              note={`${o.data.tabs.customers} ${o.data.tabs.customers === 1 ? 'customer' : 'customers'}`}
              tone={o.data.tabs.owed > 0 ? c.warn : c.ink}
            />
            <Stat
              label="Salaries due"
              value={m(o.data.salaries.due)}
              note={`${m(o.data.salaries.paid)} of ${m(o.data.salaries.total)} paid`}
            />
          </View>

          <View style={[st.cols, stack && st.colsStack]}>
            <Card style={stack ? st.full : { flex: 3, minWidth: 320 }}>
              <T v="heading">Sales by day</T>
              <Bars days={o.data.period.byDay} format={m} compact={compact} />
              <View style={[st.methods, compact && st.methodsCompact]}>
                {(['cash', 'cliq', 'tab'] as const).map((k) => (
                  <View key={k} style={compact ? { flex: 1, minWidth: 85, gap: 2 } : { gap: 2 }}>
                    <T v="label" color={c.ink2}>
                      {{ cash: 'Cash', cliq: 'CliQ', tab: 'On tabs' }[k]}
                    </T>
                    <Text
                      style={[
                        t.price,
                        compact && { fontSize: 19, lineHeight: 24 },
                        { color: c.ink },
                      ]}
                      numberOfLines={1}
                      adjustsFontSizeToFit
                    >
                      {m(o.data.period.byMethod[k] ?? 0)}
                    </Text>
                  </View>
                ))}
              </View>
            </Card>
            <Card style={stack ? st.full : { flex: 2, minWidth: 260 }}>
              <T v="heading">Top sellers</T>
              {o.data.topSellers.length === 0 ? (
                <T color={c.ink3}>No sales in this period.</T>
              ) : (
                o.data.topSellers.map((p, i) => (
                  <View key={p.productId} style={st.top}>
                    <Text style={[t.price, { color: c.ink3, width: 24, fontSize: 18 }]}>
                      {i + 1}
                    </Text>
                    <T v="strong" style={{ flex: 1, minWidth: 0 }} lines={1}>
                      {p.name}
                    </T>
                    <T color={c.ink2} v={compact ? 'small' : 'body'}>
                      {p.qty} sold
                    </T>
                  </View>
                ))
              )}
              <T v="small" color={c.ink2}>
                Customers rate it {o.data.feedback.average ?? '–'} / 5 ({o.data.feedback.count}{' '}
                ratings)
              </T>
            </Card>
          </View>
        </>
      )}

      <View style={[st.cols, stack && st.colsStack]}>
        <Card style={stack ? st.full : { flex: 1, minWidth: 320 }}>
          <View style={{ gap: 2 }}>
            <T v="heading">Runs out most</T>
            <T v="small" color={c.ink2}>
              Last 30 days, with what to order to cover two weeks
            </T>
          </View>
          {(stock.data?.products ?? [])
            .filter((p) => p.runOuts > 0 || p.status !== 'ok' || (p.daysLeft ?? 99) < 7)
            .slice(0, 6)
            .map((p) => (
              <View key={p.id} style={st.top}>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <T v="strong" lines={1}>
                    {p.name}
                  </T>
                  <T v="small" color={c.ink2} lines={2}>
                    {p.stock} left
                    {p.daysLeft !== null ? ` · ~${p.daysLeft}d` : ''}
                    {p.runOuts ? ` · out ${p.runOuts}×` : ''}
                  </T>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  {p.status !== 'ok' ? (
                    <Pill
                      label={p.status === 'out' ? 'Sold out' : 'Low'}
                      tone={p.status === 'out' ? 'bad' : 'warn'}
                    />
                  ) : null}
                  {p.suggestedRestock ? (
                    <T v="strong" color={c.accent}>
                      +{p.suggestedRestock}
                    </T>
                  ) : null}
                </View>
              </View>
            ))}
        </Card>
        <Card style={[stack ? st.full : { flex: 1, minWidth: 320 }, { gap: 0, padding: 0 }]}>
          <T v="heading" style={{ padding: compact ? 16 : 20, paddingBottom: 8 }}>
            What happened
          </T>
          {(activity.data ?? []).map((a) => (
            <View
              key={a.id}
              style={[
                list.row,
                compact && list.rowCompact,
                { paddingVertical: 11, alignItems: compact ? 'flex-start' : 'center' },
              ]}
            >
              <View style={compact ? { paddingTop: 3 } : undefined}>
                {a.actorKind === 'integration' ? (
                  <Sparkle size={18} color={c.friday} weight="fill" />
                ) : (
                  <View style={st.dot} />
                )}
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <T v="small" lines={2}>
                  <Text
                    style={[t.label, { color: a.actorKind === 'integration' ? c.friday : c.ink }]}
                  >
                    {a.actor}
                  </Text>{' '}
                  {a.summary}
                </T>
                {compact ? (
                  <T v="small" color={c.ink3} style={{ fontSize: 12 }}>
                    {when(a.at)}
                  </T>
                ) : null}
              </View>
              {!compact ? (
                <T v="small" color={c.ink3}>
                  {when(a.at)}
                </T>
              ) : null}
            </View>
          ))}
        </Card>
      </View>
    </Page>
  );
}

function Bars({
  days,
  format,
  compact,
}: {
  days: { date: string; revenue: number; sales: number }[];
  format: (n: number) => string;
  compact: boolean;
}) {
  const [w, setW] = useState(0);
  const h = compact ? 120 : 150;
  const max = Math.max(1, ...days.map((d) => d.revenue));
  const gap = days.length > 14 ? 3 : compact ? 6 : 8;
  const bw = days.length ? (w - gap * (days.length - 1)) / days.length : 0;
  const best = days.reduce(
    (b, d) => (d.revenue > b.revenue ? d : b),
    days[0] ?? { date: '', revenue: 0, sales: 0 },
  );
  return (
    <View onLayout={(e) => setW(e.nativeEvent.layout.width)} style={{ gap: 8 }}>
      {w > 0 ? (
        <Svg width={w} height={h}>
          {days.map((d, i) => {
            const bh = Math.max(3, (d.revenue / max) * (h - 4));
            return (
              <Rect
                key={d.date}
                x={i * (bw + gap)}
                y={h - bh}
                width={Math.max(1, bw)}
                height={bh}
                rx={Math.min(6, bw / 2)}
                fill={i === days.length - 1 ? c.accent : c.sunk}
              />
            );
          })}
        </Svg>
      ) : (
        <View style={{ height: h }} />
      )}
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          gap: 8,
          flexWrap: 'wrap',
        }}
      >
        <T v="small" color={c.ink3}>
          {days[0]?.date.slice(5) ?? ''}
        </T>
        {best.revenue > 0 ? (
          <T v="small" color={c.ink2} style={{ flexShrink: 1, textAlign: 'center' }} lines={1}>
            Best {best.date.slice(5)}: {format(best.revenue)}
          </T>
        ) : null}
        <T v="small" color={c.accent}>
          Today
        </T>
      </View>
    </View>
  );
}

const st = StyleSheet.create({
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  cols: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, alignItems: 'flex-start' },
  colsStack: { flexDirection: 'column', flexWrap: 'nowrap', alignItems: 'stretch', gap: 12 },
  full: { width: '100%' },
  methods: { flexDirection: 'row', gap: 28, paddingTop: 4, flexWrap: 'wrap' },
  methodsCompact: { gap: 12, justifyContent: 'space-between' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.line, marginHorizontal: 5 },
});
