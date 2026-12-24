import type { ApprovalDto } from '@friday/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { TrayIcon as Inbox } from 'phosphor-react-native';
import { FlatList, RefreshControl } from 'react-native';
import { ApprovalCard } from '../../src/approval-card';
import { useClient } from '../../src/client';
import { unlockToConfirm } from '../../src/confirm';
import { haptic } from '../../src/haptics';
import { theme as t } from '../../src/theme';
import { EmptyState, Screen } from '../../src/ui';

export default function Approvals() {
  const { api } = useClient();
  const queryClient = useQueryClient();
  const list = useQuery({ queryKey: ['approvals', 'all'], queryFn: () => api.approvals('all') });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['approvals'] });

  /** Approving money or irreversible actions always requires device unlock first (ADR-0009). */
  const act = useMutation({
    mutationFn: async (v: {
      a: ApprovalDto;
      kind: 'decide' | 'confirm';
      d: 'approve' | 'reject';
    }) => {
      const needsUnlock =
        v.d === 'approve' &&
        (v.a.state === 'Confirming' ||
          v.a.riskTier === 'T2_FINANCIAL' ||
          v.a.riskTier === 'T3_LEGAL_IRREVERSIBLE');
      if (needsUnlock && !(await unlockToConfirm(v.a.summary))) return;
      if (v.kind === 'confirm') {
        await api.confirm(v.a.id, v.d);
      } else {
        const updated = await api.decide(v.a.id, v.d, 'app');
        if (updated.state === 'Confirming' && v.d === 'approve') {
          await api.confirm(updated.id, 'approve');
        }
      }
    },
    onSuccess: (_, v) => (v.d === 'approve' ? haptic.success() : haptic.firm()),
    onError: () => haptic.error(),
    onSettled: refresh,
  });

  return (
    <Screen>
      <FlatList
        data={list.data ?? []}
        keyExtractor={(a) => a.id}
        contentContainerStyle={{ padding: 16 }}
        refreshControl={
          <RefreshControl
            refreshing={list.isRefetching}
            onRefresh={refresh}
            tintColor={t.muted}
            colors={[t.brand]}
            progressBackgroundColor={t.raised}
          />
        }
        ListEmptyComponent={
          list.isSuccess ? (
            <EmptyState
              icon={Inbox}
              title="Nothing waiting"
              body="Friday asks here before spending money or doing anything it can't undo."
            />
          ) : undefined
        }
        renderItem={({ item }) => (
          <ApprovalCard
            approval={item}
            busy={act.isPending && act.variables?.a.id === item.id}
            onDecide={(d) => act.mutate({ a: item, kind: 'decide', d })}
            onConfirm={(d) => act.mutate({ a: item, kind: 'confirm', d })}
          />
        )}
      />
    </Screen>
  );
}
