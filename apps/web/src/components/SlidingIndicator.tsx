import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * A pill that sits behind the active item of a list and slides to the next one when it changes:
 * the top nav and the settings rail. It measures the item marked aria-current="page" inside
 * its parent (which must be positioned) and moves with transform, so nothing else on the page lays out again.
 *
 * The first placement is instant (no slide in from the corner); later moves ease out over 320ms,
 * the curve Emil Kowalski uses for things that respond to a click.
 */
export function SlidingIndicator({
  active,
  className,
}: {
  /** Changes when the active item does; the indicator re-measures then. */
  active: string | undefined;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const [placed, setPlaced] = useState(false);

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when the active item changes
  useLayoutEffect(() => {
    // The parent, not a ref passed down: a child's layout effect runs before its parent's ref is set.
    const pill = ref.current;
    const box = pill?.parentElement;
    if (!box || !pill) return;
    const place = () => {
      const item = box.querySelector<HTMLElement>('[aria-current="page"]');
      if (!item) {
        pill.style.opacity = '0';
        return;
      }
      const b = box.getBoundingClientRect();
      const r = item.getBoundingClientRect();
      pill.style.opacity = '1';
      pill.style.width = `${r.width}px`;
      pill.style.height = `${r.height}px`;
      pill.style.transform = `translate(${r.left - b.left + box.scrollLeft - box.clientLeft}px, ${r.top - b.top + box.scrollTop - box.clientTop}px)`;
    };
    place();
    if (!placed) requestAnimationFrame(() => setPlaced(true));
    // Labels change width (a count appears, the font loads): follow them without a slide.
    const watch = new ResizeObserver(place);
    watch.observe(box);
    for (const child of box.querySelectorAll('a')) watch.observe(child);
    return () => watch.disconnect();
  }, [active]);

  return (
    <span
      ref={ref}
      aria-hidden
      className={cn(
        'pointer-events-none absolute top-0 left-0 opacity-0',
        placed &&
          'transition-[transform,width,height,opacity] duration-[320ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none',
        className,
      )}
    />
  );
}
