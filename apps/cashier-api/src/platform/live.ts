import type { IncomingMessage, Server } from 'node:http';
import { Injectable } from '@nestjs/common';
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
export class LiveHub {
  readonly #clients = new Set<WebSocket>();

  attach(server: Server, authorize: (token: string) => Promise<boolean>): void {
    const wss = new WebSocketServer({ noServer: true });
    server.on('upgrade', (req: IncomingMessage, socket, head) => {
      const url = new URL(req.url ?? '/', 'http://local');
      if (url.pathname !== '/v1/live') return;
      const token = url.searchParams.get('token') ?? '';
      void authorize(token)
        .then((ok) => {
          if (!ok) {
            socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
            socket.destroy();
            return;
          }
          wss.handleUpgrade(req, socket, head, (ws) => {
            this.#clients.add(ws);
            ws.on('close', () => this.#clients.delete(ws));
            ws.send(JSON.stringify({ hello: true }));
          });
        })
        .catch(() => {
          socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
          socket.destroy();
        });
    });
    // Keep connections open through proxies that drop idle ones.
    setInterval(() => {
      for (const ws of this.#clients) if (ws.readyState === ws.OPEN) ws.ping();
    }, 25_000).unref();
  }

  emit(event: LiveEvent): void {
    const data = JSON.stringify(event);
    for (const ws of this.#clients) if (ws.readyState === ws.OPEN) ws.send(data);
  }
}
