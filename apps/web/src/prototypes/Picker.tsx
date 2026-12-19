import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import './picker.css';

/** The prototype picker (skill spec): number keys or arrows switch, R replays, ?v= persists. */
export function usePicker(count: number) {
  const [current, setCurrent] = useState(() => {
    const v = Number.parseInt(new URLSearchParams(location.search).get('v') ?? '', 10);
    return v >= 1 && v <= count ? v - 1 : 0;
  });
  const [mount, setMount] = useState(0);
  const select = (i: number) => {
    if (i < 0 || i >= count) return;
    setCurrent(i);
    setMount((m) => m + 1);
    const url = new URL(location.href);
    url.searchParams.set('v', String(i + 1));
    history.replaceState(history.state, '', url);
  };
  const replay = () => setMount((m) => m + 1);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const n = Number.parseInt(e.key, 10);
      if (n >= 1 && n <= count) select(n - 1);
      else if (e.key === 'ArrowRight') select((current + 1) % count);
      else if (e.key === 'ArrowLeft') select((current - 1 + count) % count);
      else if (e.key === 'r' || e.key === 'R') replay();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return { current, mount, select, replay };
}

export function Picker({
  names,
  current,
  onSelect,
  onReplay,
}: {
  names: string[];
  current: number;
  onSelect: (i: number) => void;
  onReplay?: () => void;
}) {
  const nav = useRef<HTMLElement>(null);
  const highlight = useRef<HTMLSpanElement>(null);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const move = () => {
      const el = nav.current?.querySelectorAll<HTMLElement>('.proto-picker-item')[current];
      if (!el || !highlight.current) return;
      highlight.current.style.width = `${el.offsetWidth}px`;
      highlight.current.style.transform = `translateX(${el.offsetLeft}px)`;
    };
    move();
    window.addEventListener('resize', move);
    return () => window.removeEventListener('resize', move);
  }, [current]);
  useEffect(() => {
    requestAnimationFrame(() => requestAnimationFrame(() => setReady(true)));
  }, []);
  return (
    <nav
      ref={nav}
      className="proto-picker"
      aria-label="Prototype variants"
      data-ready={ready ? '' : undefined}
    >
      <span ref={highlight} className="proto-picker-highlight" aria-hidden="true" />
      {names.map((n, i) => (
        <button
          key={n}
          type="button"
          className="proto-picker-item"
          data-active={i === current ? '' : undefined}
          aria-current={i === current ? 'true' : undefined}
          onClick={() => onSelect(i)}
        >
          {n}
        </button>
      ))}
      {onReplay && (
        <>
          <span className="proto-picker-divider" aria-hidden="true" />
          <button
            type="button"
            className="proto-picker-item proto-picker-replay"
            aria-label="Replay animation (R)"
            onClick={onReplay}
          >
            ↻
          </button>
        </>
      )}
    </nav>
  );
}
