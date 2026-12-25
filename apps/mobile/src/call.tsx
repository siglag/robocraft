import { BrainClient } from '@friday/api-client';
import type { ApprovalDto, CallJoinDto } from '@friday/contracts';
import { useQueryClient } from '@tanstack/react-query';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import * as Speech from 'expo-speech';
import { Room, RoomEvent, type TextStreamReader } from 'livekit-client';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { IncomingCall } from '../modules/incoming-call';
import { useClient, useServerEvents } from './client';
import { unlockToConfirm } from './confirm';
import { allowMicrophone } from './mic';
import { AndroidAudioTypePresets, AudioSession } from './native-audio';
import { onCallNotificationResponse } from './push';
import { useSession } from './session';

export type CallPhase = 'idle' | 'ringing' | 'connecting' | 'live' | 'ended';
export interface Line {
  readonly id: number;
  readonly who: 'you' | 'friday';
  readonly text: string;
  readonly turnId?: string;
}

interface CallState {
  readonly phase: CallPhase;
  readonly callSessionId: string | null;
  readonly reason: string;
  readonly mode: CallJoinDto['mode'] | null;
  readonly lines: readonly Line[];
  readonly confirm: ApprovalDto | null;
  readonly note: string | null;
}

interface CallApi extends CallState {
  startCall(): Promise<void>;
  answer(): Promise<void>;
  decline(): Promise<void>;
  hangUp(): Promise<void>;
  say(text: string): void;
  confirmApproval(decision: 'approve' | 'reject'): Promise<void>;
  dismiss(): void;
  /** A tap on the ringing notification (friday://call?id=…&action=…). */
  fromLink(callSessionId: string, action?: string): void;
}

/** How long the phone rings; core marks the call missed at about the same time. */
const RING_MS = 35_000;

const idle: CallState = {
  phase: 'idle',
  callSessionId: null,
  reason: '',
  mode: null,
  lines: [],
  confirm: null,
  note: null,
};
const CallContext = createContext<CallApi | null>(null);
let seq = 0;

/**
 * Calls on the phone. With a media server (LiveKit) the voice-worker does speech; without one the
 * phone speaks Friday's replies (expo-speech) and the person types or taps, over the brain protocol.
 */
export function CallProvider({ children }: { children: ReactNode }) {
  const { api, socketUrl } = useClient();
  const { token } = useSession();
  const queryClient = useQueryClient();
  const [state, setState] = useState<CallState>(idle);
  const stateRef = useRef(state);
  stateRef.current = state;
  const brain = useRef<BrainClient | null>(null);
  const room = useRef<Room | null>(null);
  const connectSeq = useRef(0);
  const pending = useRef('');

  const patch = useCallback((p: Partial<CallState>) => setState((s) => ({ ...s, ...p })), []);

  const teardown = useCallback(() => {
    connectSeq.current++;
    Speech.stop();
    pending.current = '';
    brain.current?.close('hangup');
    brain.current = null;
    if (room.current) void AudioSession.stopAudioSession();
    void room.current?.disconnect();
    room.current = null;
  }, []);

  // Reset call state on sign-out / account switch and clean up on unmount.
  useEffect(() => {
    void token;
    teardown();
    setState(idle);
  }, [token, teardown]);
  useEffect(() => teardown, [teardown]);

  /** Speaks whole sentences as they stream in. */
  const speak = useCallback((text: string, flush: boolean) => {
    pending.current += text;
    const parts = pending.current.split(/(?<=[.!?؟])\s+/);
    const rest = flush ? '' : (parts.pop() ?? '');
    for (const p of parts) if (p.trim()) Speech.speak(p, { language: 'en' });
    if (flush && rest.trim()) Speech.speak(rest);
    pending.current = rest;
  }, []);

  const connect = useCallback(
    async (join: CallJoinDto, shown = false) => {
      teardown();
      const conn = connectSeq.current;
      patch({ phase: 'connecting', callSessionId: join.callSessionId, mode: join.mode });
      if (!shown) router.push('/call');
      if (join.mode === 'livekit' && join.livekit) {
        // A call plays on the loudspeaker, so the transcript stays readable on screen.
        await AudioSession.configureAudio({
          android: {
            preferredOutputList: ['speaker'],
            audioTypeOptions: AndroidAudioTypePresets.communication,
          },
        });
        if (connectSeq.current !== conn) return;
        await AudioSession.startAudioSession();
        if (connectSeq.current !== conn) {
          void AudioSession.stopAudioSession();
          return;
        }
        const r = new Room();
        room.current = r;
        r.on(RoomEvent.Disconnected, () => patch({ phase: 'ended' }));
        // Both sides' words arrive as transcript streams; a segment id keeps its line as it grows.
        const segments = new Map<string, number>();
        const show = (id: string, who: Line['who'], text: string) => {
          if (!text.trim()) return;
          let lineId = segments.get(id);
          if (lineId === undefined) {
            lineId = ++seq;
            segments.set(id, lineId);
          }
          const line = { id: lineId, who, text, turnId: id };
          setState((s) => ({
            ...s,
            lines: s.lines.some((l) => l.id === line.id)
              ? s.lines.map((l) => (l.id === line.id ? line : l))
              : [...s.lines, line],
          }));
        };
        r.registerTextStreamHandler('lk.transcription', (reader: TextStreamReader, from) => {
          const id = reader.info.attributes?.['lk.segment_id'] ?? reader.info.id;
          const who = from.identity === r.localParticipant.identity ? 'you' : 'friday';
          void (async () => {
            let text = '';
            try {
              for await (const chunk of reader) {
                text += chunk;
                show(id, who, text);
              }
            } catch {
              // A broken stream is followed by another carrying the same words.
            }
          })();
        });
        const micAllowed = await allowMicrophone();
        if (room.current !== r) {
          void AudioSession.stopAudioSession();
          void r.disconnect();
          return;
        }
        try {
          await r.connect(join.livekit.url, join.livekit.token);
        } catch (error) {
          void AudioSession.stopAudioSession();
          void r.disconnect();
          if (room.current === r) room.current = null;
          throw error;
        }
        if (room.current !== r) {
          void AudioSession.stopAudioSession();
          void r.disconnect();
          return;
        }
        // Without the microphone the call still connects (you can hear Friday), but say so
        // plainly instead of leaving Friday listening to silence.
        let micOn = micAllowed;
        if (micAllowed) {
          try {
            await r.localParticipant.setMicrophoneEnabled(true, {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            });
          } catch {
            micOn = false;
          }
        }
        if (room.current !== r) return;
        patch({
          phase: 'live',
          note: micOn
            ? null
            : "Friday can't hear you: allow the microphone for Friday in your phone's settings.",
        });
        return;
      }
      const b = new BrainClient(socketUrl('/brain'), join.callSessionId, {
        onDelta: (turnId, text) => {
          speak(text, false);
          setState((s) => {
            const last = s.lines.at(-1);
            if (last?.who === 'friday' && last.turnId === turnId)
              return {
                ...s,
                lines: [...s.lines.slice(0, -1), { ...last, text: last.text + text }],
              };
            return { ...s, lines: [...s.lines, { id: ++seq, who: 'friday', text, turnId }] };
          });
        },
        onDone: () => speak('', true),
        onError: (_c, message) => patch({ note: message }),
        onAction: (action) => {
          if (action === 'hangup') void api.endCall(join.callSessionId).catch(() => {});
        },
      });
      brain.current = b;
      await b.ready;
      if (brain.current !== b) {
        b.close();
        return;
      }
      patch({ phase: 'live' });
    },
    [api, patch, socketUrl, speak, teardown],
  );

  const say = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (room.current) {
      void room.current.localParticipant.sendText(trimmed, { topic: 'lk.chat' }).catch(() => {});
      return;
    }
    const b = brain.current;
    if (!b?.open) return;
    Speech.stop(); // barge-in
    pending.current = '';
    b.cancel();
    const turnId = b.turn(trimmed, 'en');
    setState((s) => ({
      ...s,
      lines: [...s.lines, { id: ++seq, who: 'you', text: trimmed, turnId }],
    }));
  }, []);

  const answerId = useCallback(
    async (id: string) => {
      teardown();
      const seq = ++connectSeq.current;
      // Transition synchronously out of 'idle' so deep-linked CallScreen doesn't auto-close.
      setState({ ...idle, phase: 'connecting', callSessionId: id });
      try {
        await Notifications.dismissNotificationAsync(id).catch(() => {});
        const join = await api.answerCall(id);
        if (connectSeq.current !== seq) {
          void api.endCall(join.callSessionId).catch(() => {});
          return;
        }
        await connect(join);
      } catch (e) {
        if (connectSeq.current !== seq) return;
        patch({ phase: 'ended', note: e instanceof Error ? e.message : String(e) });
      }
    },
    [api, connect, patch, teardown],
  );

  useServerEvents((e) => {
    const s = stateRef.current;
    if (e.type === 'call.incoming') {
      if (s.phase === 'live' || s.phase === 'connecting') return;
      setState({ ...idle, phase: 'ringing', callSessionId: e.callSessionId, reason: e.reason });
      router.push('/call');
    } else if (e.type === 'call.updated' && e.callSessionId === s.callSessionId) {
      if (
        e.state === 'Ended' ||
        ((e.state === 'Missed' || e.state === 'Declined') && s.phase === 'ringing')
      ) {
        teardown();
        patch({ phase: 'ended' });
      }
    } else if (e.type === 'approval.confirm') {
      patch({ confirm: e.approval });
    } else if (
      e.type === 'approval.updated' &&
      s.confirm?.id === e.approvalId &&
      e.state !== 'Confirming'
    ) {
      patch({ confirm: null });
    }
  });

  // Ring like a phone (sound, vibration, lock screen) for as long as the call is ringing.
  useEffect(() => {
    const id = state.callSessionId;
    if (state.phase !== 'ringing' || !id) return;
    IncomingCall?.show(
      id,
      'Friday is calling',
      state.reason || 'Friday needs you for a moment.',
      RING_MS,
    );
    return () => IncomingCall?.dismiss(id);
  }, [state.phase, state.callSessionId, state.reason]);

  // The call screen may show over the lock screen only while a call rings or is on.
  const onCall =
    state.phase === 'ringing' || state.phase === 'connecting' || state.phase === 'live';
  useEffect(() => {
    void IncomingCall?.setShowOverLockScreen(onCall);
  }, [onCall]);

  // Answer/Decline from the notification shown while the app was in the background.
  const apiRef = useRef(api);
  apiRef.current = api;
  const answerIdRef = useRef(answerId);
  answerIdRef.current = answerId;
  useEffect(() => {
    return onCallNotificationResponse((action, call) => {
      if (action === 'decline') void apiRef.current.declineCall(call.callSessionId).catch(() => {});
      else if (action === 'answer') void answerIdRef.current(call.callSessionId);
      else {
        setState({
          ...idle,
          phase: 'ringing',
          callSessionId: call.callSessionId,
          reason: call.reason,
        });
        router.push('/call');
      }
    });
  }, []);

  const value = useMemo<CallApi>(
    () => ({
      ...state,
      startCall: async () => {
        if (
          stateRef.current.phase === 'ringing' ||
          stateRef.current.phase === 'connecting' ||
          stateRef.current.phase === 'live'
        )
          return;
        teardown();
        const seq = ++connectSeq.current;
        // The call screen opens on the tap; it says "Connecting…" until the room is ready.
        setState({ ...idle, phase: 'connecting' });
        router.push('/call');
        try {
          const join = await api.startCall();
          if (connectSeq.current !== seq) {
            void api.endCall(join.callSessionId).catch(() => {});
            return;
          }
          await connect(join, true);
        } catch (e) {
          if (connectSeq.current !== seq) return;
          patch({ phase: 'ended', note: e instanceof Error ? e.message : String(e) });
        }
      },
      answer: async () => {
        if (state.callSessionId) await answerId(state.callSessionId);
      },
      decline: async () => {
        if (state.callSessionId) await api.declineCall(state.callSessionId).catch(() => {});
        setState(idle);
      },
      hangUp: async () => {
        const id = state.callSessionId;
        teardown();
        patch({ phase: 'ended' });
        if (id) await api.endCall(id).catch(() => {});
      },
      say,
      confirmApproval: async (decision) => {
        const a = state.confirm;
        if (!a) return;
        if (decision === 'approve' && !(await unlockToConfirm(a.summary))) return;
        await api.confirm(a.id, decision);
        patch({ confirm: null });
        void queryClient.invalidateQueries({ queryKey: ['approvals'] });
        say(
          decision === 'approve'
            ? '[I confirmed it on the screen.]'
            : '[I cancelled it on the screen.]',
        );
      },
      dismiss: () => {
        teardown();
        setState(idle);
      },
      fromLink: (id, action) => {
        IncomingCall?.dismiss(id);
        if (action === 'decline') {
          void api.declineCall(id).catch(() => {});
          setState(idle);
          if (router.canGoBack()) router.back();
          else router.replace('/');
        } else if (action === 'answer') {
          if (state.callSessionId === id && state.phase !== 'ringing') return;
          void answerId(id);
        } else if (state.callSessionId !== id) {
          setState({ ...idle, phase: 'ringing', callSessionId: id });
        }
      },
    }),
    [state, api, connect, patch, teardown, say, answerId, queryClient],
  );
  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}

export function useCall(): CallApi {
  const c = useContext(CallContext);
  if (!c) throw new Error('useCall outside CallProvider');
  return c;
}
