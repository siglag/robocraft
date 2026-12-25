import type { IncomingMessage, Server } from 'node:http';
import { Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { type WebSocket, WebSocketServer } from 'ws';

export type Topic =
  | 'products'
  | 'sales'
  | 'customers'
  | 'staff'
  | 'feedback'
  | 'expenses'
  | 'shop'
  | 'keys'
  | 'activity';

export interface LiveEvent {
  readonly topics: readonly Topic[];
  /** The activity line, when there is one ("Friday restocked …"). */
  readonly activity?: { actor: string; actorKind: string; summary: string };
}

/**
 * Tells open tablets what changed, so the screen updates the moment Friday (or anyone) changes
 * something. Clients connect to /v1/live with their key and refetch the topics they show.
 */
@Injectable()
export class LiveHub implements OnApplicationShutdown {
  readonly #clients = new Set<WebSocket>();
  readonly #alive = new WeakMap<WebSocket, boolean>();
  #wss: WebSocketServer | null = null;
  #pingTimer: ReturnType<typeof setInterval> | null = null;

  attach(server: Server, authorize: (token: string) => Promise<boolean>): void {
    const wss = new WebSocketServer({ noServer: true });
    this.#wss = wss;
    server.on('upgrade', (req: IncomingMessage, socket, head) => {
      const url = new URL(req.url ?? '/', 'http://local');
      if (url.pathname !== '/v1/live') {
        socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
        socket.destroy();
        return;
      }
      const token = url.searchParams.get('token') ?? '';
      void authorize(token)
        .then((ok) => {
          if (socket.destroyed) return;
          if (!ok) {
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
          }
          wss.handleUpgrade(req, socket, head, (ws) => {
            this.#clients.add(ws);
            this.#alive.set(ws, true);
            ws.on('pong', () => this.#alive.set(ws, true));
            ws.on('close', () => this.#clients.delete(ws));
            ws.send(JSON.stringify({ hello: true }));
          });
        })
        .catch(() => {
          if (!socket.destroyed) {
            socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
            socket.destroy();
          }
        });
    });
    // Keep connections open through proxies and evict half-open clients that stop answering pings.
    this.#pingTimer = setInterval(() => {
      for (const ws of this.#clients) {
        if (ws.readyState !== ws.OPEN) {
          this.#clients.delete(ws);
          continue;
        }
        if (this.#alive.get(ws) === false) {
          this.#clients.delete(ws);
          ws.terminate();
          continue;
        }
        this.#alive.set(ws, false);
        ws.ping();
      }
    }, 25_000);
    this.#pingTimer.unref();
  }

  emit(event: LiveEvent): void {
    const data = JSON.stringify(event);
    for (const ws of this.#clients) if (ws.readyState === ws.OPEN) ws.send(data);
  }

  onApplicationShutdown(): void {
    if (this.#pingTimer) {
      clearInterval(this.#pingTimer);
      this.#pingTimer = null;
    }
    for (const ws of this.#clients) ws.terminate();
    this.#clients.clear();
    this.#wss?.close();
    this.#wss = null;
  }
}
