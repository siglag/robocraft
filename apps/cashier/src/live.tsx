import { useQueryClient } from '@tanstack/react-query';
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';
import { useSession } from './session';

export interface LiveActivity {
  actor: string;
  actorKind: string;
  summary: string;
  at: number;
}

const topicKeys: Record<string, string[]> = {
  products: ['products', 'catalog', 'product'],
  sales: ['sales'],
  customers: ['customers', 'customer'],
  staff: ['salaries'],
  expenses: ['expenses'],
  feedback: ['feedback'],
  shop: ['shop'],
  keys: ['keys'],
  activity: ['activity'],
};

const Ctx = createContext<LiveActivity | null>(null);

/**
 * Listens to the till's live feed: when anyone (Friday included) changes something, the screens
 * showing it refetch, and the newest activity is offered for a short notice.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const { apiUrl, device } = useSession();
  const qc = useQueryClient();
  const [last, setLast] = useState<LiveActivity | null>(null);

  useEffect(() => {
    if (!device) return;
    let ws: WebSocket | null = null;
    let closed = false;
    let wait = 1000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const open = () => {
      const url = `${apiUrl.replace(/^http/, 'ws').replace(/\/+$/, '')}/v1/live?token=${encodeURIComponent(device)}`;
      ws = new WebSocket(url);
      ws.onopen = () => {
        wait = 1000;
        // Catch up on anything missed while disconnected.
        void qc.invalidateQueries();
      };
      ws.onmessage = (e) => {
        try {
          const msg = JSON.parse(String(e.data)) as {
            topics?: string[];
            activity?: Omit<LiveActivity, 'at'>;
          };
          const keys = new Set<string>(['stats']);
          for (const t of msg.topics ?? []) for (const k of topicKeys[t] ?? []) keys.add(k);
          void qc.invalidateQueries({ predicate: (q) => keys.has(String(q.queryKey[0])) });
          if (msg.activity) setLast({ ...msg.activity, at: Date.now() });
        } catch {
          // ignore
        }
      };
      ws.onclose = () => {
        if (closed) return;
        timer = setTimeout(open, wait);
        wait = Math.min(wait * 2, 15_000);
      };
    };
    open();
    return () => {
      closed = true;
      clearTimeout(timer);
      ws?.close();
    };
  }, [apiUrl, device, qc]);

  return <Ctx.Provider value={last}>{children}</Ctx.Provider>;
}

export const useLastActivity = () => useContext(Ctx);
