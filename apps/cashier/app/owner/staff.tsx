import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CaretLeft, CaretRight, Plus } from 'phosphor-react-native';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useApi } from '../../src/api';
import { money, monthName, shiftMonth, when } from '../../src/format';
import { list, Page } from '../../src/page';
import { c, r, t } from '../../src/theme';
import {
  Button,
  Card,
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

type Row = NonNullable<ReturnType<typeof useSalaries>['data']>['staff'][number];
const useSalaries = (period: string | undefined) => {
  const api = useApi();
  return useQuery({ queryKey: ['salaries', period ?? 'now'], queryFn: () => api.salaries(period) });
};

export default function Staff() {
  const api = useApi();
  const qc = useQueryClient();
  const { compact } = useViewport();
  const [period, setPeriod] = useState<string | undefined>(undefined);
  const [paying, setPaying] = useState<Row | null>(null);
  const [adding, setAdding] = useState(false);
  const [spending, setSpending] = useState(false);
  const shop = useQuery({ queryKey: ['shop'], queryFn: api.shop });
  const sal = useSalaries(period);
  const expenses = useQuery({ queryKey: ['expenses', 30], queryFn: () => api.expenses(30) });
  const cur = shop.data?.currency ?? 'JOD';
  const m = (n: number) => money(n, cur);
  const shown = sal.data?.period ?? period ?? '';

  return (
    <Page
      title="Staff and salaries"
      note={
        sal.data
          ? `${m(sal.data.paid)} of ${m(sal.data.total)} ${cur} paid for ${monthName(shown)}`
          : undefined
      }
      actions={
        <>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 2,
              backgroundColor: c.surface,
              borderRadius: r.pill,
              borderWidth: 1,
              borderColor: c.line,
              paddingHorizontal: 4,
              minHeight: compact ? 44 : 48,
            }}
          >
            <Pressable
              disabled={!shown}
              onPress={() => shown && setPeriod(shiftMonth(shown, -1))}
              hitSlop={8}
              style={{ padding: 8, opacity: shown ? 1 : 0.4 }}
              accessibilityLabel="Previous month"
            >
              <CaretLeft size={18} color={c.ink} />
            </Pressable>
            <T
              v={compact ? 'label' : 'strong'}
              style={{
                minWidth: compact ? 108 : 130,
                textAlign: 'center',
                fontSize: compact ? 14 : 16,
              }}
              lines={1}
            >
              {shown ? monthName(shown) : ''}
            </T>
            <Pressable
              disabled={!shown}
              onPress={() => shown && setPeriod(shiftMonth(shown, 1))}
              hitSlop={8}
              style={{ padding: 8, opacity: shown ? 1 : 0.4 }}
              accessibilityLabel="Next month"
            >
              <CaretRight size={18} color={c.ink} />
            </Pressable>
          </View>
          <Button
            label="Add person"
            icon={<Plus size={18} color={c.ink} weight="bold" />}
            onPress={() => setAdding(true)}
          />
        </>
      }
    >
      <ErrorNote error={sal.error} />
      {sal.isLoading ? (
        <Loading />
      ) : !sal.data?.staff.length ? (
        <Empty
          title="Nobody on staff yet"
          body="Add the people who work here, with their monthly salary."
        />
      ) : (
        <View style={list.box}>
          {sal.data.staff.map((p) =>
            compact ? (
              <View
                key={p.id}
                style={[
                  list.row,
                  list.rowCompact,
                  { flexDirection: 'column', alignItems: 'stretch', gap: 10 },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <T v="strong" lines={1}>
                      {p.name}
                    </T>
                    <T v="small" color={c.ink2}>
                      {p.role} · {m(p.salary)}/mo, due on the {p.payDay}
                      {p.payDay === 1 ? 'st' : p.payDay === 2 ? 'nd' : p.payDay === 3 ? 'rd' : 'th'}
                    </T>
                  </View>
                  <Pill
                    label={
                      {
                        paid: 'Paid',
                        partly: `${m(p.due)} left`,
                        due: 'Due',
                        upcoming: 'Upcoming',
                      }[p.status]
                    }
                    tone={
                      { paid: 'good', partly: 'warn', due: 'bad', upcoming: 'plain' }[
                        p.status
                      ] as 'good'
                    }
                  />
                </View>
                {p.due > 0 ? (
                  <Button
                    label={`Pay ${m(p.due)} ${cur}`}
                    kind="primary"
                    onPress={() => setPaying(p)}
                  />
                ) : (
                  <T v="small" color={c.good}>
                    Paid {m(p.paid)} {cur}
                  </T>
                )}
              </View>
            ) : (
              <View key={p.id} style={list.row}>
                <View style={{ flex: 1, gap: 2 }}>
                  <T v="strong">{p.name}</T>
                  <T v="small" color={c.ink2}>
                    {p.role} · {m(p.salary)} a month, due on the {p.payDay}
                    {p.payDay === 1 ? 'st' : p.payDay === 2 ? 'nd' : p.payDay === 3 ? 'rd' : 'th'}
                  </T>
                </View>
                <Pill
                  label={
                    {
                      paid: 'Paid',
                      partly: `${m(p.due)} left`,
                      due: 'Due',
                      upcoming: 'Not yet due',
                    }[p.status]
                  }
                  tone={
                    { paid: 'good', partly: 'warn', due: 'bad', upcoming: 'plain' }[
                      p.status
                    ] as 'good'
                  }
                />
                <View style={{ minWidth: 170, alignItems: 'flex-end' }}>
                  {p.due > 0 ? (
                    <Button label={`Pay ${m(p.due)}`} kind="primary" onPress={() => setPaying(p)} />
                  ) : (
                    <T color={c.good}>{m(p.paid)}</T>
                  )}
                </View>
              </View>
            ),
          )}
        </View>
      )}

      <Card>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <View style={{ flex: 1, minWidth: 160, gap: 2 }}>
            <T v="heading">Running costs</T>
            <T v="small" color={c.ink2}>
              Last 30 days: {m(expenses.data?.total ?? 0)} {cur}
            </T>
          </View>
          <Button label="Add expense" onPress={() => setSpending(true)} />
        </View>
        {(expenses.data?.expenses ?? []).slice(0, 8).map((e) =>
          compact ? (
            <View
              key={e.id}
              style={{
                gap: 2,
                paddingVertical: 8,
                borderTopWidth: 1,
                borderColor: c.line,
              }}
            >
              <View style={{ flexDirection: 'row', gap: 10, alignItems: 'baseline' }}>
                <T v="strong" style={{ flex: 1, minWidth: 0, fontSize: 15 }} lines={2}>
                  {e.category}
                  {e.note ? ` · ${e.note}` : ''}
                </T>
                <Text style={[t.strong, { fontSize: 15, color: c.ink }]}>{m(e.amount)}</Text>
              </View>
              <T v="small" color={c.ink3} style={{ fontSize: 12 }}>
                {when(e.at)} · by {e.actor}
              </T>
            </View>
          ) : (
            <View key={e.id} style={{ flexDirection: 'row', gap: 12 }}>
              <T v="small" color={c.ink3} style={{ width: 110 }}>
                {when(e.at)}
              </T>
              <T v="small" style={{ flex: 1 }}>
                {e.category}
                {e.note ? ` · ${e.note}` : ''} <Text style={{ color: c.ink3 }}>by {e.actor}</Text>
              </T>
              <Text style={[t.small, { color: c.ink }]}>{m(e.amount)}</Text>
            </View>
          ),
        )}
      </Card>

      <PaySheet
        row={paying}
        period={shown}
        currency={cur}
        onClose={() => setPaying(null)}
        onDone={() => void qc.invalidateQueries({ queryKey: ['salaries'] })}
      />
      <AddPerson open={adding} onClose={() => setAdding(false)} />
      <AddExpense open={spending} currency={cur} onClose={() => setSpending(false)} />
    </Page>
  );
}

function PaySheet({
  row,
  period,
  currency,
  onClose,
  onDone,
}: {
  row: Row | null;
  period: string;
  currency: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const api = useApi();
  const { compact } = useViewport();
  const [method, setMethod] = useState<'cash' | 'cliq' | 'bank'>('cash');
  const pay = useMutation({
    mutationFn: () => api.paySalary(row?.id ?? '', { period, method }),
    onSuccess: () => {
      onDone();
      onClose();
    },
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: clear stale error when opening another staff payout
  useEffect(() => {
    pay.reset();
  }, [row?.id, period]);
  return (
    <Sheet open={!!row} onClose={onClose} title={row ? `Pay ${row.name}` : ''} width={480}>
      <Text
        style={[t.display, compact && { fontSize: 32, lineHeight: 36 }, { color: c.ink }]}
        numberOfLines={1}
        adjustsFontSizeToFit
      >
        {money(row?.due ?? 0, currency)} {currency}
      </Text>
      <T color={c.ink2}>Salary for {monthName(period)}.</T>
      <Chips
        value={method}
        onChange={setMethod}
        options={[
          { value: 'cash', label: 'Cash' },
          { value: 'cliq', label: 'CliQ' },
          { value: 'bank', label: 'Bank' },
        ]}
      />
      <ErrorNote error={pay.error} />
      <Button
        label="Mark as paid"
        kind="primary"
        size="l"
        busy={pay.isPending}
        onPress={() => pay.mutate()}
      />
    </Sheet>
  );
}

function AddPerson({ open, onClose }: { open: boolean; onClose: () => void }) {
  const api = useApi();
  const qc = useQueryClient();
  const [f, setF] = useState({ name: '', role: '', salary: '', payDay: '1' });
  const add = useMutation({
    mutationFn: () =>
      api.addEmployee({
        name: f.name.trim(),
        role: f.role.trim() || undefined,
        salary: Number(f.salary),
        payDay: Number(f.payDay) || 1,
      }),
    onSuccess: () => {
      setF({ name: '', role: '', salary: '', payDay: '1' });
      void qc.invalidateQueries({ queryKey: ['salaries'] });
      onClose();
    },
  });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Sheet open={open} onClose={onClose} title="Add a person" width={480}>
      <Field label="Name" value={f.name} onChangeText={set('name')} autoCapitalize="words" />
      <Field label="Role" value={f.role} onChangeText={set('role')} placeholder="Staff" />
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Field
          label="Monthly salary"
          value={f.salary}
          onChangeText={set('salary')}
          keyboardType="decimal-pad"
          style={{ flex: 1 }}
        />
        <Field
          label="Paid on day"
          value={f.payDay}
          onChangeText={set('payDay')}
          keyboardType="number-pad"
          style={{ flex: 1 }}
        />
      </View>
      <ErrorNote error={add.error} />
      <Button
        label="Add"
        kind="primary"
        busy={add.isPending}
        disabled={f.name.trim().length < 2 || !(Number(f.salary) >= 0) || !f.salary}
        onPress={() => add.mutate()}
      />
    </Sheet>
  );
}

function AddExpense({
  open,
  currency,
  onClose,
}: {
  open: boolean;
  currency: string;
  onClose: () => void;
}) {
  const api = useApi();
  const qc = useQueryClient();
  const [f, setF] = useState({ category: '', amount: '', note: '' });
  const add = useMutation({
    mutationFn: () =>
      api.addExpense({
        category: f.category.trim(),
        amount: Number(f.amount),
        ...(f.note.trim() ? { note: f.note.trim() } : {}),
      }),
    onSuccess: () => {
      setF({ category: '', amount: '', note: '' });
      void qc.invalidateQueries({ queryKey: ['expenses'] });
      onClose();
    },
  });
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return (
    <Sheet open={open} onClose={onClose} title="Add an expense" width={480}>
      <Field
        label="What for"
        value={f.category}
        onChangeText={set('category')}
        placeholder="Rent, electricity, cleaning…"
      />
      <Field
        label={`Amount, ${currency}`}
        value={f.amount}
        onChangeText={set('amount')}
        keyboardType="decimal-pad"
      />
      <Field label="Note (optional)" value={f.note} onChangeText={set('note')} />
      <ErrorNote error={add.error} />
      <Button
        label="Add expense"
        kind="primary"
        busy={add.isPending}
        disabled={f.category.trim().length < 2 || !(Number(f.amount) > 0)}
        onPress={() => add.mutate()}
      />
    </Sheet>
  );
}
