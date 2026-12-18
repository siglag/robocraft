import { DEFAULT_VOICE, VOICES, type VoiceSettings } from '@friday/contracts';
import {
  CheckIcon as Check,
  PauseIcon as Pause,
  PlayIcon as Play,
  SparkleIcon as Sparkles,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';
import { API_URL } from '../lib/session';

/** Where core serves each voice's preview. */
export const sampleUrl = (id: string) => `${API_URL}/voices/${id}/sample.mp3`;

/**
 * Every voice as a row: play its preview, tap the row to make it Friday's voice on calls.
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
    <>
      {VOICES.map((v) => {
        const selected = v.id === chosen;
        const isPlaying = playing === v.id;
        return (
          <div key={v.id} className="flex items-center gap-3 py-2">
            <button
              type="button"
              onClick={() => toggle(v.id)}
              aria-label={isPlaying ? `Stop ${v.name}` : `Play ${v.name}`}
              className={cn(
                'flex size-8 shrink-0 items-center justify-center rounded-full outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring',
                isPlaying
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-secondary text-foreground hover:bg-accent',
              )}
            >
              {isPlaying ? (
                <Pause weight="fill" className="size-3.5" />
              ) : (
                <Play weight="fill" className="size-3.5 translate-x-px" />
              )}
            </button>
            <button
              type="button"
              aria-pressed={selected}
              aria-label={`Use ${v.name}`}
              disabled={props.disabled}
              onClick={() => !selected && props.onChange(v.id)}
              className="-my-2 flex min-w-0 flex-1 items-center gap-3 rounded-md py-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
            >
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 text-sm font-medium">
                  {v.name}
                  {v.expressive && (
                    <Sparkles
                      weight="fill"
                      className="size-3.5 text-warning"
                      aria-label="Expressive"
                    />
                  )}
                </span>
                <span className="block truncate text-[13px] text-muted-foreground" title={v.note}>
                  {v.note}
                </span>
              </span>
              <span
                aria-hidden
                className={cn(
                  'flex size-[18px] shrink-0 items-center justify-center rounded-full border',
                  selected ? 'border-primary bg-primary text-primary-foreground' : 'border-input',
                )}
              >
                {selected && <Check weight="bold" className="size-2.5" />}
              </span>
            </button>
          </div>
        );
      })}
    </>
  );
}
