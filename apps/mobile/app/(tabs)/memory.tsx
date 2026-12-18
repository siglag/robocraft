import type { MemoryDto } from '@friday/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { BrainIcon as Brain, PlusIcon as Plus } from 'phosphor-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { FadeIn, FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useClient } from '../../src/client';
import { haptic } from '../../src/haptics';
import { radius, theme as t, type } from '../../src/theme';
import { Button, EmptyState, IconButton, Press, Screen } from '../../src/ui';

const KEY = ['memories'];

export default function Memory() {
  const { api } = useClient();
  const queryClient = useQueryClient();
  const memories = useQuery({ queryKey: KEY, queryFn: api.memories });
  const [draft, setDraft] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [undo, setUndo] = useState<MemoryDto | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: KEY });

  // Friday saves memories during chats and calls: show them whenever you come back here.
  useFocusEffect(
    useCallback(() => {
      void queryClient.invalidateQueries({ queryKey: KEY });
    }, [queryClient]),
  );

  const add = useMutation({
    mutationFn: (text: string) => api.addMemory({ text }),
    onSuccess: () => {
      haptic.success();
      setDraft('');
    },
    onError: () => haptic.error(),
    onSettled: refresh,
  });
  const save = useMutation({
    mutationFn: (v: { id: string; text: string }) => api.editMemory(v.id, { text: v.text }),
    onSuccess: () => {
      haptic.success();
      setEditing(null);
    },
    onError: () => haptic.error(),
    onSettled: refresh,
  });
  const forget = useMutation({
    mutationFn: (m: MemoryDto) => api.forgetMemory(m.id),
    onMutate: (m) => {
      haptic.firm();
      setEditing(null);
      queryClient.setQueryData<MemoryDto[]>(KEY, (old = []) => old.filter((x) => x.id !== m.id));
      setUndo(m);
    },
    onSettled: refresh,
  });
  const restore = useMutation({
    mutationFn: (m: MemoryDto) => api.addMemory({ text: m.text }),
    onSettled: refresh,
  });

  const list = memories.data ?? [];
  const tooShort = draft.trim().length > 0 && draft.trim().length < 3;

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" automaticOffset style={{ flex: 1 }}>
        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 96 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          refreshControl={
            <RefreshControl
              refreshing={memories.isRefetching}
              onRefresh={refresh}
              tintColor={t.muted}
              colors={[t.brand]}
              progressBackgroundColor={t.raised}
            />
          }
        >
          <Text style={[type.callout, { color: t.muted }]}>
            Friday brings these into every chat and call. Tell it “remember…” anytime, or add one
            here.
          </Text>

          <View style={styles.add}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              multiline
              maxLength={500}
              placeholder="Something Friday should know"
              placeholderTextColor={t.faint}
              selectionColor={t.brand}
              cursorColor={t.brand}
              style={styles.addInput}
              testID="memory-input"
            />
            <IconButton
              icon={Plus}
              label="Remember this"
              kind={draft.trim().length >= 3 ? 'primary' : 'secondary'}
              size={34}
              disabled={draft.trim().length < 3 || add.isPending}
              onPress={() => add.mutate(draft.trim())}
              testID="memory-add"
            />
          </View>
          {tooShort && (
            <Text style={[type.footnote, { color: t.faint, marginTop: -8 }]}>
              A few more words, please.
            </Text>
          )}

          {memories.isSuccess && list.length === 0 ? (
            <EmptyState
              icon={Brain}
              title="Nothing remembered yet"
              body="Tell Friday about yourself and how you like things done. It keeps the important parts here."
            />
          ) : (
            <Animated.View style={styles.group} layout={LinearTransition.duration(220)}>
              {list.map((m, i) => (
                <Animated.View
                  key={m.id}
                  entering={FadeIn.duration(180)}
                  exiting={FadeOut.duration(140)}
                  layout={LinearTransition.duration(220)}
                >
                  {i > 0 && <View style={styles.divider} />}
                  {editing === m.id ? (
                    <EditMemory
                      memory={m}
                      busy={save.isPending}
                      onCancel={() => setEditing(null)}
                      onSave={(text) => save.mutate({ id: m.id, text })}
                      onForget={() => forget.mutate(m)}
                    />
                  ) : (
                    <Press
                      onPress={() => setEditing(m.id)}
                      scaleTo={0.985}
                      style={styles.item}
                      accessibilityHint="Edit or forget"
                    >
                      <Text style={[type.body, { color: t.ink }]}>{m.text}</Text>
                      <Text style={[type.footnote, { color: t.faint }]}>
                        {m.source === 'owner' ? 'Added by you' : 'Learned in conversation'} ·{' '}
                        {ago(m.updatedAt)}
                      </Text>
                    </Press>
                  )}
                </Animated.View>
              ))}
            </Animated.View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
      {undo && (
        <UndoToast
          key={undo.id}
          onUndo={() => {
            restore.mutate(undo);
            setUndo(null);
          }}
          onDone={() => setUndo(null)}
        />
      )}
    </Screen>
  );
}

function EditMemory(props: {
  memory: MemoryDto;
  busy: boolean;
  onSave: (text: string) => void;
  onCancel: () => void;
  onForget: () => void;
}) {
  const [text, setText] = useState(props.memory.text);
  const changed = text.trim() !== props.memory.text && text.trim().length >= 3;
  return (
    <View style={[styles.item, { gap: 12 }]}>
      <TextInput
        value={text}
        onChangeText={setText}
        multiline
        autoFocus
        maxLength={500}
        selectionColor={t.brand}
        cursorColor={t.brand}
        style={[type.body, styles.editInput]}
      />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button title="Forget" kind="danger" onPress={props.onForget} style={{ flex: 1 }} />
        <Button title="Cancel" kind="secondary" onPress={props.onCancel} style={{ flex: 1 }} />
        <Button
          title="Save"
          disabled={!changed}
          busy={props.busy}
          onPress={() => props.onSave(text.trim())}
          style={{ flex: 1 }}
        />
      </View>
    </View>
  );
}

/** Forgetting is one tap; taking it back is one tap too (forgiveness over confirmation). */
function UndoToast({ onUndo, onDone }: { onUndo: () => void; onDone: () => void }) {
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const timer = setTimeout(() => done.current(), 5000);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Animated.View
      entering={FadeInDown.duration(220)}
      exiting={FadeOut.duration(160)}
      style={styles.toast}
    >
      <Text style={[type.callout, { color: t.ink, flex: 1 }]}>Forgotten</Text>
      <Press onPress={onUndo} hitSlop={12} accessibilityLabel="Undo">
        <Text style={[type.headline, { color: t.brand }]}>Undo</Text>
      </Press>
    </Animated.View>
  );
}

function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 7 * 86400) return `${Math.floor(s / 86400)}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const styles = StyleSheet.create({
  add: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    backgroundColor: t.card,
    borderColor: t.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingLeft: 16,
    paddingRight: 8,
    paddingVertical: 8,
  },
  addInput: { ...type.body, flex: 1, color: t.ink, maxHeight: 120, paddingVertical: 4 },
  group: {
    backgroundColor: t.card,
    borderColor: t.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: t.line, marginLeft: 16 },
  item: { paddingHorizontal: 16, paddingVertical: 14, gap: 4 },
  editInput: {
    color: t.ink,
    backgroundColor: t.subtle,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 48,
  },
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    bottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: t.raised,
    borderColor: t.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
});
