import type { ConfigContext, ExpoConfig } from 'expo/config';

/** The shop's self-serve till, for a tablet on the counter. Android only. */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Corner',
  slug: 'corner',
  scheme: 'corner',
  version: '0.1.0',
  // Landscape on the counter, but it works upright too.
  orientation: 'default',
  userInterfaceStyle: 'light',
  backgroundColor: '#f2f3f0',
  icon: './assets/icon.png',
  platforms: ['android', 'web'],
  android: {
    package: 'com.siglag.corner',
    versionCode: 1,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-foreground.png',
      backgroundColor: '#2445d6',
    },
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    // Embedded: the family names are the file names (src/theme.ts `f`).
    [
      'expo-font',
      {
        fonts: [
          ...['400Regular', '500Medium', '600SemiBold', '700Bold'].map(
            (w) => `./node_modules/@expo-google-fonts/instrument-sans/${w}/InstrumentSans_${w}.ttf`,
          ),
          ...['600SemiBold', '700Bold'].map(
            (w) =>
              `./node_modules/@expo-google-fonts/bricolage-grotesque/${w}/BricolageGrotesque_${w}.ttf`,
          ),
        ],
      },
    ],
    [
      'expo-splash-screen',
      { image: './assets/splash.png', imageWidth: 96, backgroundColor: '#f2f3f0' },
    ],
    ['expo-build-properties', { android: { minSdkVersion: 26 } }],
  ],
  experiments: { typedRoutes: false },
});
