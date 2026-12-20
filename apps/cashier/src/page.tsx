import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { c } from './theme';
import { T } from './ui';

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
  return (
    <ScrollView
      contentContainerStyle={st.wrap}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined
      }
    >
      <View style={st.head}>
        <View style={{ flex: 1, gap: 4 }}>
          <T v="title">{title}</T>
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
});

const st = StyleSheet.create({
  wrap: { padding: 28, gap: 20, paddingBottom: 80 },
  head: { flexDirection: 'row', alignItems: 'flex-end', gap: 16, flexWrap: 'wrap' },
  actions: { flexDirection: 'row', gap: 10, alignItems: 'center' },
});
