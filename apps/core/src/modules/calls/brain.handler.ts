import { timingSafeEqual } from 'node:crypto';
import { CoreToWorker, voiceById, WorkerToCore } from '@friday/contracts';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { WebSocket } from 'ws';
import { APP_CONFIG, AppConfig } from '../../platform/config.js';
import { TenantContext } from '../../platform/tenant-context.js';
import { AgentRuntime } from '../agent/agent-runtime.service.js';
import { AuthService } from '../tenancy/auth.guard.js';
import { TenancyService } from '../tenancy/tenancy.service.js';
import { CallsService, greetingNote } from './calls.service.js';
import { VoiceSettingsService } from './voice-settings.service.js';

const safeEqual = (a: string, b: string) => {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
};

/**
 * The brain protocol endpoint (flows.md §2). The voice-worker connects with the service token;
 * a browser call connects with the member's own token and may only open its own calls.
 */
@Injectable()
export class BrainHandler {
  readonly #log = new Logger('Brain');

  constructor(
    private readonly calls: CallsService,
    private readonly agent: AgentRuntime,
    private readonly auth: AuthService,
    private readonly tenancy: TenancyService,
    private readonly tenant: TenantContext,
    private readonly voice: VoiceSettingsService,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async handle(socket: WebSocket, token: string | null): Promise<void> {
    const service = !!(
      token &&
      this.config.BRAIN_SERVICE_TOKEN &&
      safeEqual(token, this.config.BRAIN_SERVICE_TOKEN)
    );
    const principal = service ? null : await this.auth.authenticate(token);
    if (!service && !principal) return socket.close(4401, 'unauthorized');

    const send = (m: CoreToWorker): void => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(m));
    };
    let session: {
      callSessionId: string;
      tenantId: string;
      memberId: string;
      /** The voice speaking now, whose markup guide the worker sends. */
      voiceId?: string;
    } | null = null;
    let stopVoice: (() => void) | null = null;
    // The worker answers brain.voice with its voice's markup guide (brain.markup).
    let markupArrived = () => {};
    const markupReady = new Promise<void>((resolve) => {
      markupArrived = resolve;
    });
    let closed = false;
    socket.on('close', () => {
      closed = true;
      stopVoice?.();
      stopVoice = null;
      if (session) this.calls.setMarkup(session.callSessionId, null);
    });
    let turn: { id: string; controller: AbortController } | null = null;
    let hangupTimer: ReturnType<typeof setTimeout> | null = null;
    let chain = Promise.resolve();

    const clearHangupTimer = () => {
      if (hangupTimer) {
        clearTimeout(hangupTimer);
        hangupTimer = null;
      }
    };

    const run = (turnId: string, input: { speech: string; cues?: string } | { update: string }) => {
      turn?.controller.abort();
      const controller = new AbortController();
      turn = { id: turnId, controller };
      const s = session;
      if (!s) return;
      chain = chain.then(() =>
        this.tenant.run({ tenantId: s.tenantId, memberId: s.memberId }, async () => {
          if (controller.signal.aborted) return;
          try {
            await this.agent.voiceTurn(
              s.callSessionId,
              input,
              (text) => send({ type: 'brain.delta', turnId, text }),
              controller.signal,
              { markup: this.calls.markupFor(s.callSessionId) !== null },
            );
            send({ type: 'brain.done', turnId });
            // Friday ended the call: the worker hangs up once the goodbye is spoken.
            if (this.calls.takeHangup(s.callSessionId)) {
              send({ type: 'brain.action', action: 'hangup' });
              // Safety net: ensure the call closes even if the worker socket drops before brain.close.
              clearHangupTimer();
              hangupTimer = setTimeout(() => {
                void this.tenant
                  .run({ tenantId: s.tenantId, memberId: s.memberId }, () =>
                    this.calls.end(s.callSessionId),
                  )
                  .catch((err) => this.#log.error(`hangup timer end failed: ${String(err)}`));
              }, 10_000);
              hangupTimer.unref();
            }
          } catch (error) {
            if (controller.signal.aborted) {
              send({ type: 'brain.done', turnId });
              return;
            }
            this.#log.error(`turn ${turnId} failed: ${String(error)}`);
            send({
              type: 'brain.error',
              code: 'turn_failed',
              message: 'Friday could not answer',
              retryable: true,
            });
          }
        }),
      );
    };

    socket.on('message', (raw) => {
      void (async () => {
        let msg: WorkerToCore;
        try {
          msg = WorkerToCore.parse(JSON.parse(String(raw)));
        } catch {
          return send({
            type: 'brain.error',
            code: 'bad_message',
            message: 'Invalid brain message',
            retryable: false,
          });
        }
        if (msg.type === 'brain.open') {
          const call = await this.calls.findAnyTenant(msg.callSessionId);
          if (closed || socket.readyState !== WebSocket.OPEN) return;
          if (
            !call ||
            (principal &&
              (call.memberId !== principal.member.id || call.tenantId !== principal.tenant.id))
          ) {
            send({
              type: 'brain.error',
              code: 'no_call',
              message: 'Unknown call',
              retryable: false,
            });
            return socket.close(4404, 'no call');
          }
          if (call.state !== 'Connected') {
            send({
              type: 'brain.error',
              code: 'not_connected',
              message: `Call is ${call.state}`,
              retryable: false,
            });
            return socket.close(4409, 'not connected');
          }
          session = { callSessionId: call.id, tenantId: call.tenantId, memberId: call.memberId };
          const member = await this.tenancy.member(call.tenantId, call.memberId);
          // Speak with the business's voice and pace from the first word, and follow changes mid-call.
          const settings = await this.tenant.run(
            { tenantId: call.tenantId, memberId: call.memberId },
            () => this.voice.get(),
          );
          if (closed || socket.readyState !== WebSocket.OPEN) return;
          const voiceMessage = (v: typeof settings): CoreToWorker => {
            const chosen = voiceById(v.voice);
            return {
              type: 'brain.voice',
              speed: v.speed,
              model: chosen.model,
              voice: chosen.voice,
              senseEmotion: v.senseEmotion,
            };
          };
          const current = session;
          current.voiceId = settings.voice;
          send(voiceMessage(settings));
          stopVoice?.();
          stopVoice = this.voice.listen(call.tenantId, (next) => {
            current.voiceId = next.voice;
            send(voiceMessage(next));
          });
          // Usually worded while the phone rang: stream it at once (linked to `turn` so barge-in or
          // hang-up cancels it cleanly).
          const greetingController = new AbortController();
          turn = { id: 'greeting', controller: greetingController };
          const prepared = this.calls.takeGreeting(call.id, greetingController.signal);
          const greetFresh = async () => {
            // Greet only once Friday knows how this voice can be shaped (or after a moment without).
            if (service) await Promise.race([markupReady, new Promise((r) => setTimeout(r, 1500))]);
            if (closed || greetingController.signal.aborted) return;
            run('greeting', { update: greetingNote(call.direction, member.displayName) });
          };
          if (!prepared) return greetFresh();
          let spoke = false;
          for await (const text of prepared) {
            if (closed || greetingController.signal.aborted) break;
            spoke = true;
            send({ type: 'brain.delta', turnId: 'greeting', text });
          }
          if (closed || greetingController.signal.aborted) {
            send({ type: 'brain.done', turnId: 'greeting' });
            return;
          }
          if (!spoke) return greetFresh();
          send({ type: 'brain.done', turnId: 'greeting' });
          return;
        }
        if (!session)
          return send({
            type: 'brain.error',
            code: 'not_open',
            message: 'Send brain.open first',
            retryable: false,
          });
        if (msg.type === 'brain.markup') {
          this.calls.setMarkup(session.callSessionId, msg.instructions || null, session.voiceId);
          markupArrived();
        } else if (msg.type === 'brain.turn')
          run(msg.turnId, { speech: msg.text, ...(msg.cues ? { cues: msg.cues } : {}) });
        else if (msg.type === 'brain.cancel') {
          if (turn && (!msg.turnId || turn.id === msg.turnId)) turn.controller.abort();
        } else if (msg.type === 'brain.close') {
          clearHangupTimer();
          turn?.controller.abort();
          const s = session;
          await this.tenant.run({ tenantId: s.tenantId, memberId: s.memberId }, () =>
            this.calls.end(s.callSessionId),
          );
          socket.close(1000, 'closed');
        }
      })().catch((err) => {
        this.#log.error(`brain socket message failed: ${String(err)}`);
        send({
          type: 'brain.error',
          code: 'internal_error',
          message: 'Friday hit a server error',
          retryable: true,
        });
      });
    });

    socket.on('close', (code) => {
      clearHangupTimer();
      turn?.controller.abort();
      const s = session;
      // A worker can reconnect mid-call on abnormal drops, so end on browser hang-up OR clean worker close (1000).
      if (s && (!service || code === 1000)) {
        void this.tenant
          .run({ tenantId: s.tenantId, memberId: s.memberId }, () =>
            this.calls.end(s.callSessionId),
          )
          .catch((err) => this.#log.error(`socket close end failed: ${String(err)}`));
      }
    });
  }
}
