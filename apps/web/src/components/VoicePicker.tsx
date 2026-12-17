import { DEFAULT_VOICE, VOICES, type VoiceSettings } from '@friday/contracts';
import { Check, Pause, Play, Sparkles } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { API_URL } from '../lib/session';

/** Where core serves each voice's preview. */
export const sampleUrl = (id: string) => `${API_URL}/voices/${id}/sample.mp3`;

/**
 * Every voice as a card: play its preview, tap the card to make it Friday's voice on calls.
 * One preview plays at a time.
 */
export function VoicePicker(props: {
  value: string | undefined;
  disabled?: boolean;
  onChange: (voice: VoiceSettings['voice']) => void;
}) {
  const chosen = props.value ?? DEFAULT_VOICE;
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);

  useEffect(() => () => audio.current?.pause(), []);

  const toggle = (id: string) => {
    audio.current?.pause();
    if (playing === id) return setPlaying(null);
    const a = new Audio(sampleUrl(id));
    audio.current = a;
    a.onended = () => setPlaying((p) => (p === id ? null : p));
    a.onerror = () => setPlaying(null);
    setPlaying(id);
    void a.play().catch(() => setPlaying(null));
  };

  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
      {VOICES.map((v) => {
        const selected = v.id === chosen;
        const isPlaying = playing === v.id;
        return (
          <div
            key={v.id}
            className={cn(
              'group relative flex items-center gap-3 rounded-xl border bg-card p-3 transition-colors',
              selected ? 'border-primary ring-1 ring-primary/40' : 'hover:border-foreground/25',
            )}
          >
            <button
              type="button"
              onClick={() => toggle(v.id)}
              aria-label={isPlaying ? `Stop ${v.name}` : `Play ${v.name}`}
              className={cn(
                'flex size-10 shrink-0 items-center justify-center rounded-full transition-colors',
                isPlaying
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted text-foreground hover:bg-primary/15',
              )}
            >
              {isPlaying ? (
                <Pause className="size-4" />
              ) : (
                <Play className="size-4 translate-x-px" />
              )}
            </button>
            <button
              type="button"
              aria-pressed={selected}
              aria-label={`Use ${v.name}`}
              disabled={props.disabled}
              onClick={() => !selected && props.onChange(v.id)}
              className="min-w-0 flex-1 text-start after:absolute after:inset-0 after:content-[''] disabled:cursor-not-allowed"
            >
              <span className="flex items-center gap-1.5 font-medium">
                {v.name}
                {v.expressive && (
                  <Sparkles className="size-3.5 text-amber-400" aria-label="Expressive" />
                )}
              </span>
              <span className="block truncate text-xs text-muted-foreground">{v.note}</span>
            </button>
            {selected && (
              <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
                <Check className="size-3" aria-hidden />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
