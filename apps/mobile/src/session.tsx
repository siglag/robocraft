import { createApi } from '@friday/api-client';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { Platform } from 'react-native';

const TOKEN = 'friday.token';

/** The Android keystore on the phone; the browser's storage when the app runs on the web (preview). */
const store =
  Platform.OS === 'web'
    ? {
        getItemAsync: async (k: string) => globalThis.localStorage?.getItem(k) ?? null,
        setItemAsync: async (k: string, v: string) => globalThis.localStorage?.setItem(k, v),
        deleteItemAsync: async (k: string) => globalThis.localStorage?.removeItem(k),
      }
    : SecureStore;

/** The server this build talks to, set when the app is built (FRIDAY_API_URL). */
export const API_URL =
  (Constants.expoConfig?.extra?.apiUrl as string | undefined) ?? 'http://10.0.2.2:3000';

interface Session {
  readonly ready: boolean;
  readonly token: string | null;
  readonly apiUrl: string;
  signIn(token: string): Promise<void>;
  signOut(): Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

/** The token lives in the Android keystore (SecureStore), never in plain storage. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const saved = await store.getItemAsync(TOKEN);
      setToken(saved);
      setReady(true);
      // Renew on every open, so people who keep using Friday never sign in again.
      if (!saved?.startsWith('fa1.')) return;
      try {
        const fresh = await createApi({ baseUrl: API_URL, getToken: () => saved }).refreshSession();
        await store.setItemAsync(TOKEN, fresh.token);
        setToken(fresh.token);
      } catch (e) {
        if ((e as { status?: number }).status === 401) {
          await store.deleteItemAsync(TOKEN);
          setToken(null);
        }
        // Offline or the server is down: keep the session and try next time.
      }
    })();
  }, []);

  const value: Session = {
    ready,
    token,
    apiUrl: API_URL,
    signIn: async (t) => {
      await store.setItemAsync(TOKEN, t);
      setToken(t);
    },
    signOut: async () => {
      await store.deleteItemAsync(TOKEN);
      setToken(null);
    },
  };
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
