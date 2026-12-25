import { useEffect, useRef, useState } from 'react';
import {
  type AccentName,
  createVisi,
  type FeelingName,
  FIGURE_NAMES,
  type FigureName,
  Visi,
} from 'visi-react';
import type { AgentActivity, CallExpression, CallPhase, Line } from '../lib/call';

const STORAGE_KEY = 'friday:call-visi-figure';

function loadFigure(): FigureName {
  if (typeof window === 'undefined') return 'visitor';
  const saved = window.localStorage.getItem(STORAGE_KEY) as FigureName | null;
  return saved && FIGURE_NAMES.includes(saved) ? saved : 'visitor';
}

function mapExpressionToVisi(expr: CallExpression): {
  feeling: FeelingName;
  accent?: AccentName;
  hold?: number;
  over?: number;
} | null {
  const raw = `${expr.mood ?? ''} ${expr.expression ?? ''}`.toLowerCase().trim();
  if (!raw) return null;
  if (
    /(delight|excit|enthusias|happy|elated|amused|playful|joking|laugh|chuckle|giggle|joy)/.test(
      raw,
    )
  ) {
    return { feeling: 'delighted', accent: 'soft-nod', hold: 3.5 };
  }
  if (/(curious|inquisit|wonder|question)/.test(raw)) {
    return { feeling: 'curious', accent: 'tilt', hold: 3 };
  }
  if (/(surpris|amaz|startl|shock)/.test(raw)) {
    return { feeling: 'startled', over: 0.3, hold: 2 };
  }
  if (/(sad|sympath|apolog|deject|melanchol|disappoint|cry|sigh|soft|tender)/.test(raw)) {
    return { feeling: 'deflated', hold: 3.5 };
  }
  if (/(confus|hesitant|unsure|uncertain|anxious)/.test(raw)) {
    return { feeling: 'unsure', accent: 'tilt', hold: 2.5 };
  }
  if (/(angry|frustrat|annoy|mad)/.test(raw)) {
    return { feeling: 'angry', hold: 2.5 };
  }
  if (/(sarcas|ironic|disdain|disgust)/.test(raw)) {
    return { feeling: 'disdainful', hold: 2.5 };
  }
  if (/(warm|friend|affection|grate|content|cheer)/.test(raw)) {
    return { feeling: 'warm', hold: 4 };
  }
  if (/(calm|serene|peace|reassur|steady|confident)/.test(raw)) {
    return { feeling: 'calm', hold: 3 };
  }
  return null;
}

function inferFromText(text: string): { feeling: FeelingName; accent?: AccentName } | null {
  const t = text.trim();
  if (!t) return null;
  if (/\b(haha|hehe|lmao|hilarious|funny)\b/i.test(t)) {
    return { feeling: 'delighted', accent: 'soft-nod' };
  }
  if (t.endsWith('?')) return { feeling: 'curious', accent: 'tilt' };
  if (t.endsWith('!')) return { feeling: 'delighted' };
  return null;
}

export interface CallFaceProps {
  readonly phase: CallPhase;
  readonly agentState: AgentActivity;
  readonly expression: CallExpression | null;
  readonly lastLine: Line | undefined;
  readonly subscribeVoiceLevel: (listener: (level: number | null) => void) => () => void;
}

/**
 * Friday's live animated face during voice calls, powered by Visi (WebGL).
 * Reacts in real time to agent activity (listening/thinking/speaking), output voice loudness,
 * expressive TTS mood metadata, and conversational turns.
 */
export function CallFace({
  phase,
  agentState,
  expression,
  lastLine,
  subscribeVoiceLevel,
}: CallFaceProps) {
  const [mounted, setMounted] = useState(false);
  const [figure, setFigure] = useState<FigureName>(loadFigure);
  const [visi] = useState(() =>
    createVisi({
      figure: loadFigure(),
      restingMood: 'warm',
      expressiveness: 0.9,
      followPointer: true,
    }),
  );
  const lastLineIdRef = useRef<number | null>(null);
  const lastExprSeqRef = useRef<number>(0);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Sync activity state (idle / listening / thinking / speaking).
  useEffect(() => {
    if (phase === 'connecting') {
      visi.idle();
      visi.feel('warm');
      return;
    }
    if (phase === 'ended' || phase === 'idle') {
      visi.voice(null);
      visi.idle();
      visi.feel('calm');
      return;
    }
    if (agentState === 'speaking') {
      visi.speak();
    } else if (agentState === 'thinking') {
      visi.voice(null);
      visi.think();
      visi.feel('curious', { hold: 2.5 });
    } else if (agentState === 'listening') {
      visi.voice(null);
      visi.listen();
    } else {
      visi.voice(null);
      visi.idle();
    }
  }, [phase, agentState, visi]);

  // Pipe 60 fps LiveKit audio volume straight into Visi while Friday speaks.
  useEffect(() => {
    return subscribeVoiceLevel((level) => {
      if (agentState === 'speaking') visi.voice(level);
      else visi.voice(null);
    });
  }, [subscribeVoiceLevel, agentState, visi]);

  // Apply explicit mood/expression metadata stripped from LiveKit's expressive TTS stream.
  useEffect(() => {
    if (!expression || expression.seq === lastExprSeqRef.current) return;
    lastExprSeqRef.current = expression.seq;
    const mapped = mapExpressionToVisi(expression);
    if (!mapped) return;
    visi.feel(mapped.feeling, {
      ...(mapped.hold ? { hold: mapped.hold } : {}),
      ...(mapped.over ? { over: mapped.over } : {}),
    });
    if (mapped.accent && agentState !== 'thinking') {
      try {
        visi.accent(mapped.accent);
      } catch {
        // Ignore if accent isn't permitted in the current activity transition.
      }
    }
  }, [expression, agentState, visi]);

  // Subtle conversational gestures: soft nod when you speak, light mood inference on Friday's lines.
  useEffect(() => {
    if (!lastLine || lastLine.id === lastLineIdRef.current) return;
    if (lastLine.who === 'you' && agentState === 'listening') {
      lastLineIdRef.current = lastLine.id;
      try {
        visi.accent('soft-nod');
      } catch {}
      return;
    }
    if (lastLine.who === 'friday') {
      const inferred = inferFromText(lastLine.text);
      if (inferred) {
        lastLineIdRef.current = lastLine.id;
        visi.feel(inferred.feeling, { hold: 3 });
        if (inferred.accent && agentState === 'speaking') {
          try {
            visi.accent(inferred.accent);
          } catch {}
        }
      }
    }
  }, [lastLine, agentState, visi]);

  const cycleFigure = () => {
    const idx = FIGURE_NAMES.indexOf(figure);
    const next = FIGURE_NAMES[(idx + 1) % FIGURE_NAMES.length] ?? 'visitor';
    setFigure(next);
    visi.character({ figure: next });
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
      if (agentState === 'listening' || agentState === 'speaking') visi.accent('soft-nod');
    } catch {}
  };

  if (!mounted) {
    return (
      <div
        className="mx-auto size-36 max-w-full shrink-0 sm:size-44 md:size-60 lg:size-80 xl:size-[26rem]"
        aria-hidden
      />
    );
  }

  return (
    <div className="flex max-w-full shrink-0 flex-col items-center justify-center gap-1.5">
      <button
        type="button"
        onClick={cycleFigure}
        title={`Tap to switch avatar (${figure})`}
        aria-label={`Friday avatar (${figure}). Tap to switch character`}
        className="relative size-36 max-w-full cursor-pointer rounded-full transition-transform duration-300 hover:scale-[1.02] focus:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:size-44 md:size-60 lg:size-80 xl:size-[26rem]"
      >
        <Visi visi={visi} className="size-full" />
      </button>
      <span className="text-xs capitalize text-muted-foreground/70">{figure}</span>
    </div>
  );
}
