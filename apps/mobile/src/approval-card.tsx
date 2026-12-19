import type { ApprovalDto, RiskTier } from '@friday/contracts';
import { CaretDownIcon as CaretDown, CheckIcon as Check, XIcon as X } from 'phosphor-react-native';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { font, radius, theme as t, themed, type } from './theme';
import { Button, Press } from './ui';

const tierLabel: Record<RiskTier, string> = {
  T0_READ: 'Read',
  T1_REVERSIBLE: 'Reversible',
  T1_MESSAGE: 'Speaks for you',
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
  const [expanded, setExpanded] = useState(false);
  const details = a.details ?? [];
  const tone =
    a.state === 'Approved'
      ? t.good
      : a.state === 'Rejected'
        ? t.bad
        : confirming
          ? t.brand
          : open
            ? t.sky
            : t.faint;
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.chip}>
          <Text style={[type.caption, { color: t.muted, fontFamily: font.medium }]}>
            {tierLabel[a.riskTier]}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={[styles.dot, { backgroundColor: tone }]} />
          <Text style={[type.caption, { color: open ? t.ink : tone, fontFamily: font.semibold }]}>
            {open && !confirming ? 'Waiting for you' : a.state}
          </Text>
        </View>
      </View>
      <Press
        accessibilityLabel={expanded ? 'Hide details' : 'Show details'}
        accessibilityState={{ expanded }}
        disabled={details.length === 0}
        onPress={() => setExpanded((v) => !v)}
        scaleTo={0.99}
        style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8 }}
      >
        <Text style={[type.headline, { flex: 1, color: open ? t.ink : t.muted, fontSize: 17 }]}>
          {a.summary}
        </Text>
        {details.length > 0 && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3, paddingTop: 3 }}>
            <Text style={[type.caption, { color: t.muted }]}>{expanded ? 'Less' : 'Details'}</Text>
            <CaretDown
              size={13}
              color={t.muted}
              style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }}
            />
          </View>
        )}
      </Press>
      {expanded && (
        <View style={styles.details}>
          {details.map((d) => (
            <View key={d.label} style={styles.detail}>
              <Text style={[type.caption, { color: t.muted, fontFamily: font.medium }]}>
                {d.label}
              </Text>
              <Text style={[type.callout, { color: t.ink }]} selectable>
                {d.value}
              </Text>
            </View>
          ))}
          {a.outcome && (
            <View style={styles.detail}>
              <Text style={[type.caption, { color: t.muted, fontFamily: font.medium }]}>
                Result
              </Text>
              <Text
                style={[type.callout, { color: a.outcome.startsWith('Failed') ? t.bad : t.ink }]}
                selectable
              >
                {a.outcome}
              </Text>
            </View>
          )}
        </View>
      )}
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
            kind="primary"
            icon={Check}
            busy={props.busy}
            onPress={() => (confirming ? props.onConfirm : props.onDecide)?.('approve')}
            style={{ flex: 1.4 }}
          />
        </View>
      )}
    </View>
  );
}

const styles = themed(() => ({
  card: {
    backgroundColor: t.card,
    borderRadius: radius.lg,
    padding: 18,
    gap: 12,
    marginBottom: 12,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, justifyContent: 'space-between' },
  chip: {
    backgroundColor: t.raised,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  details: { backgroundColor: t.raised, borderRadius: radius.md, paddingHorizontal: 14 },
  detail: {
    gap: 3,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: t.line,
  },
}));
