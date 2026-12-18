import type { TextStyle } from 'react-native';
import { cubicBezier } from 'react-native-reanimated';

/**
 * Neutral near-black greys, hairline borders, one blue, in the style of T3 Code's mobile app.
 * Dark only.
 */
const colors = {
  paper: '#0a0a0a',
  card: '#111111',
  raised: '#161616',
  subtle: '#1a1b1b',
  line: 'rgba(255,255,255,0.08)',
  ink: '#f5f5f5',
  muted: '#838383',
  faint: '#5f5f5f',
  brand: '#346bf1',
  brandText: '#4b7cf3',
  brandInk: '#ffffff',
  brandSoft: 'rgba(52,107,241,0.16)',
  good: '#34d399',
  bad: '#ff6467',
  badSoft: '#301214',
  warn: '#e8b440',
  /** The owner's own chat messages. */
  bubble: '#161616',
  /** The message box. */
  composer: 'rgba(26,27,27,0.9)',
};

/** DM Sans, embedded in the app (app.config.ts). One family per weight on Android. */
export const font = {
  regular: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  semibold: 'DMSans_600SemiBold',
  bold: 'DMSans_700Bold',
  mono: 'monospace',
} as const;

export type Theme = typeof colors;
export const theme = colors;
export const useTheme = (): Theme => colors;

/** Size, weight and leading as a set; large type tracks tighter (apple-design §15). */
export const type = {
  largeTitle: { fontSize: 30, lineHeight: 36, fontFamily: font.bold, letterSpacing: -0.6 },
  title: { fontSize: 20, lineHeight: 26, fontFamily: font.semibold, letterSpacing: -0.3 },
  headline: { fontSize: 16, lineHeight: 22, fontFamily: font.semibold },
  body: { fontFamily: font.regular, fontSize: 16, lineHeight: 24 },
  callout: { fontFamily: font.regular, fontSize: 15, lineHeight: 21 },
  footnote: { fontFamily: font.regular, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: font.regular, fontSize: 12, lineHeight: 16, letterSpacing: 0.2 },
} satisfies Record<string, TextStyle>;

/** Emil's curves: strong ease-out for UI, never ease-in. */
export const EASE_OUT = cubicBezier(0.23, 1, 0.32, 1);
export const EASE_IN_OUT = cubicBezier(0.77, 0, 0.175, 1);

export const radius = { sm: 10, md: 14, lg: 18, pill: 999 };
