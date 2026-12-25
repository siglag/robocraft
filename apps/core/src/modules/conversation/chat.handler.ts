import { ClientToServer, ServerToClient } from '@friday/contracts';
import { Injectable, Logger } from '@nestjs/common';
import { WebSocket } from 'ws';
import { RealtimeHub } from '../../platform/realtime-hub.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { AuthService } from '../tenancy/auth.guard.js';
import { ChatTurns } from './chat-turns.js';
import { ConversationRepository } from './conversation.repository.js';

/** The app/web socket: messages and Stop in; turns, steps, deltas and live events out. */
@Injectable()
export class ChatHandler {
  readonly #log = new Logger('Chat');

  constructor(
    private readonly auth: AuthService,
    private readonly hub: RealtimeHub,
    private readonly turns: ChatTurns,
    private readonly threads: ConversationRepository,
    private readonly tenant: TenantContext,
  ) {}

  async handle(socket: WebSocket, token: string | null): Promise<void> {
    const principal = await this.auth.authenticate(token);
    if (!principal) return socket.close(4401, 'unauthorized');
    if (socket.readyState !== WebSocket.OPEN) return;
    const scope = { tenantId: principal.tenant.id, memberId: principal.member.id };
    const memberId = principal.member.id;
    const send = (m: ServerToClient) =>
      socket.readyState === socket.OPEN && socket.send(JSON.stringify(m));

    this.hub.add(memberId, socket);
    // Turns keep running when the app goes away; a reconnecting app picks them up.
    socket.on('close', () => this.hub.remove(memberId, socket));
    send({ type: 'ready', memberId });
    for (const snapshot of this.turns.snapshots(memberId)) send(snapshot);

    socket.on('message', (raw) => {
      let msg: ClientToServer;
      try {
        msg = ClientToServer.parse(JSON.parse(String(raw)));
      } catch {
        return send({ type: 'error', code: 'bad_message', message: 'Invalid message' });
      }
      if (msg.type === 'ping') return send({ type: 'pong' });
      const { threadId } = msg;
      void this.tenant
        .run(scope, async () => {
          const owner = await this.threads.threadOwner(threadId);
          if (!owner || owner.memberId !== memberId)
            return send({ type: 'error', code: 'forbidden', message: 'Not your thread' });
          if (msg.type === 'message.cancel') return this.turns.cancel(threadId, memberId);
          await this.turns.send(
            memberId,
            threadId,
            msg.text,
            msg.clientMessageId,
            msg.mode,
            msg.attachments,
          );
        })
        .catch((error: unknown) => {
          this.#log.error(`chat failed: ${error instanceof Error ? error.stack : String(error)}`);
          send({
            type: 'error',
            code: 'chat_failed',
            message: 'Friday could not answer. Try again.',
          });
        });
    });
  }
}
