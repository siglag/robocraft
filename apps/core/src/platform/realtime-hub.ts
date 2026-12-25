import { ServerToClient } from '@friday/contracts';
import { Injectable } from '@nestjs/common';

export interface ClientSocket {
  send(data: string): void;
  readonly readyState: number;
}

/**
 * Connected app and web clients, by member. Single-process for the MVP; several core
 * instances would fan out through Postgres LISTEN/NOTIFY.
 */
@Injectable()
export class RealtimeHub {
  readonly #sockets = new Map<string, Set<ClientSocket>>();

  add(memberId: string, socket: ClientSocket): void {
    const set = this.#sockets.get(memberId) ?? new Set();
    set.add(socket);
    this.#sockets.set(memberId, set);
  }

  remove(memberId: string, socket: ClientSocket): void {
    const set = this.#sockets.get(memberId);
    set?.delete(socket);
    if (set?.size === 0) this.#sockets.delete(memberId);
  }

  isOnline(memberId: string): boolean {
    const set = this.#sockets.get(memberId);
    if (!set) return false;
    let online = false;
    for (const socket of set) {
      if (socket.readyState === 1) online = true;
      else set.delete(socket);
    }
    if (set.size === 0) this.#sockets.delete(memberId);
    return online;
  }

  /** Sends to every open socket of the member. Returns how many got it. */
  send(memberId: string, event: ServerToClient): number {
    let sent = 0;
    const data = JSON.stringify(event);
    for (const socket of this.#sockets.get(memberId) ?? []) {
      if (socket.readyState === 1) {
        socket.send(data);
        sent++;
      }
    }
    return sent;
  }
}
