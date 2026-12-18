import type { ApprovalDto } from '@friday/contracts';
import { CheckIcon as Check, XIcon as X } from 'phosphor-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { font, radius, theme as t, type } from './theme';
import { Button, Card } from './ui';

const tierLabel: Record<string, string> = {
  T0_READ: 'Read',
  T1_REVERSIBLE: 'Reversible',
  T2_FINANCIAL: 'Money',
  T3_LEGAL_IRREVERSIBLE: 'Legal · irreversible',
};

export const money = (amount: number | null, currency: string | null) =>
  amount === null
    ? null
    : `${amount.toLocaleString(undefined, { maximumFractionDigits: 3 })} ${currency ?? ''}`.trim();

export function ApprovalCard(props: {
  approval: ApprovalDto;
  busy?: boolean;
  onDecide?: (d: 'approve' | 'reject') => void;
  onConfirm?: (d: 'approve' | 'reject') => void;
}) {
  const a = props.approval;
  const open = !['Approved', 'Rejected', 'Expired'].includes(a.state);
  const confirming = a.state === 'Confirming';
  const amount = money(a.amount, a.currency);
  const tone =
    a.state === 'Approved'
      ? t.good
      : a.state === 'Rejected'
        ? t.bad
        : confirming
          ? t.brand
          : open
            ? t.warn
            : t.faint;
  return (
    <Card style={[{ gap: 10 }, confirming && { borderColor: t.brand, borderWidth: 1.5 }]}>
      <View style={styles.row}>
        <View style={styles.chip}>
          <Text style={[type.caption, { color: t.muted, fontFamily: font.medium }]}>
            {tierLabel[a.riskTier] ?? a.riskTier}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={[styles.dot, { backgroundColor: tone }]} />
          <Text style={[type.caption, { color: tone, fontFamily: font.semibold }]}>
            {open && !confirming ? 'Waiting for you' : a.state}
          </Text>
        </View>
      </View>
      <Text style={[type.headline, { color: open ? t.ink : t.muted, fontSize: 17 }]}>
        {a.summary}
      </Text>
      {amount && (
        <Text
          style={[
            type.largeTitle,
            { color: open ? t.ink : t.muted, fontVariant: ['tabular-nums'] },
          ]}
        >
          {amount}
        </Text>
      )}
      {confirming && (
        <Text style={[type.footnote, { color: t.muted }]}>
          You said yes on the call. Money only moves after you confirm here.
        </Text>
      )}
      {open && (
        <View style={[styles.row, { marginTop: 4 }]}>
          <Button
            title={confirming ? 'Cancel' : 'Reject'}
            kind="secondary"
            icon={X}
            disabled={props.busy}
            onPress={() => (confirming ? props.onConfirm : props.onDecide)?.('reject')}
            style={{ flex: 1 }}
          />
          <Button
            title={confirming ? `Confirm ${amount ?? ''}`.trim() : 'Approve'}
            kind="good"
            icon={Check}
            busy={props.busy}
            onPress={() => (confirming ? props.onConfirm : props.onDecide)?.('approve')}
            style={{ flex: 1.4 }}
          />
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'space-between' },
  chip: {
    backgroundColor: t.subtle,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
