import { Platform } from 'react-native';

/**
 * Light and plain, like a till receipt: cool paper ground, white surfaces, near-black ink, one
 * cobalt accent for the actions that move money (Pay, Done) and for what is selected.
 */
export const c = {
  ground: '#f2f3f0',
  surface: '#ffffff',
  sunk: '#e9ebe6',
  ink: '#15181a',
  ink2: '#545a56',
  ink3: '#80867f',
  line: '#e1e4de',
  accent: '#2445d6',
  accentInk: '#ffffff',
  accentSoft: '#e6eafb',
  good: '#11744a',
  goodSoft: '#e1f1e8',
  warn: '#8a5300',
  warnSoft: '#f8ecd6',
  bad: '#b3372c',
  badSoft: '#f8e3e0',
  /** Friday's own colour, so what it does stands out in the activity. */
  friday: '#3d6ef0',
} as const;

/** Bricolage Grotesque for prices and totals, Instrument Sans for everything else. */
export const f = {
  regular: 'InstrumentSans_400Regular',
  medium: 'InstrumentSans_500Medium',
  semibold: 'InstrumentSans_600SemiBold',
  bold: 'InstrumentSans_700Bold',
  num: 'BricolageGrotesque_600SemiBold',
  numBold: 'BricolageGrotesque_700Bold',
} as const;

export const t = {
  hero: { fontFamily: f.numBold, fontSize: 64, lineHeight: 68, letterSpacing: -2.4 },
  display: { fontFamily: f.numBold, fontSize: 40, lineHeight: 44, letterSpacing: -1.4 },
  title: { fontFamily: f.semibold, fontSize: 26, lineHeight: 32, letterSpacing: -0.6 },
  heading: { fontFamily: f.semibold, fontSize: 19, lineHeight: 24, letterSpacing: -0.3 },
  body: { fontFamily: f.regular, fontSize: 16, lineHeight: 23 },
  strong: { fontFamily: f.semibold, fontSize: 16, lineHeight: 23 },
  small: { fontFamily: f.regular, fontSize: 14, lineHeight: 19 },
  label: { fontFamily: f.medium, fontSize: 13, lineHeight: 17 },
  price: { fontFamily: f.num, fontSize: 24, lineHeight: 28, letterSpacing: -0.6 },
} as const;

export const r = { s: 10, m: 16, l: 24, pill: 999 } as const;

export const lift = Platform.select({
  web: { boxShadow: '0 18px 50px rgba(21,24,26,0.16)' },
  default: {
    elevation: 12,
    shadowColor: '#15181a',
    shadowOpacity: 0.16,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
  },
});
