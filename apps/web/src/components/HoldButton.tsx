import { type ReactNode, useEffect, useRef, useState } from 'react';

const HOLD_MS = 1500;

/**
 * Press and hold to sign: blue fills the button left to right, linearly, and the action runs
 * when it is full. Letting go early drains it quickly. Keyboard users confirm with Enter or Space.
 */
export function HoldButton({
  children,
  onConfirm,
  disabled,
  label,
}: {
  children: ReactNode;
  onConfirm: () => void;
  disabled?: boolean | undefined;
  /** Accessible name, e.g. "Confirm 640 JOD". */
  label: string;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  const start = () => {
    if (disabled) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      navigator.vibrate?.(18);
      onConfirm();
    }, HOLD_MS);
  };
  useEffect(() => {
    if (disabled && timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
      setHolding(false);
    }
  }, [disabled]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onPointerDown={(e) => {
        if (e.button !== 0 || disabled) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        start();
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onPointerLeave={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
          e.preventDefault();
          onConfirm();
        }
      }}
      className="relative isolate h-11 flex-1 touch-none overflow-hidden rounded-full border border-ink/70 bg-white px-5 text-sm font-medium text-ink outline-none select-none disabled:opacity-50"
    >
      <span className="relative z-0 inline-flex items-center gap-2">{children}</span>
      <span
        aria-hidden
        className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-ink text-white"
        style={{
          clipPath: holding ? 'inset(0 0 0 0)' : 'inset(0 100% 0 0)',
          transition: holding ? `clip-path ${HOLD_MS}ms linear` : 'clip-path 220ms var(--ease-out)',
        }}
      >
        {children}
      </span>
    </button>
  );
}
