import { useSyncExternalStore } from 'react';

/**
 * How the site looks: light, dark or following the system, and whether the soft-light backdrop shows.
 * Kept in this browser only. The same keys are read by the inline script in the root shell, so
 * the right theme is on the page before its first paint.
 */
export type ThemeChoice = 'light' | 'dark' | 'system';
export type Appearance = { theme: ThemeChoice; backdrop: boolean };

const THEME_KEY = 'friday.theme';
const BACKDROP_KEY = 'friday.backdrop';
const GROUND = { light: '#eef1f6', dark: '#0b0d12' } as const;

/** Runs before the app, inline in <head>. Keep it in step with apply() below. */
export const appearanceScript = `(()=>{try{var t=localStorage.getItem('${THEME_KEY}')||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);var r=document.documentElement;r.classList.toggle('dark',d);r.style.colorScheme=d?'dark':'light';if(localStorage.getItem('${BACKDROP_KEY}')==='off')r.dataset.backdrop='off';var m=document.querySelector('meta[name=theme-color]');if(m)m.content=d?'${GROUND.dark}':'${GROUND.light}'}catch(e){}})()`;

const listeners = new Set<() => void>();
let cached: Appearance | undefined;
const SERVER: Appearance = { theme: 'system', backdrop: true };

function read(): Appearance {
  if (cached) return cached;
  let theme: ThemeChoice = 'system';
  let backdrop = true;
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t === 'light' || t === 'dark') theme = t;
    backdrop = localStorage.getItem(BACKDROP_KEY) !== 'off';
  } catch {}
  cached = { theme, backdrop };
  return cached;
}

const media = () => window.matchMedia('(prefers-color-scheme: dark)');

function apply({ theme, backdrop }: Appearance) {
  const dark = theme === 'dark' || (theme === 'system' && media().matches);
  const root = document.documentElement;
  root.classList.toggle('dark', dark);
  root.style.colorScheme = dark ? 'dark' : 'light';
  if (backdrop) delete root.dataset.backdrop;
  else root.dataset.backdrop = 'off';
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
    localStorage.setItem(BACKDROP_KEY, value.backdrop ? 'on' : 'off');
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
    () => 'light',
  );
}
