import { createApi } from '@friday/api-client';
import { useQueryClient } from '@tanstack/react-query';
import Constants from 'expo-constants';
import * as SecureStore from 'expo-secure-store';
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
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
  const queryClient = useQueryClient();
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = token;

  useEffect(() => {
    void (async () => {
      const saved = await store.getItemAsync(TOKEN);
      tokenRef.current = saved;
      setToken(saved);
      setReady(true);
      // Renew on every open, so people who keep using Friday never sign in again.
      if (!saved?.startsWith('fa1.')) return;
      try {
        const fresh = await createApi({ baseUrl: API_URL, getToken: () => saved }).refreshSession();
        // Do not overwrite if the user signed out or switched accounts while refresh was in flight.
        if (tokenRef.current !== saved) return;
        await store.setItemAsync(TOKEN, fresh.token);
        tokenRef.current = fresh.token;
        setToken(fresh.token);
      } catch (e) {
        if ((e as { status?: number }).status === 401 && tokenRef.current === saved) {
          await store.deleteItemAsync(TOKEN);
          tokenRef.current = null;
          queryClient.clear();
          setToken(null);
        }
        // Offline or the server is down: keep the session and try next time.
      }
    })();
  }, [queryClient]);

  const value: Session = {
    ready,
    token,
    apiUrl: API_URL,
    signIn: async (t) => {
      await store.setItemAsync(TOKEN, t);
      tokenRef.current = t;
      queryClient.clear();
      setToken(t);
    },
    signOut: async () => {
      await store.deleteItemAsync(TOKEN);
      tokenRef.current = null;
      queryClient.clear();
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
