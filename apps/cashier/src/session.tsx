import { createContext, type ReactNode, useCallback, useContext, useMemo, useState } from 'react';
import { store } from './storage';

/** The cashier API this tablet talks to: the home server, through Cloudflare. */
export const DEFAULT_API = 'https://cashier-api.siglag.com';

interface Session {
  apiUrl: string;
  /** The tablet's own key: it may run the self checkout. */
  device: string | null;
  /** Set while the owner has unlocked the back office. */
  owner: string | null;
  ownerUntil: number;
  paired(apiUrl: string, device: string): void;
  unlocked(token: string, until: string | null): void;
  lock(): void;
  forget(): void;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [apiUrl, setApiUrl] = useState(() => store.get('cashier.api') ?? DEFAULT_API);
  const [device, setDevice] = useState(() => store.get('cashier.device'));
  // The owner key stays in memory only: restarting the app locks the back office.
  const [owner, setOwner] = useState<string | null>(null);
  const [ownerUntil, setOwnerUntil] = useState(0);

  const paired = useCallback((url: string, token: string) => {
    store.set('cashier.api', url);
    store.set('cashier.device', token);
    setApiUrl(url);
    setDevice(token);
  }, []);
  const unlocked = useCallback((token: string, until: string | null) => {
    setOwner(token);
    setOwnerUntil(until ? Date.parse(until) : Date.now() + 3_600_000);
  }, []);
  const lock = useCallback(() => {
    setOwner(null);
    setOwnerUntil(0);
  }, []);
  const forget = useCallback(() => {
    store.set('cashier.device', null);
    setDevice(null);
    setOwner(null);
  }, []);

  const value = useMemo(
    () => ({ apiUrl, device, owner, ownerUntil, paired, unlocked, lock, forget }),
    [apiUrl, device, owner, ownerUntil, paired, unlocked, lock, forget],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
