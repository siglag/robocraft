import { router, useLocalSearchParams } from 'expo-router';
import {
  PhoneIcon as Phone,
  PhoneDisconnectIcon as PhoneOff,
  PaperPlaneRightIcon as Send,
} from 'phosphor-react-native';
import { useEffect, useRef, useState } from 'react';
import { Alert, FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { money } from '../src/approval-card';
import { useCall } from '../src/call';
import { haptic } from '../src/haptics';
import { CircleReveal } from '../src/reveal';
import { font, radius, theme as t, themed, type } from '../src/theme';
import { Block, Button, IconButton, Mark, Press } from '../src/ui';

export default function CallScreen() {
  const call = useCall();

  // Opened from the ringing notification: friday://call?id=…&action=answer|decline.
  const link = useLocalSearchParams<{ id?: string; action?: string }>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: act once per link, not per render
  useEffect(() => {
    if (link.id) call.fromLink(link.id, link.action);
  }, [link.id, link.action]);

  // The screen opens out of a circle in the middle and closes back into it (src/reveal.tsx).
  const [closing, setClosing] = useState(false);
  const wasActive = useRef(false);
  useEffect(() => {
    if (call.phase === 'ringing' || call.phase === 'connecting' || call.phase === 'live') {
      wasActive.current = true;
      setClosing(false);
    } else if (call.phase === 'idle' && (wasActive.current || !link.id)) {
      setClosing(true);
    }
  }, [call.phase, link.id]);
  const closed = () => {
    if (call.phase === 'ended') call.dismiss();
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  return (
    <CircleReveal closing={closing} onClosed={closed}>
      {call.phase === 'ringing' ? <Ringing /> : <LiveCall leave={() => setClosing(true)} />}
    </CircleReveal>
  );
}

function Ringing() {
  const call = useCall();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.full, { paddingTop: insets.top + 72, paddingBottom: insets.bottom + 48 }]}>
      <View style={{ alignItems: 'center', gap: 10 }}>
        <Pulse />
        <Text style={[type.largeTitle, { color: t.ink, fontSize: 34, marginTop: 28 }]}>Friday</Text>
        <Text style={[type.callout, { color: t.muted }]}>is calling you</Text>
        {!!call.reason && (
          <Text style={[type.callout, styles.reason]} numberOfLines={4}>
            {call.reason}
          </Text>
        )}
      </View>
      <View style={styles.ringButtons}>
        <RoundAction
          label="Decline"
          icon={PhoneOff}
          color={t.hangUp}
          onPress={() => {
            haptic.firm();
            void call.decline();
          }}
        />
        <RoundAction
          label="Answer"
          icon={Phone}
          color={t.answer}
          testID="answer"
          onPress={() => {
            haptic.success();
            void call.answer();
          }}
        />
      </View>
    </View>
  );
}

function LiveCall({ leave }: { leave: () => void }) {
  const call = useCall();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [confirmBusy, setConfirmBusy] = useState(false);
  const list = useRef<FlatList>(null);
  const elapsed = useElapsed(call.phase === 'live');
  const ended = call.phase === 'ended';

  const close = leave;
  const confirm = async (decision: 'approve' | 'reject') => {
    if (confirmBusy) return;
    setConfirmBusy(true);
    try {
      await call.confirmApproval(decision);
    } catch (e) {
      Alert.alert('Could not confirm', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setConfirmBusy(false);
    }
  };
  const send = (s: string) => {
    if (!s.trim()) return;
    call.say(s.trim());
    setText('');
  };
  const status =
    call.phase === 'connecting' ? 'Connecting…' : ended ? `Call ended · ${elapsed}` : elapsed;
  const lines = [...call.lines];

  return (
    <KeyboardAvoidingView
      behavior="padding"
      automaticOffset
      style={{ flex: 1, backgroundColor: t.paper, paddingTop: insets.top + 12 }}
    >
      <View style={styles.header}>
        <Mark size={40} />
        <View style={{ flex: 1 }}>
          <Text style={[type.headline, { color: t.ink }]}>Friday</Text>
          <Text
            style={[
              type.footnote,
              { color: ended ? t.muted : t.good, fontVariant: ['tabular-nums'] },
            ]}
          >
            {status}
          </Text>
          {call.note && call.lines.length > 0 && (
            <Text style={[type.footnote, { color: t.bad }]}>{call.note}</Text>
          )}
        </View>
      </View>

      {call.confirm && (
        <Block style={styles.confirm}>
          <Text style={[type.headline, { color: t.ink }]}>{call.confirm.summary}</Text>
          {call.confirm.amount !== null && (
            <Text style={[type.largeTitle, { color: t.ink, fontVariant: ['tabular-nums'] }]}>
              {money(call.confirm.amount, call.confirm.currency)}
            </Text>
          )}
          <Text style={[type.footnote, { color: t.muted }]}>
            You said yes. Confirm here to make it happen.
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title="Cancel"
              kind="secondary"
              disabled={confirmBusy}
              onPress={() => void confirm('reject')}
              style={{ flex: 1 }}
            />
            <Button
              title="Confirm"
              kind="good"
              disabled={confirmBusy}
              onPress={() => {
                haptic.success();
                void confirm('approve');
              }}
              style={{ flex: 1.4 }}
            />
          </View>
        </Block>
      )}

      <FlatList
        ref={list}
        data={lines}
        keyExtractor={(l) => String(l.id)}
        contentContainerStyle={styles.captions}
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
        ListEmptyComponent={
          <Text style={[type.callout, { color: call.note ? t.bad : t.faint, textAlign: 'center' }]}>
            {call.note ?? (call.phase === 'connecting' ? '' : 'Say hello. Captions appear here.')}
          </Text>
        }
        renderItem={({ item, index }) => {
          // The current exchange stays bright; older lines step back.
          const recent = index >= lines.length - 2;
          return item.who === 'you' ? (
            <Text style={[type.callout, { color: t.muted, opacity: recent ? 1 : 0.5 }]}>
              <Text style={{ fontFamily: font.semibold }}>You </Text>
              {item.text}
            </Text>
          ) : (
            <Text style={[styles.caption, { opacity: recent ? 1 : 0.45 }]}>{item.text}</Text>
          );
        }}
      />

      {call.mode !== 'livekit' && !ended && (
        <View style={{ paddingHorizontal: 16, gap: 8, paddingBottom: 8 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title="Yes" kind="secondary" onPress={() => send('Yes')} style={{ flex: 1 }} />
            <Button title="No" kind="secondary" onPress={() => send('No')} style={{ flex: 1 }} />
          </View>
          <View style={styles.composer}>
            <TextInput
              value={text}
              onChangeText={setText}
              onSubmitEditing={() => send(text)}
              placeholder="Say something"
              placeholderTextColor={t.faint}
              selectionColor={t.brand}
              cursorColor={t.brand}
              style={[type.body, { flex: 1, color: t.ink, paddingVertical: 6 }]}
            />
            <IconButton
              icon={Send}
              label="Send"
              kind="primary"
              size={34}
              disabled={!text.trim() || call.phase !== 'live'}
              onPress={() => send(text)}
            />
          </View>
        </View>
      )}

      <View style={{ alignItems: 'center', paddingTop: 12, paddingBottom: insets.bottom + 24 }}>
        {ended ? (
          <Button
            title="Close"
            kind="secondary"
            size="lg"
            onPress={close}
            style={{ alignSelf: 'stretch', marginHorizontal: 16 }}
          />
        ) : (
          <RoundAction
            label="End"
            icon={PhoneOff}
            color={t.hangUp}
            onPress={() => {
              haptic.firm();
              void call.hangUp();
              leave();
            }}
          />
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

function RoundAction(props: {
  label: string;
  icon: typeof Phone;
  color: string;
  onPress: () => void;
  testID?: string;
}) {
  const Icon = props.icon;
  return (
    <View style={{ alignItems: 'center', gap: 10 }}>
      <Press
        testID={props.testID}
        accessibilityLabel={props.label}
        onPress={props.onPress}
        scaleTo={0.92}
        style={[styles.round, { backgroundColor: props.color }]}
      >
        <Icon size={30} color="#fff" />
      </Press>
      <Text style={[type.footnote, { color: t.muted }]}>{props.label}</Text>
    </View>
  );
}

/** Two soft rings leaving the mark while it rings. Gone under reduced motion. */
function Pulse() {
  const reduced = useReducedMotion();
  return (
    <View style={{ width: 112, height: 112, alignItems: 'center', justifyContent: 'center' }}>
      {!reduced &&
        [0, 900].map((delay) => (
          <Animated.View
            key={delay}
            style={[
              styles.ring,
              {
                animationName: {
                  from: { transform: [{ scale: 0.9 }], opacity: 0.55 },
                  to: { transform: [{ scale: 1.9 }], opacity: 0 },
                },
                animationDuration: 1800,
                animationDelay: delay,
                animationIterationCount: 'infinite',
                animationTimingFunction: 'ease-out',
              },
            ]}
          />
        ))}
      <Mark size={96} />
    </View>
  );
}

/** m:ss since the call went live; frozen once it ends. */
function useElapsed(live: boolean): string {
  const [start, setStart] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!live) return;
    setStart((s) => s ?? Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  const s = start ? Math.max(0, Math.floor((now - start) / 1000)) : 0;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const styles = themed(() => ({
  full: {
    flex: 1,
    backgroundColor: t.paper,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  reason: { color: t.ink, textAlign: 'center', maxWidth: 300, marginTop: 20, opacity: 0.85 },
  ringButtons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignSelf: 'stretch',
    paddingHorizontal: 56,
  },
  round: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    width: 104,
    height: 104,
    borderRadius: 28,
    borderWidth: 2,
    borderColor: t.brand,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  confirm: {
    marginHorizontal: 24,
    marginBottom: 8,
    gap: 10,
  },
  captions: {
    paddingHorizontal: 24,
    paddingVertical: 16,
    gap: 14,
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  caption: {
    fontSize: 22,
    lineHeight: 30,
    fontFamily: font.medium,
    letterSpacing: -0.2,
    color: t.ink,
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: t.card,
    borderColor: t.line,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.pill,
    paddingLeft: 16,
    paddingRight: 6,
    paddingVertical: 5,
  },
}));
