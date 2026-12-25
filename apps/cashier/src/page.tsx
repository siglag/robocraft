import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { c } from './theme';
import { T, useViewport } from './ui';

/** A back-office page: a title with its actions, then the content, scrolling. */
export function Page({
  title,
  note,
  actions,
  children,
  refreshing,
  onRefresh,
}: {
  title: string;
  note?: string;
  actions?: ReactNode;
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const { compact } = useViewport();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={
        Platform.OS === 'ios' ? 'padding' : Platform.OS === 'android' ? 'height' : undefined
      }
    >
      <ScrollView
        contentContainerStyle={[
          st.wrap,
          compact && st.wrapCompact,
          { paddingBottom: Math.max(compact ? 48 : 80, insets.bottom + 28) },
        ]}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined
        }
      >
        <View style={[st.head, compact && st.headCompact]}>
          <View style={{ flex: compact ? undefined : 1, gap: 4 }}>
            <T v="title" style={compact ? { fontSize: 23, lineHeight: 28 } : undefined}>
              {title}
            </T>
            {note ? (
              <T v="small" color={c.ink2}>
                {note}
              </T>
            ) : null}
          </View>
          {actions ? <View style={st.actions}>{actions}</View> : null}
        </View>
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** A row in a list: content on the left, figures on the right. */
export const list = StyleSheet.create({
  box: { backgroundColor: c.surface, borderRadius: 16, overflow: 'hidden' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.line,
  },
  rowCompact: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
});

const st = StyleSheet.create({
  wrap: { padding: 28, gap: 20, paddingBottom: 80 },
  wrapCompact: { padding: 16, gap: 14 },
  head: { flexDirection: 'row', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' },
  headCompact: { flexDirection: 'column', alignItems: 'stretch', gap: 12 },
  actions: { flexDirection: 'row', gap: 10, alignItems: 'center', flexWrap: 'wrap' },
});
