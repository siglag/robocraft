import {
  type ChatState,
  chatReducer,
  emptyChat,
  type LiveTurn,
  liveStatus,
  type TimelineItem,
  timeline,
} from '@friday/api-client';
import type { MessageDto, SendMode } from '@friday/contracts';
import { useQuery } from '@tanstack/react-query';
import {
  ArrowUpIcon as ArrowUp,
  ClockIcon as Clock,
  ArrowBendDownRightIcon as CornerDownRight,
  InfoIcon as Info,
  ArrowCounterClockwiseIcon as RotateCcw,
  ShareNetworkIcon as Share2,
  SquareIcon as Square,
} from 'phosphor-react-native';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  FlatList,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useClient, useServerEvents } from '../../src/client';
import { haptic } from '../../src/haptics';
import { RichText } from '../../src/rich-text';
import { font, radius, theme as t, type } from '../../src/theme';
import { Press, Screen } from '../../src/ui';
import { Shimmer, TurnWork } from '../../src/work-log';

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
    (text: string, mode?: SendMode) => {
      const clientId = uuid();
      const sent = send({
        type: 'message.send',
        threadId,
        clientMessageId: clientId,
        text,
        ...(mode ? { mode } : {}),
      });
      if (!sent) return false;
      dispatch({
        type: 'sending',
        clientId,
        text,
        at: new Date().toISOString(),
        ...(mode ? { mode } : {}),
      });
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

  const submit = (mode?: SendMode, body = text.trim()) => {
    if (!body || !threadId) return;
    if (post(body, mode)) {
      haptic.tick();
      setText('');
    }
  };
  /** Long-press on Send while Friday works: choose how the message lands. */
  const chooseMode = () => {
    if (!live || !text.trim()) return;
    haptic.firm();
    Alert.alert('Send while Friday works', undefined, [
      { text: 'Steer now', onPress: () => submit('steer') },
      { text: 'Queue: after this turn', onPress: () => submit('queue') },
      { text: 'Restart turn with this', style: 'destructive', onPress: () => submit('restart') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const items = timeline(state);
  // Waiting messages sit above the composer; the feed shows the conversation.
  const waiting = items.filter(
    (i): i is Extract<TimelineItem, { kind: 'outgoing' }> =>
      i.kind === 'outgoing' && i.state === 'queued',
  );
  const feed = items.filter((i) => !(i.kind === 'outgoing' && i.state === 'queued')).reverse();
  const empty = loaded && items.length === 0;
  const hasText = !!text.trim();

  return (
    <Screen>
      <KeyboardAvoidingView behavior="padding" automaticOffset style={{ flex: 1 }}>
        {empty ? (
          <Welcome onPick={(s) => submit(undefined, s)} disabled={!connected} />
        ) : (
          <FlatList
            inverted
            data={feed}
            keyExtractor={(i) => i.key}
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12 }}
            renderItem={({ item, index }) => (
              <Row item={item} nextIsUser={isUser(feed[index - 1])} />
            )}
          />
        )}

        <View style={styles.composerBar}>
          {waiting.length > 0 && <Queue items={waiting} />}
          {state.error && !live && <Text style={styles.error}>{state.error}</Text>}
          <View style={styles.composer}>
            <TextInput
              value={text}
              onChangeText={setText}
              multiline
              placeholder={
                !connected
                  ? 'Reconnecting…'
                  : live
                    ? 'Steer Friday, or hold send for more'
                    : 'Ask Friday anything'
              }
              placeholderTextColor={t.muted}
              selectionColor={t.brand}
              cursorColor={t.brand}
              style={styles.input}
              testID="composer"
            />
            {live && !hasText ? (
              <RoundButton
                label="Stop Friday"
                kind="danger"
                disabled={!connected || live.stopping}
                onPress={stop}
                testID="stop"
              >
                <Square size={14} color={t.bad} weight="fill" />
              </RoundButton>
            ) : (
              <RoundButton
                label={live ? 'Send to Friday while it works' : 'Send'}
                kind={connected && hasText ? 'primary' : 'off'}
                disabled={!connected || !hasText}
                onPress={() => submit()}
                onLongPress={chooseMode}
                testID="send"
              >
                <ArrowUp
                  size={19}
                  color={connected && hasText ? t.brandInk : t.faint}
                  weight="bold"
                />
              </RoundButton>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Screen>
  );
}

const isUser = (i: TimelineItem | undefined) =>
  !!i && (i.kind === 'outgoing' || (i.kind === 'message' && i.message.role === 'user'));

function RoundButton(props: {
  label: string;
  kind: 'primary' | 'danger' | 'off';
  disabled?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  testID?: string;
  children: React.ReactNode;
}) {
  const bg = props.kind === 'primary' ? t.brand : props.kind === 'danger' ? t.badSoft : t.raised;
  return (
    <Press
      accessibilityLabel={props.label}
      disabled={props.disabled}
      onPress={props.onPress}
      {...(props.onLongPress ? { onLongPress: props.onLongPress, delayLongPress: 350 } : {})}
      testID={props.testID}
      scaleTo={0.92}
      style={[styles.round, { backgroundColor: bg }]}
    >
      {props.children}
    </Press>
  );
}

const MODE: Record<SendMode, { icon: typeof Clock; label: string }> = {
  steer: { icon: CornerDownRight, label: 'Next step' },
  queue: { icon: Clock, label: 'After this turn' },
  restart: { icon: RotateCcw, label: 'Restarting' },
};

/** Messages Friday hasn't taken in yet, and when it will. */
function Queue({ items }: { items: Extract<TimelineItem, { kind: 'outgoing' }>[] }) {
  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      exiting={FadeOut.duration(120)}
      layout={LinearTransition.duration(180)}
      style={styles.queue}
    >
      <Text style={styles.queueTitle}>
        {items.length} queued {items.length === 1 ? 'message' : 'messages'}
      </Text>
      {items.slice(-3).map((i) => {
        const m = MODE[i.mode];
        return (
          <View key={i.key} style={styles.queueRow}>
            <m.icon size={13} color={t.muted} />
            <Text numberOfLines={1} style={styles.queueText}>
              {i.text}
            </Text>
            <Text style={styles.queueMode}>{m.label}</Text>
          </View>
        );
      })}
    </Animated.View>
  );
}

function Row({ item, nextIsUser }: { item: TimelineItem; nextIsUser: boolean }) {
  if (item.kind === 'live') return <LiveReply turn={item.turn} />;
  if (item.kind === 'outgoing')
    return (
      <UserBubble
        text={item.text}
        meta={item.state === 'failed' ? 'Not sent' : 'Sending…'}
        failed={item.state === 'failed'}
        faded={item.state === 'sending'}
        grouped={nextIsUser}
      />
    );
  return <Message message={item.message} grouped={nextIsUser} />;
}

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function UserBubble(props: {
  text: string;
  meta: string;
  grouped: boolean;
  faded?: boolean;
  failed?: boolean;
}) {
  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      style={{ alignItems: 'flex-end', marginBottom: props.grouped ? 6 : 14 }}
    >
      <View
        style={[
          styles.bubble,
          props.faded && { opacity: 0.6 },
          props.failed && { borderWidth: 1, borderColor: t.bad },
        ]}
      >
        <Text style={styles.bubbleText} selectable>
          {props.text}
        </Text>
      </View>
      <Text style={[styles.meta, { marginRight: 2 }, props.failed && { color: t.bad }]}>
        {props.meta}
      </Text>
    </Animated.View>
  );
}

function Message({ message: m, grouped }: { message: MessageDto; grouped: boolean }) {
  if (m.role === 'notice')
    return (
      <View style={styles.notice}>
        <Info size={13} color={t.muted} />
        <Text style={styles.noticeText}>{m.text}</Text>
      </View>
    );
  if (m.role === 'user')
    return <UserBubble text={m.text} meta={time(m.createdAt)} grouped={grouped} />;
  // Friday's words sit on the page, full width; its work folds above them.
  return (
    <View style={styles.assistant}>
      <TurnWork activity={m.activity ?? []} durationMs={m.durationMs} />
      {!!m.text && <RichText text={m.text} />}
      {m.stopped && (
        <Text style={[styles.meta, { marginTop: 6 }]}>
          {m.text ? 'Stopped' : 'Stopped before answering'}
        </Text>
      )}
      <View style={styles.assistantMeta}>
        <Text style={styles.meta}>{time(m.createdAt)}</Text>
        {!!m.text && (
          <Pressable
            accessibilityLabel="Share reply"
            hitSlop={10}
            onPress={() => void Share.share({ message: m.text })}
            style={({ pressed }) => [styles.metaButton, pressed && { backgroundColor: t.raised }]}
          >
            <Share2 size={13} color={t.muted} />
          </Pressable>
        )}
      </View>
    </View>
  );
}

function LiveReply({ turn }: { turn: LiveTurn }) {
  const status = liveStatus(turn);
  return (
    <View style={styles.assistant}>
      <TurnWork
        activity={turn.activity}
        live
        startedAt={turn.startedAt}
        status={turn.text ? undefined : status}
      />
      {turn.text ? <RichText text={`${turn.text} ▍`} /> : null}
      {turn.stopping && <Shimmer style={{ color: t.muted, marginTop: 4 }} text="Stopping" />}
    </View>
  );
}

function Welcome({ onPick, disabled }: { onPick: (s: string) => void; disabled: boolean }) {
  return (
    <View style={styles.welcome}>
      <View style={{ maxWidth: 320, alignItems: 'center', gap: 8 }}>
        <Text style={styles.welcomeTitle}>What can Friday do for you?</Text>
        <Text style={styles.welcomeBody}>
          Ask about the business, tell it what to remember, or tap the phone to talk.
        </Text>
      </View>
      <View style={{ marginTop: 24, alignSelf: 'stretch' }}>
        {STARTERS.map((s) => (
          <Press key={s} onPress={() => onPick(s)} disabled={disabled} style={styles.starter}>
            <Text style={styles.starterText}>{s}</Text>
          </Press>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bubble: {
    maxWidth: '85%',
    backgroundColor: t.bubble,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  bubbleText: { ...type.body, lineHeight: 23, color: t.ink },
  meta: {
    marginTop: 4,
    fontFamily: font.medium,
    fontSize: 12,
    lineHeight: 16,
    color: t.muted,
    fontVariant: ['tabular-nums'],
  },
  assistant: { paddingHorizontal: 4, marginBottom: 20 },
  assistantMeta: { marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaButton: {
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 14,
    paddingHorizontal: 4,
  },
  noticeText: { ...type.footnote, flex: 1, color: t.muted },
  composerBar: { paddingHorizontal: 12, paddingTop: 6, paddingBottom: 10, gap: 8 },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    backgroundColor: t.composer,
    borderColor: t.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 27,
    paddingLeft: 18,
    paddingRight: 7,
    paddingVertical: 7,
  },
  input: { ...type.body, flex: 1, color: t.ink, maxHeight: 140, paddingVertical: 7 },
  round: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  error: { ...type.footnote, color: t.bad, paddingHorizontal: 8 },
  queue: {
    backgroundColor: t.card,
    borderColor: t.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 6,
  },
  queueTitle: { fontFamily: font.medium, fontSize: 12, color: t.muted },
  queueRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  queueText: { ...type.callout, fontSize: 14, flex: 1, color: t.ink },
  queueMode: { fontFamily: font.medium, fontSize: 12, color: t.faint },
  welcome: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  welcomeTitle: {
    fontFamily: font.bold,
    fontSize: 18,
    lineHeight: 23,
    color: t.ink,
    textAlign: 'center',
  },
  welcomeBody: {
    ...type.footnote,
    fontSize: 14,
    lineHeight: 20,
    color: t.muted,
    textAlign: 'center',
  },
  starter: {
    paddingVertical: 14,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: t.line,
  },
  starterText: { ...type.callout, color: t.ink },
});
