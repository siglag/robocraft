import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ShieldCheckIcon as ShieldCheck } from 'phosphor-react-native';
import { Alert } from 'react-native';
import { useClient } from '../../src/client';
import { haptic } from '../../src/haptics';
import { SettingsPage } from '../../src/page';
import { theme as t } from '../../src/theme';
import { Row, Section } from '../../src/ui';

export default function Permissions() {
  const { api } = useClient();
  const queryClient = useQueryClient();
  const rules = useQuery({ queryKey: ['rules'], queryFn: api.rules });
  const decideRule = useMutation({
    mutationFn: (v: { id: string; ok: boolean }) =>
      v.ok ? api.confirmRule(v.id) : api.rejectRule(v.id),
    onSuccess: (_, v) => {
      if (v.ok) haptic.success();
      void queryClient.invalidateQueries({ queryKey: ['rules'] });
    },
  });
  const askRule = (id: string, sentence: string) =>
    Alert.alert('Let Friday work this way?', sentence, [
      { text: 'Not now', style: 'cancel' },
      { text: 'Reject', style: 'destructive', onPress: () => decideRule.mutate({ id, ok: false }) },
      { text: 'Confirm', onPress: () => decideRule.mutate({ id, ok: true }) },
    ]);
  return (
    <SettingsPage title="What Friday may do">
      <Section
        title="What Friday may do alone"
        footer="To change a rule, just ask Friday. New rules wait here until you confirm them."
      >
        {(rules.data ?? []).length === 0 ? (
          <Row title="No rules yet" subtitle="Friday asks you before anything that matters." />
        ) : (
          (rules.data ?? []).map((r) => {
            const sentence =
              r.sentence ??
              `${r.riskTier}: ${r.mode}${r.spendLimit !== null ? ` up to ${r.spendLimit} ${r.currency ?? ''}` : ''}`;
            const proposed = r.state === 'Proposed';
            return (
              <Row
                key={r.id}
                icon={ShieldCheck}
                tint={r.state === 'Active' ? t.good : proposed ? t.warn : t.faint}
                title={sentence}
                subtitle={
                  proposed
                    ? 'Waiting for you · tap to confirm'
                    : r.state === 'Active'
                      ? undefined
                      : r.state
                }
                busy={decideRule.isPending && decideRule.variables.id === r.id}
                {...(proposed ? { onPress: () => askRule(r.id, sentence) } : {})}
              />
            );
          })
        )}
      </Section>
    </SettingsPage>
  );
}
