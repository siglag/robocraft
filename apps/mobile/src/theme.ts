import type { TextStyle } from 'react-native';
import { cubicBezier } from 'react-native-reanimated';

/**
 * The web dashboard's system (apps/web/DESIGN.md): a warm grey ground, near-white panels, black
 * ink, and three signal colours: lime = you, teal = done by Friday, sky = waiting. Light only.
 */
const colors = {
  /** The page. */
  paper: '#e7e7e4',
  /** A panel on the page. */
  card: '#f1f2ee',
  /** A white surface inside a panel. */
  raised: '#fbfbf8',
  subtle: '#e2e3de',
  line: 'rgba(28,28,26,0.09)',
  ink: '#1c1c1a',
  /** Text greys, at least 4.5:1 on the page (WCAG AA): muted 6.6:1, faint 4.5:1. */
  muted: '#4f4f4c',
  faint: '#686864',
  /** Primary actions are black pills. */
  brand: '#1c1c1a',
  brandText: '#1c1c1a',
  brandInk: '#fbfbf8',
  brandSoft: '#f3fbe1',
  /** Green and red as text, darkened to 4.5:1 on the page. */
  good: '#0e7656',
  bad: '#b44135',
  badSoft: '#fbe7e2',
  warn: '#b8860b',
  /** Signals. */
  lime: '#f2f61c',
  teal: '#1ed79f',
  sky: '#62dcef',
  mint: '#e5fbea',
  limeSoft: '#f3fbe1',
  skySoft: '#e0f6fb',
  /** The owner's own chat messages. */
  bubble: '#fbfbf8',
  /** The message box. */
  composer: 'rgba(251,251,248,0.96)',
};

/** Shadow of a white surface: soft and low, never a border and a shadow together. */
export const lift = {
  shadowColor: '#1c1c1a',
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

export type Theme = typeof colors;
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
