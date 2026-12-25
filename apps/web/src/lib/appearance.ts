import { useSyncExternalStore } from 'react';

/**
 * How the site looks: dark (default), light, or following the system, on a clean static ground.
 * Kept in this browser only. The same key is read by the inline script in the root shell, so
 * the right theme is on the page before its first paint.
 */
export type ThemeChoice = 'light' | 'dark' | 'system';
export type Appearance = { theme: ThemeChoice };

const THEME_KEY = 'friday.theme';
const GROUND = { light: '#eef1f6', dark: '#0a0b0e' } as const;

/** Runs before the app, inline in <head>. Keep it in step with apply() below. */
export const appearanceScript = `(()=>{try{var t=localStorage.getItem('${THEME_KEY}')||'dark';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.toggle('dark',d);r.style.colorScheme=d?'dark':'light';var m=document.querySelector('meta[name=theme-color]');if(m)m.content=d?'${GROUND.dark}':'${GROUND.light}'}catch(e){}})()`;

const listeners = new Set<() => void>();
let cached: Appearance | undefined;
const SERVER: Appearance = { theme: 'dark' };

function read(): Appearance {
  if (cached) return cached;
  let theme: ThemeChoice = 'dark';
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t === 'light' || t === 'dark' || t === 'system') theme = t;
  } catch {}
  cached = { theme };
  return cached;
}

const media = () => window.matchMedia('(prefers-color-scheme: dark)');

function apply({ theme }: Appearance) {
  const dark = theme === 'dark' || (theme === 'system' && media().matches);
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.style.colorScheme = dark ? 'dark' : 'light';
  document
    .querySelector('meta[name=theme-color]')
    ?.setAttribute('content', dark ? GROUND.dark : GROUND.light);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  const mq = media();
  const onSystem = () => {
    apply(read());
    listener();
  };
  mq.addEventListener('change', onSystem);
  return () => {
    listeners.delete(listener);
    mq.removeEventListener('change', onSystem);
  };
}

export function setAppearance(next: Partial<Appearance>) {
  const value = { ...read(), ...next };
  try {
    localStorage.setItem(THEME_KEY, value.theme);
  } catch {}
  cached = value;
  // Colours change everywhere at once; no element should ease between the two palettes.
  const root = document.documentElement;
  root.classList.add('theme-switching');
  apply(value);
  requestAnimationFrame(() =>
    requestAnimationFrame(() => root.classList.remove('theme-switching')),
  );
  for (const l of listeners) l();
}

export function useAppearance(): Appearance {
  return useSyncExternalStore(subscribe, read, () => SERVER);
}

/** The theme actually showing, with "system" resolved. */
export function useResolvedTheme(): 'light' | 'dark' {
  const { theme } = useAppearance();
  return useSyncExternalStore(
    subscribe,
    () => (theme === 'dark' || (theme === 'system' && media().matches) ? 'dark' : 'light'),
    () => 'dark',
  );
}
