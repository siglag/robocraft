import { createApi, type FridayApi, RealtimeClient, socketUrl } from '@friday/api-client';
import type { ClientToServer, ServerToClient } from '@friday/contracts';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSession } from './session';

interface Client {
  readonly api: FridayApi;
  readonly connected: boolean;
  readonly socketUrl: (path: string) => string;
  send(message: ClientToServer): boolean;
  subscribe(listener: (e: ServerToClient) => void): () => void;
}

const ClientContext = createContext<Client | null>(null);

/** The API and the chat socket for the signed-in member. */
export function ClientProvider({ children }: { children: ReactNode }) {
  const { token, apiUrl } = useSession();
  const tokenRef = useRef(token);
  tokenRef.current = token;
  const api = useMemo(
    () => createApi({ baseUrl: apiUrl, getToken: () => tokenRef.current }),
    [apiUrl],
  );
  const realtime = useMemo(
    () => new RealtimeClient(() => socketUrl(apiUrl, '/ws', tokenRef.current ?? '')),
    [apiUrl],
  );
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!token) {
      setConnected(false);
      return;
    }
    const off = realtime.onStatus(setConnected);
    realtime.start();
    return () => {
      realtime.stop();
      off();
    };
  }, [realtime, token]);

  const value = useMemo<Client>(
    () => ({
      api,
      connected,
      socketUrl: (path) => socketUrl(apiUrl, path, tokenRef.current ?? ''),
      send: (m) => realtime.send(m),
      subscribe: (l) => realtime.subscribe(l),
    }),
    [api, apiUrl, connected, realtime],
  );
  return <ClientContext.Provider value={value}>{children}</ClientContext.Provider>;
}

export function useClient(): Client {
  const c = useContext(ClientContext);
  if (!c) throw new Error('useClient outside ClientProvider');
  return c;
}

export function useServerEvents(handler: (e: ServerToClient) => void): void {
  const { subscribe } = useClient();
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => subscribe((e) => ref.current(e)), [subscribe]);
}
