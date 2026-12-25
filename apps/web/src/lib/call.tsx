import { BrainClient } from '@friday/api-client';
import type { ApprovalDto, CallJoinDto } from '@friday/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  type ReactNode,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { api } from './api';
import { LiveKitCall } from './livekit-call';
import { useServerEvents, wsUrl } from './realtime';
import { getToken } from './session';
import { canListen, type Listener, listen, Speaker } from './speech';

/**
 * Opens or closes the call screen as a transition, so CallOverlay's <ViewTransition> grows it
 * from (or shrinks it into) a soft circle in the middle of the screen. React runs it in turn with
 * the page's other view transitions instead of cutting them off.
 */
const morph = (update: () => void) => startTransition(update);

export type CallPhase = 'idle' | 'ringing' | 'connecting' | 'live' | 'ended';
export type AgentActivity = 'idle' | 'listening' | 'thinking' | 'speaking';

export interface CallExpression {
  readonly expression?: string;
  readonly mood?: string;
  readonly seq: number;
}

export interface Line {
  readonly id: number;
  readonly who: 'you' | 'friday';
  readonly text: string;
  readonly turnId: string;
}

export interface CallState {
  readonly phase: CallPhase;
  readonly callSessionId: string | null;
  readonly reason: string | null;
  readonly lines: readonly Line[];
  /** A spoken "yes" waiting for the on-screen confirm (ADR-0009). */
  readonly confirm: ApprovalDto | null;
  readonly listening: boolean;
  /** True in browser-speech mode where tapping the mic button cancels TTS playback. */
  readonly canInterrupt: boolean;
  /** Friday is talking right now (the microphone is paused meanwhile). */
  readonly speaking: boolean;
  /** Fine-grained agent state for the live avatar (idle, listening, thinking, speaking). */
  readonly agentState: AgentActivity;
  /** Latest vocal expression/mood metadata from Friday's TTS stream. */
  readonly expression: CallExpression | null;
  /** What the person is saying, before it's final. */
  readonly interim: string;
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
  /** Stops Friday mid-sentence so the person can talk. */
  interrupt(): void;
  /** Subscribes to 60 fps normalized output voice volume (0..1) without causing React renders. */
  subscribeVoiceLevel(listener: (level: number | null) => void): () => void;
}

let lineSeq = 0;
let exprSeq = 0;
const nextId = () => ++lineSeq;

const idle: CallState = {
  phase: 'idle',
  callSessionId: null,
  reason: null,
  lines: [],
  confirm: null,
  listening: false,
  canInterrupt: false,
  speaking: false,
  agentState: 'idle',
  expression: null,
  interim: '',
  note: null,
};

const CallContext = createContext<CallApi | null>(null);

export function CallProvider({ lang, children }: { lang: 'en' | 'ar'; children: ReactNode }) {
  const [state, setState] = useState<CallState>(idle);
  const queryClient = useQueryClient();
  const brain = useRef<BrainClient | null>(null);
  const livekit = useRef<LiveKitCall | null>(null);
  const listener = useRef<Listener | null>(null);
  const speaker = useRef(new Speaker(lang));
  const connectSeq = useRef(0);
  const voiceLevelListeners = useRef(new Set<(level: number | null) => void>());
  const patch = useCallback((p: Partial<CallState>) => setState((s) => ({ ...s, ...p })), []);

  useEffect(() => {
    speaker.current.setLang(lang);
  }, [lang]);

  const emitVoiceLevel = useCallback((level: number | null) => {
    for (const fn of voiceLevelListeners.current) fn(level);
  }, []);

  const subscribeVoiceLevel = useCallback((fn: (level: number | null) => void) => {
    voiceLevelListeners.current.add(fn);
    return () => {
      voiceLevelListeners.current.delete(fn);
    };
  }, []);

  // Half duplex: the microphone pauses while Friday talks, and resumes when it stops.
  useEffect(() => {
    speaker.current.onSpeaking = (speaking) => {
      if (speaking) listener.current?.pause();
      else listener.current?.resume();
      patch({
        speaking,
        agentState: speaking ? 'speaking' : 'listening',
        ...(speaking ? { interim: '' } : {}),
      });
    };
  }, [patch]);

  const teardown = useCallback(() => {
    connectSeq.current++;
    listener.current?.stop();
    listener.current = null;
    speaker.current.stop();
    brain.current?.close();
    brain.current = null;
    void livekit.current?.disconnect();
    livekit.current = null;
    emitVoiceLevel(null);
  }, [emitVoiceLevel]);

  useEffect(() => teardown, [teardown]);

  const sendTurn = useCallback(
    (text: string) => {
      if (livekit.current) {
        void livekit.current.say(text);
        return;
      }
      const b = brain.current;
      if (!b?.open) return;
      const turnId = b.turn(text, lang);
      setState((s) => ({ ...s, lines: [...s.lines, { id: nextId(), who: 'you', text, turnId }] }));
    },
    [lang],
  );

  const connect = useCallback(
    (join: CallJoinDto) => {
      teardown();
      if (join.mode === 'livekit' && join.livekit) {
        const segments = new Map<string, number>();
        const call = new LiveKitCall({
          onSegment: ({ id, who, text, final }) => {
            if (!text.trim()) return;
            if (who === 'you' && !final) {
              patch({ interim: text });
              return;
            }
            // A segment keeps its line as it grows; the updater stays pure so React may rerun it.
            let lineId = segments.get(id);
            if (lineId === undefined) {
              lineId = nextId();
              segments.set(id, lineId);
            }
            const line = { id: lineId, who, text, turnId: id };
            setState((s) => {
              const lines = s.lines.some((l) => l.id === line.id)
                ? s.lines.map((l) => (l.id === line.id ? line : l))
                : [...s.lines, line];
              return { ...s, lines, ...(who === 'you' ? { interim: '' } : {}) };
            });
          },
          onAgentState: (agent) => {
            const agentState: AgentActivity =
              agent === 'speaking' || agent === 'thinking' || agent === 'listening'
                ? agent
                : 'idle';
            patch({ speaking: agent === 'speaking', agentState });
          },
          onExpression: (expr) => patch({ expression: { ...expr, seq: ++exprSeq } }),
          onVoiceLevel: emitVoiceLevel,
          onEnded: () => {
            if (livekit.current !== call) return;
            livekit.current = null;
            emitVoiceLevel(null);
            morph(() => setState(idle));
            void queryClient.invalidateQueries();
          },
        });
        livekit.current = call;
        call
          .connect(join.livekit.url, join.livekit.token)
          .then(({ micEnabled }) => {
            if (livekit.current !== call) {
              void call.disconnect();
              return;
            }
            patch({
              phase: 'live',
              listening: micEnabled,
              canInterrupt: false,
              note: micEnabled ? null : 'Microphone off — you can hear Friday and type below.',
            });
          })
          .catch((error: unknown) => {
            void call.disconnect();
            if (livekit.current === call) livekit.current = null;
            patch({ phase: 'ended', note: `Couldn't join the call: ${String(error)}` });
          });
        return;
      }
      if (join.mode !== 'browser') {
        patch({ phase: 'live', note: 'This call is on your phone. Answer it in the Friday app.' });
        return;
      }
      const b = new BrainClient(wsUrl('/brain', getToken() ?? ''), join.callSessionId, {
        onDelta: (turnId, text) => {
          speaker.current.push(text);
          setState((s) => {
            const last = s.lines.at(-1);
            if (last?.who === 'friday' && last.turnId === turnId) {
              return {
                ...s,
                lines: [...s.lines.slice(0, -1), { ...last, text: last.text + text }],
              };
            }
            return { ...s, lines: [...s.lines, { id: nextId(), who: 'friday', text, turnId }] };
          });
        },
        onDone: () => speaker.current.flush(),
        onError: (_code, message) => patch({ note: message }),
        onAction: (action) => {
          if (action === 'hangup') void hangUpRef.current();
        },
        onClose: () => {
          listener.current?.stop();
          listener.current = null;
        },
      });
      brain.current = b;
      void b.ready
        .then(() => {
          if (brain.current !== b) {
            b.close();
            return;
          }
          patch({ phase: 'live', canInterrupt: true });
          listener.current = listen(lang, {
            onFinal: (text) => {
              patch({ interim: '' });
              sendTurn(text);
            },
            onInterim: (interim) => patch({ interim }),
          });
          patch({ listening: listener.current !== null });
        })
        .catch((error: unknown) => {
          b.close();
          if (brain.current === b) brain.current = null;
          patch({ phase: 'ended', note: `Couldn't connect the call: ${String(error)}` });
        });
    },
    [lang, sendTurn, patch, queryClient, emitVoiceLevel, teardown],
  );

  const hangUp = useCallback(async () => {
    const id = state.callSessionId;
    brain.current?.close('hangup');
    brain.current = null;
    teardown();
    morph(() => setState(idle));
    if (id) await api.endCall(id).catch(() => {});
    void queryClient.invalidateQueries();
  }, [state.callSessionId, teardown, queryClient]);
  const hangUpRef = useRef(hangUp);
  hangUpRef.current = hangUp;

  useServerEvents((e) => {
    if (e.type === 'call.incoming') {
      if (state.phase === 'live' || state.phase === 'connecting') return;
      setState({ ...idle, phase: 'ringing', callSessionId: e.callSessionId, reason: e.reason });
    } else if (e.type === 'call.updated' && e.callSessionId === state.callSessionId) {
      if (e.state === 'Missed' || e.state === 'Declined' || e.state === 'Ended') {
        if (state.phase === 'ringing') {
          teardown();
          patch({ phase: 'idle', listening: false });
        } else if (e.state === 'Ended') {
          teardown();
          morph(() => setState(idle));
        }
      }
    } else if (e.type === 'approval.confirm') {
      patch({ confirm: e.approval });
    } else if (e.type === 'approval.updated' && state.confirm?.id === e.approvalId) {
      if (e.state !== 'Confirming') patch({ confirm: null });
    }
  });

  const value: CallApi = {
    ...state,
    startCall: async () => {
      teardown();
      const seq = ++connectSeq.current;
      morph(() => setState({ ...idle, phase: 'connecting' }));
      try {
        const join = await api.startCall();
        if (connectSeq.current !== seq) {
          void api.endCall(join.callSessionId).catch(() => {});
          return;
        }
        patch({ callSessionId: join.callSessionId });
        connect(join);
      } catch (error) {
        if (connectSeq.current !== seq) return;
        patch({ phase: 'ended', note: String((error as Error).message) });
      }
    },
    answer: async () => {
      const id = state.callSessionId;
      if (!id) return;
      teardown();
      const seq = ++connectSeq.current;
      morph(() => patch({ phase: 'connecting' }));
      try {
        const join = await api.answerCall(id);
        if (connectSeq.current !== seq) {
          void api.endCall(join.callSessionId).catch(() => {});
          return;
        }
        connect(join);
      } catch (error) {
        if (connectSeq.current !== seq) return;
        patch({ phase: 'ended', note: String((error as Error).message) });
      }
    },
    decline: async () => {
      const id = state.callSessionId;
      setState(idle);
      if (id) await api.declineCall(id).catch(() => {});
    },
    hangUp,
    say: sendTurn,
    confirmApproval: async (decision) => {
      const a = state.confirm;
      if (!a) return;
      await api.confirm(a.id, decision);
      patch({ confirm: null });
      void queryClient.invalidateQueries({ queryKey: ['approvals'] });
      sendTurn(
        decision === 'approve'
          ? '[I confirmed it on the screen.]'
          : '[I cancelled it on the screen.]',
      );
    },
    dismiss: () => {
      teardown();
      morph(() => setState(idle));
    },
    interrupt: () => {
      speaker.current.stop();
      brain.current?.cancel();
    },
    subscribeVoiceLevel,
  };
  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}

export function useCall(): CallApi {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error('useCall outside CallProvider');
  return ctx;
}

export const speechSupported = canListen;
