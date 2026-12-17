import {
  type ChatState,
  chatReducer,
  elapsed,
  emptyChat,
  type LiveTurn,
  liveStatus,
  type TimelineItem,
  timeline,
} from '@friday/api-client';
import type { MessageDto } from '@friday/contracts';
import { useQuery } from '@tanstack/react-query';
import { ArrowUp, Square } from 'lucide-react-native';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { AppState, FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { FadeIn, useReducedMotion } from 'react-native-reanimated';
import { useClient, useServerEvents } from '../../src/client';
import { haptic } from '../../src/haptics';
import { RichText } from '../../src/rich-text';
import { radius, theme as t, type } from '../../src/theme';
import { IconButton, Mark, Press, Screen } from '../../src/ui';
import { useNow, WorkLog } from '../../src/work-log';

const uuid = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

/** Starters that fit any business, and show that Friday remembers. */
const STARTERS = [
  'What should I focus on today?',
  'Remember that I prefer short answers',
  'What do you know about me so far?',
];

/** The thread's messages and Friday's live turn, kept by the shared chat state. */
function useChat(threadId: string) {
  const { api, send, connected } = useClient();
  const [state, dispatch] = useReducer(
    (s: ChatState, a: Parameters<typeof chatReducer>[1]) => chatReducer(s, a, threadId),
    emptyChat,
  );
  const messages = useQuery({
    queryKey: ['messages', threadId],
    queryFn: () => api.messages(threadId),
    enabled: !!threadId,
  });
  const turn = useQuery({
    queryKey: ['turn', threadId],
    queryFn: () => api.turn(threadId),
    enabled: !!threadId,
    staleTime: 0,
  });
  useEffect(() => {
    if (messages.data) dispatch({ type: 'loaded', messages: messages.data });
  }, [messages.data]);
  useEffect(() => {
    if (turn.data?.turn) dispatch({ type: 'event', event: turn.data.turn });
  }, [turn.data]);

  // Back online or back in the app: catch up on what happened meanwhile.
  const refresh = useRef(() => {});
  refresh.current = () => {
    void messages.refetch();
    void turn.refetch();
  };
  const was = useRef(connected);
  useEffect(() => {
    if (connected && !was.current) refresh.current();
    was.current = connected;
  }, [connected]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh.current();
    });
    return () => sub.remove();
  }, []);
  useServerEvents((event) => {
    if (event.type === 'message.done' && event.message.threadId === threadId) haptic.tick();
    dispatch({ type: 'event', event });
  });

  const post = useCallback(
    (text: string) => {
      const clientId = uuid();
      if (!send({ type: 'message.send', threadId, clientMessageId: clientId, text })) return false;
      dispatch({ type: 'sending', clientId, text, at: new Date().toISOString() });
      return true;
    },
    [send, threadId],
  );
  const stop = useCallback(() => {
    if (send({ type: 'message.cancel', threadId })) {
      haptic.firm();
      dispatch({ type: 'stopping' });
    }
  }, [send, threadId]);
  return { state, loaded: messages.isSuccess, connected, post, stop };
}

export default function Chat() {
  const { api } = useClient();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const threadId = me.data?.defaultThreadId ?? '';
  const { state, loaded, connected, post, stop } = useChat(threadId);
  const [text, setText] = useState('');
  const live = state.live;

  const submit = (body = text.trim()) => {
    if (!body || !threadId) return;
    if (post(body)) {
      haptic.tick();
      setText('');
    }
  };

  // Newest first: the list is inverted so it opens at the latest message, with no jump.
  const data = [...timeline(state)].reverse();
  const empty = loaded && data.length === 0;
  const canSend = connected && !!text.trim();

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" automaticOffset style={{ flex: 1 }}>
        {empty ? (
          <Welcome onPick={submit} disabled={!connected} />
        ) : (
          <FlatList
            inverted
            data={data}
            keyExtractor={(i) => i.key}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 12, gap: 18 }}
            renderItem={({ item }) => <Row item={item} />}
          />
        )}
        <View style={styles.composerBar}>
          {live && <WorkingBar turn={live} onStop={stop} />}
          {state.error && !live && (
            <Text style={[type.footnote, { color: t.bad, paddingHorizontal: 6 }]}>
              {state.error}
            </Text>
          )}
          <View style={styles.composer}>
            <TextInput
              value={text}
              onChangeText={setText}
              multiline
              placeholder={
                !connected
                  ? 'Reconnecting…'
                  : live
                    ? 'Add something while Friday works'
                    : 'Message Friday'
              }
              placeholderTextColor={t.faint}
              selectionColor={t.brand}
              cursorColor={t.brand}
              style={styles.input}
              testID="composer"
            />
            {live && !text.trim() ? (
              <IconButton
                icon={Square}
                label="Stop Friday"
                kind="secondary"
                size={34}
                disabled={!connected || live.stopping}
                onPress={stop}
                testID="stop"
              />
            ) : (
              <IconButton
                icon={ArrowUp}
                label={live ? 'Send to Friday while it works' : 'Send'}
                kind={canSend ? 'primary' : 'secondary'}
                size={34}
                disabled={!canSend}
                onPress={() => submit()}
                testID="send"
              />
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

/** What Friday is doing now, for how long, and Stop. */
function WorkingBar({ turn, onStop }: { turn: LiveTurn; onStop: () => void }) {
  const now = useNow(true);
  const steps = turn.activity.length;
  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      style={styles.working}
      accessibilityRole="summary"
    >
      <View style={styles.liveDot} />
      <Text
        numberOfLines={1}
        style={[type.footnote, { color: t.ink, fontWeight: '600', flexShrink: 1 }]}
      >
        {liveStatus(turn)}…
      </Text>
      <Text style={[type.footnote, { color: t.muted }]}>
        {elapsed(now - Date.parse(turn.startedAt))}
        {steps ? ` · ${steps} ${steps === 1 ? 'step' : 'steps'}` : ''}
      </Text>
      <Press onPress={onStop} disabled={turn.stopping} style={styles.stop}>
        <Text style={[type.footnote, { color: t.ink, fontWeight: '600' }]}>
          {turn.stopping ? 'Stopping…' : 'Stop'}
        </Text>
      </Press>
    </Animated.View>
  );
}

function Row({ item }: { item: TimelineItem }) {
  if (item.kind === 'live') return <LiveReply turn={item.turn} />;
  if (item.kind === 'outgoing') return <Outgoing text={item.text} state={item.state} />;
  return <Message message={item.message} />;
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function Message({ message: m }: { message: MessageDto }) {
  if (m.role === 'notice')
    return (
      <View style={styles.notice}>
        <Text style={[type.footnote, { color: t.muted, textAlign: 'center' }]}>{m.text}</Text>
      </View>
    );
  if (m.role === 'user')
    return (
      <View style={{ alignItems: 'flex-end', gap: 3 }}>
        <View style={styles.mine}>
          <Text style={[type.body, { color: t.brandInk }]} selectable>
            {m.text}
          </Text>
        </View>
        <Text style={[type.caption, { color: t.faint }]}>{time(m.createdAt)}</Text>
      </View>
    );
  // Friday's words sit on the page, full width, like a person writing to you.
  return (
    <View>
      <WorkLog activity={m.activity ?? []} durationMs={m.durationMs} />
      {!!m.text && <RichText text={m.text} />}
      {m.stopped && (
        <Text style={[type.footnote, { color: t.muted, marginTop: 4 }]}>
          {m.text ? 'You stopped Friday here.' : 'You stopped Friday before it answered.'}
        </Text>
      )}
      <Text style={[type.caption, { color: t.faint, marginTop: 4 }]}>{time(m.createdAt)}</Text>
    </View>
  );
}

function LiveReply({ turn }: { turn: LiveTurn }) {
  return (
    <View>
      <WorkLog activity={turn.activity} live />
      {turn.text ? (
        <RichText text={`${turn.text} ▍`} />
      ) : (
        turn.activity.length === 0 && <Thinking />
      )}
    </View>
  );
}

function Outgoing({ text, state }: { text: string; state: 'sending' | 'queued' | 'failed' }) {
  return (
    <View style={{ alignItems: 'flex-end', gap: 3 }}>
      <View
        style={[
          styles.mine,
          state === 'queued' && styles.queued,
          state === 'sending' && { opacity: 0.7 },
          state === 'failed' && { backgroundColor: t.badSoft },
        ]}
      >
        <Text style={[type.body, { color: state === 'queued' ? t.ink : t.brandInk }]} selectable>
          {text}
        </Text>
      </View>
      <Text style={[type.caption, { color: state === 'failed' ? t.bad : t.faint }]}>
        {state === 'queued'
          ? 'Queued: Friday reads it before its next step'
          : state === 'failed'
            ? 'Not sent'
            : 'Sending…'}
      </Text>
    </View>
  );
}

/** Friday is working on a reply: three soft dots. Still dots under reduced motion. */
function Thinking() {
  const reduced = useReducedMotion();
  return (
    <View
      style={{ flexDirection: 'row', gap: 5, paddingVertical: 10 }}
      accessibilityLabel="Friday is thinking"
    >
      {[0, 160, 320].map((delay) => (
        <Animated.View
          key={delay}
          style={[
            styles.dot,
            !reduced && {
              animationName: {
                '0%': { opacity: 0.25 },
                '40%': { opacity: 1 },
                '80%': { opacity: 0.25 },
              },
              animationDuration: 1100,
              animationDelay: delay,
              animationIterationCount: 'infinite',
              animationTimingFunction: 'ease-in-out',
            },
          ]}
        />
      ))}
    </View>
  );
}

function Welcome({ onPick, disabled }: { onPick: (s: string) => void; disabled: boolean }) {
  return (
    <View style={styles.welcome}>
      <Mark size={56} />
      <Text style={[type.largeTitle, { color: t.ink, marginTop: 20 }]}>Hi, I'm Friday</Text>
      <Text style={[type.callout, { color: t.muted, textAlign: 'center', maxWidth: 300 }]}>
        Ask me about the business, tell me what to remember, or tap the phone to talk.
      </Text>
      <View style={{ gap: 8, marginTop: 24, alignSelf: 'stretch' }}>
        {STARTERS.map((s) => (
          <Press key={s} onPress={() => onPick(s)} disabled={disabled} style={styles.starter}>
            <Text style={[type.callout, { color: t.ink }]}>{s}</Text>
          </Press>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  mine: {
    alignSelf: 'flex-end',
    maxWidth: '82%',
    backgroundColor: t.brand,
    borderRadius: 20,
    borderBottomRightRadius: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  queued: {
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: t.muted,
  },
  notice: {
    alignSelf: 'center',
    maxWidth: '90%',
    backgroundColor: t.card,
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: t.muted, opacity: 0.25 },
  composerBar: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 10, gap: 8 },
  working: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: t.card,
    borderColor: t.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingLeft: 12,
    paddingRight: 4,
    paddingVertical: 4,
  },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: t.brand },
  stop: {
    marginLeft: 'auto',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.sm,
    backgroundColor: t.raised,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    backgroundColor: t.card,
    borderColor: t.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 24,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 6,
  },
  input: { ...type.body, flex: 1, color: t.ink, maxHeight: 132, paddingVertical: 5 },
  welcome: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, padding: 24 },
  starter: {
    backgroundColor: t.card,
    borderColor: t.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.md,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
});
