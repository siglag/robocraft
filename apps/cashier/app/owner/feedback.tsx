import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Star } from 'phosphor-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { useApi } from '../../src/api';
import { when } from '../../src/format';
import { list, Page } from '../../src/page';
import { c } from '../../src/theme';
import { Button, Chips, Empty, ErrorNote, Loading, Pill, T, useViewport } from '../../src/ui';

export default function Feedback() {
  const api = useApi();
  const qc = useQueryClient();
  const { compact } = useViewport();
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const rows = useQuery({
    queryKey: ['feedback', filter],
    queryFn: () => api.feedbackList(filter === 'open' ? true : undefined),
  });
  const resolve = useMutation({
    mutationFn: (id: string) => api.resolveFeedback(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['feedback'] }),
  });

  return (
    <Page
      title="Feedback"
      note="What customers said after paying."
      actions={
        <Chips
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'open', label: 'Not handled' },
            { value: 'all', label: 'All' },
          ]}
        />
      }
    >
      <ErrorNote error={rows.error ?? resolve.error} />
      {rows.isLoading ? (
        <Loading />
      ) : !rows.data?.length ? (
        <Empty title={filter === 'open' ? 'All handled' : 'No feedback yet'} />
      ) : (
        <View style={list.box}>
          {rows.data.map((x) =>
            compact ? (
              <View
                key={x.id}
                style={[
                  list.row,
                  list.rowCompact,
                  { flexDirection: 'column', alignItems: 'stretch', gap: 8 },
                ]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View style={{ flexDirection: 'row', gap: 2 }}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star
                        key={n}
                        size={15}
                        weight="fill"
                        color={n <= x.rating ? (x.rating <= 2 ? c.bad : '#e8a400') : c.line}
                      />
                    ))}
                  </View>
                  <T v="small" color={c.ink2} style={{ flex: 1, minWidth: 0 }} lines={1}>
                    {when(x.at)}
                    {x.customer ? ` · ${x.customer.name}` : ''}
                  </T>
                  {x.resolved ? <Pill label="Handled" tone="good" /> : null}
                </View>
                <T>{x.comment ?? <T color={c.ink3}>No comment</T>}</T>
                {!x.resolved ? (
                  <Button
                    label="Mark handled"
                    onPress={() => resolve.mutate(x.id)}
                    busy={resolve.isPending && resolve.variables === x.id}
                    style={{ alignSelf: 'flex-start' }}
                  />
                ) : null}
              </View>
            ) : (
              <View key={x.id} style={[list.row, { alignItems: 'flex-start' }]}>
                <View style={{ flexDirection: 'row', gap: 2, paddingTop: 3 }}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <Star
                      key={n}
                      size={16}
                      weight="fill"
                      color={n <= x.rating ? (x.rating <= 2 ? c.bad : '#e8a400') : c.line}
                    />
                  ))}
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <T>{x.comment ?? <T color={c.ink3}>No comment</T>}</T>
                  <T v="small" color={c.ink2}>
                    {when(x.at)}
                    {x.customer ? ` · ${x.customer.name}` : ''}
                  </T>
                </View>
                {x.resolved ? (
                  <Pill label="Handled" tone="good" />
                ) : (
                  <Button
                    label="Mark handled"
                    onPress={() => resolve.mutate(x.id)}
                    busy={resolve.isPending && resolve.variables === x.id}
                  />
                )}
              </View>
            ),
          )}
        </View>
      )}
    </Page>
  );
}
