import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Appearance, Platform, StyleSheet, type TextStyle } from 'react-native';
import { cubicBezier } from 'react-native-reanimated';

/**
 * The web dashboard's system (apps/web/DESIGN.md): a cool ground under soft light, near-white
 * panels, black ink, and three signal colours: lime = you, teal = done by Friday, sky = waiting.
 * Two palettes with the same keys; text greys hold 4.5:1 on the ground in both (WCAG AA).
 */
const light = {
  /** The page. */
  paper: '#eef1f6',
  /** A panel on the page. */
  card: '#f5f7fa',
  /** A white surface inside a panel. */
  raised: '#fbfcfd',
  subtle: '#e3e7ee',
  line: 'rgba(20,24,34,0.09)',
  ink: '#15171c',
  muted: '#474a52',
  faint: '#5f626a',
  /** Primary actions are ink pills. */
  brand: '#15171c',
  brandText: '#15171c',
  brandInk: '#fbfcfd',
  brandSoft: '#f1f8df',
  /** Green and red as text, darkened to 4.5:1 on the page. */
  good: '#0b6f50',
  bad: '#ae3d31',
  badSoft: '#fbe5e0',
  warn: '#8a6408',
  /** Signals, and the text that sits on them (dark in both themes). */
  lime: '#f2f61c',
  teal: '#1ed79f',
  sky: '#62dcef',
  onSignal: '#15171c',
  mint: '#e3f8ea',
  limeSoft: '#f1f8df',
  skySoft: '#dff2fa',
  /** The owner's own chat messages. */
  bubble: '#fbfcfd',
  /** The message box. */
  composer: 'rgba(251,252,253,0.96)',
  /** The backdrop's light: peach from the top right, blue from the bottom left, lilac top left. */
  glowA: 'rgba(255,198,165,0.60)',
  glowB: 'rgba(165,198,255,0.55)',
  glowC: 'rgba(214,206,255,0.45)',
  shadow: '#1e2846',
  /** Call buttons: the same strong red and green in both themes, under a white icon. */
  hangUp: '#c8402f',
  answer: '#0f8a61',
};
type Palette = typeof light;

const dark: Palette = {
  paper: '#0b0d12',
  card: '#16181e',
  raised: '#1d2027',
  subtle: '#262a33',
  line: 'rgba(255,255,255,0.08)',
  ink: '#eceef2',
  muted: '#b1b5be',
  faint: '#959aa4',
  brand: '#eceef2',
  brandText: '#eceef2',
  brandInk: '#15171c',
  brandSoft: '#22260f',
  good: '#45dcab',
  bad: '#ff8f80',
  badSoft: '#351814',
  warn: '#e8c15a',
  lime: '#f2f61c',
  teal: '#1ed79f',
  sky: '#62dcef',
  onSignal: '#15171c',
  mint: '#10271e',
  limeSoft: '#22260f',
  skySoft: '#0e2530',
  bubble: '#1d2027',
  composer: 'rgba(29,32,39,0.96)',
  glowA: 'rgba(255,140,80,0.14)',
  glowB: 'rgba(70,115,255,0.18)',
  glowC: 'rgba(130,100,255,0.12)',
  shadow: '#000000',
  hangUp: '#c8402f',
  answer: '#0f8a61',
};

export type ThemeChoice = 'light' | 'dark' | 'system';
const KEY = 'friday.theme';
const BACKDROP = 'friday.backdrop';

/** Read synchronously at start, so the very first frame is in the right theme. */
function readSync(key: string): string | null {
  try {
    if (Platform.OS === 'web') return globalThis.localStorage?.getItem(key) ?? null;
    return SecureStore.getItem(key);
  } catch {
    return null;
  }
}
function writeSync(key: string, value: string) {
  try {
    if (Platform.OS === 'web') globalThis.localStorage?.setItem(key, value);
    else SecureStore.setItem(key, value);
  } catch {}
}

const stored = readSync(KEY);
let choice: ThemeChoice = stored === 'light' || stored === 'dark' ? stored : 'system';
let backdrop = readSync(BACKDROP) !== 'off';
const resolve = (c: ThemeChoice): 'light' | 'dark' =>
  c === 'system' ? (Appearance.getColorScheme() === 'dark' ? 'dark' : 'light') : c;
let scheme = resolve(choice);

/** The live palette: one object, filled in place when the theme changes. */
const colors: Palette = { ...(scheme === 'dark' ? dark : light) };

let version = 0;
const listeners = new Set<() => void>();
function apply() {
  const next = resolve(choice);
  const changed = next !== scheme;
  scheme = next;
  Object.assign(colors, next === 'dark' ? dark : light);
  version += 1;
  for (const l of listeners) l();
  return changed;
}
Appearance.addChangeListener(() => {
  if (choice === 'system') apply();
});

/** Where to take the person after the app redraws in the new theme (the page they were on). */
let returnTo: string | null = null;
export const takeReturnTo = () => {
  const r = returnTo;
  returnTo = null;
  return r;
};

export function setThemeChoice(next: ThemeChoice, from?: string) {
  choice = next;
  writeSync(KEY, next);
  const before = version;
  returnTo = from ?? null;
  apply();
  if (version === before) returnTo = null;
}
export function setBackdrop(on: boolean) {
  backdrop = on;
  writeSync(BACKDROP, on ? 'on' : 'off');
  version += 1;
  for (const l of listeners) l();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
/** Bumps whenever the look changes; the root keys its tree on it so every screen redraws. */
export const useThemeVersion = () => useSyncExternalStore(subscribe, () => version);
export const useAppearance = () => {
  useSyncExternalStore(subscribe, () => version);
  return { choice, scheme, backdrop };
};

/**
 * StyleSheet.create for colours that follow the theme: the sheet is rebuilt from the factory the
 * first time it's read after a theme change. Use it like a plain styles object.
 */
type Styles = Parameters<typeof StyleSheet.create>[0];
export function themed<S extends Styles>(factory: () => S & Styles): Readonly<S> {
  let built = -1;
  let sheet = {} as Readonly<S>;
  return new Proxy({} as Readonly<S>, {
    get(_, key) {
      if (built !== version) {
        sheet = StyleSheet.create(factory());
        built = version;
      }
      return sheet[key as keyof S];
    },
  });
}

/** Shadow of a white surface: soft and low, never a border and a shadow together. */
export const lift = {
  shadowColor: '#1e2846',
  shadowOpacity: 0.06,
  shadowRadius: 12,
  shadowOffset: { width: 0, height: 4 },
  elevation: 2,
} as const;

/** Manrope, embedded in the app (app.config.ts). One family per weight on Android. */
export const font = {
  regular: 'Manrope_400Regular',
  medium: 'Manrope_500Medium',
  semibold: 'Manrope_600SemiBold',
  bold: 'Manrope_700Bold',
  mono: 'monospace',
} as const;

export type Theme = Palette;
export const theme = colors;
export const useTheme = (): Theme => colors;

/** Size, weight and leading as a set; large type tracks tighter (apple-design §15). */
export const type = {
  display: { fontSize: 44, lineHeight: 48, fontFamily: font.medium, letterSpacing: -1.6 },
  largeTitle: { fontSize: 28, lineHeight: 34, fontFamily: font.medium, letterSpacing: -0.8 },
  title: { fontSize: 20, lineHeight: 26, fontFamily: font.semibold, letterSpacing: -0.4 },
  headline: { fontSize: 16, lineHeight: 22, fontFamily: font.semibold },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 24 },
  callout: { fontFamily: font.regular, fontSize: 15, lineHeight: 21 },
  footnote: { fontFamily: font.regular, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: font.regular, fontSize: 12, lineHeight: 16, letterSpacing: 0.2 },
} satisfies Record<string, TextStyle>;

/** Emil's curves: strong ease-out for UI, never ease-in. */
export const EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);
export const EASE_IN_OUT = cubicBezier(0.77, 0, 0.175, 1);

export const radius = { sm: 12, md: 18, lg: 24, pill: 999 };
