import { RealtimeClient, socketUrl } from '@friday/api-client';
import type { ClientToServer, ServerToClient } from '@friday/contracts';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
} from 'react';
import { API_URL, getToken } from './session';

type Listener = (event: ServerToClient) => void;

interface Realtime {
  readonly connected: boolean;
  send(message: ClientToServer): boolean;
  subscribe(listener: Listener): () => void;
}

const RealtimeContext = createContext<Realtime | null>(null);

export const wsUrl = (path: string, token: string) => socketUrl(API_URL, path, token);

/** One chat socket per signed-in tab, reconnecting with backoff. */
export function RealtimeProvider({ token, children }: { token: string; children: ReactNode }) {
  const client = useMemo(
    () => new RealtimeClient(() => wsUrl('/ws', getToken() ?? token)),
    [token],
  );
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    const off = client.onStatus(setConnected);
    client.start();
    return () => {
      client.stop();
      off();
    };
  }, [client]);

  const value = useMemo<Realtime>(
    () => ({
      connected,
      send: (m) => client.send(m),
      subscribe: (l) => client.subscribe(l),
    }),
    [client, connected],
  );
  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): Realtime {
  const ctx = useContext(RealtimeContext);
  if (!ctx) throw new Error('useRealtime outside RealtimeProvider');
  return ctx;
}

/** Calls `handler` for every server event; the latest handler is always used. */
export function useServerEvents(handler: Listener): void {
  const { subscribe } = useRealtime();
  const onEvent = useEffectEvent(handler);
  useEffect(() => subscribe((e) => onEvent(e)), [subscribe]);
}
