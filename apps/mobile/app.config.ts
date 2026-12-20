import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Android only (ADR-0003). Push needs a Firebase project: set GOOGLE_SERVICES_JSON to the path of
 * google-services.json when building. Without it the app works, but can't ring when closed.
 */
export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'Friday',
  slug: 'friday',
  scheme: 'friday',
  version: '0.10.0',
  orientation: 'portrait',
  // Light only, like the website: warm grey ground, white panels, black ink (DESIGN.md).
  userInterfaceStyle: 'automatic',
  backgroundColor: '#e7e7e4',
  icon: './assets/icon.png',
  // Web is only for previewing the app in a browser while building it.
  platforms: ['android', 'web'],
  android: {
    package: 'app.friday.android',
    versionCode: 11,
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-foreground.png',
      monochromeImage: './assets/adaptive-monochrome.png',
      backgroundColor: '#4a8df5',
    },
    ...(process.env.GOOGLE_SERVICES_JSON
      ? { googleServicesFile: process.env.GOOGLE_SERVICES_JSON }
      : {}),
    permissions: [
      'android.permission.RECORD_AUDIO',
      'android.permission.MODIFY_AUDIO_SETTINGS',
      'android.permission.POST_NOTIFICATIONS',
      'android.permission.USE_FULL_SCREEN_INTENT',
      'android.permission.USE_BIOMETRIC',
      'android.permission.WAKE_LOCK',
    ],
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    // Pictures and files to send in chat. Never set its camera or microphone options to false:
    // on Android that blocks the permission for the whole app, and calls go silent.
    [
      'expo-image-picker',
      { photosPermission: 'Friday opens your photos so you can send pictures in chat.' },
    ],
    'expo-document-picker',
    // Manrope, embedded: the family names are the file names (theme.ts `font`).
    [
      'expo-font',
      {
        fonts: ['400Regular', '500Medium', '600SemiBold', '700Bold'].map(
          (w) => `./node_modules/@expo-google-fonts/manrope/${w}/Manrope_${w}.ttf`,
        ),
      },
    ],
    ['expo-local-authentication', {}],
    ['expo-notifications', { icon: './assets/notification-icon.png', color: '#4a8df5' }],
    [
      'expo-splash-screen',
      { image: './assets/splash.png', imageWidth: 96, backgroundColor: '#e7e7e4' },
    ],
    '@livekit/react-native-expo-plugin',
    '@config-plugins/react-native-webrtc',
    // Plain http to a server on the local network (development builds).
    ['expo-build-properties', { android: { minSdkVersion: 26, usesCleartextTraffic: true } }],
  ],
  experiments: { typedRoutes: false },
  extra: {
    /** The core's URL as the phone sees it (10.0.2.2 is the host from the Android emulator). */
    apiUrl: process.env.FRIDAY_API_URL ?? 'http://10.0.2.2:3000',
  },
});
