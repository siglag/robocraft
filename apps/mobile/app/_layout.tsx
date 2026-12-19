import {
  Manrope_400Regular,
  Manrope_500Medium,
  Manrope_600SemiBold,
  Manrope_700Bold,
  useFonts,
} from '@expo-google-fonts/manrope';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Redirect, router, Stack, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import * as SystemUI from 'expo-system-ui';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { IncomingCall } from '../modules/incoming-call';
import { CallProvider } from '../src/call';
import { ClientProvider, useClient } from '../src/client';
import { registerGlobals } from '../src/native-audio';
import { appVersion, devicePushToken, setUpNotifications } from '../src/push';
import { SessionProvider, useSession } from '../src/session';
import { theme as t, takeReturnTo, type, useAppearance, useThemeVersion } from '../src/theme';

registerGlobals();
void setUpNotifications();
// The splash stays up until the saved session is read, then hands straight over to the app.
void SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { queries: { staleTime: 5_000 } } }),
  );
  return (
    <KeyboardProvider>
      <QueryClientProvider client={queryClient}>
        <SessionProvider>
          <ClientProvider>
            <CallProvider>
              <Gate />
            </CallProvider>
          </ClientProvider>
        </SessionProvider>
      </QueryClientProvider>
    </KeyboardProvider>
  );
}

function Gate() {
  const { ready: signedIn, token } = useSession();
  // Embedded on Android (app.config.ts); loaded here for the browser preview.
  const [fonts] = useFonts({
    Manrope_400Regular,
    Manrope_500Medium,
    Manrope_600SemiBold,
    Manrope_700Bold,
  });
  const ready = signedIn && fonts;
  const segments = useSegments();
  // A theme change redraws every screen: the navigator is keyed on the theme's version.
  const look = useThemeVersion();
  const { scheme } = useAppearance();
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per theme redraw
  useEffect(() => {
    void SystemUI.setBackgroundColorAsync(t.paper).catch(() => {});
    // The redraw starts the app over at its first screen: go back to the page the theme was
    // changed on, with Settings under it so Back still works.
    const back = takeReturnTo();
    if (back) {
      const go = setTimeout(() => {
        router.navigate('/settings');
        router.push(back as never);
      }, 0);
      return () => clearTimeout(go);
    }
  }, [look]);
  useEffect(() => {
    if (ready) void SplashScreen.hideAsync().catch(() => {});
  }, [ready]);
  if (!ready) return null;
  const onSignIn = segments[0] === 'sign-in';
  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      {!token && !onSignIn && <Redirect href="/sign-in" />}
      {token && <RegisterDevice />}
      <Stack
        key={look}
        screenOptions={{
          headerStyle: { backgroundColor: t.paper },
          headerTintColor: t.ink,
          headerTitleStyle: { ...type.headline, color: t.ink },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: t.paper },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="sign-in" options={{ headerShown: false, animation: 'fade' }} />
        <Stack.Screen name="first-day" options={{ title: 'Teach Friday' }} />
        <Stack.Screen
          name="call"
          // Drawn over the app: the screen grows out of a circle itself (src/reveal.tsx).
          options={{
            presentation: 'transparentModal',
            headerShown: false,
            animation: 'none',
            contentStyle: { backgroundColor: 'transparent' },
          }}
        />
      </Stack>
    </>
  );
}

/** Sends this phone's push token to the core so Friday can ring it. */
function RegisterDevice() {
  const { api } = useClient();
  const me = useQuery({ queryKey: ['me'], queryFn: api.me });
  const memberId = me.data?.member.id;
  useEffect(() => {
    if (!memberId) return;
    void (async () => {
      const token = await devicePushToken(); // also asks for notification permission
      // Android 14+ can block full-screen calls; without them Friday's call is only a banner.
      if (IncomingCall && !IncomingCall.canRingFullScreen()) {
        Alert.alert(
          'Let Friday ring like a call',
          'Allow full-screen calls so Friday can wake your screen when it calls you.',
          [
            { text: 'Not now', style: 'cancel' },
            { text: 'Allow', onPress: () => IncomingCall?.openFullScreenSettings() },
          ],
        );
      }
      if (token)
        await api
          .registerDevice({ platform: 'android', pushToken: token, appVersion: appVersion() })
          .catch(() => {});
    })();
  }, [api, memberId]);
  return null;
}
