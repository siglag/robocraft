import {
  type Participant,
  type RemoteTrack,
  Room,
  RoomEvent,
  type TextStreamReader,
  Track,
} from 'livekit-client';

export interface LiveKitHandlers {
  /** A transcript segment: the same id again means the segment grew or became final. */
  onSegment(segment: { id: string; who: 'you' | 'friday'; text: string; final: boolean }): void;
  /** Friday's state from the agent: listening, thinking or speaking. */
  onAgentState(state: string): void;
  /** Expressive mood/delivery metadata stripped from Friday's TTS stream (`lk.expression`). */
  onExpression?(expr: { expression?: string; mood?: string }): void;
  /** Real-time normalized output audio level (0..1) while Friday speaks, or null when idle. */
  onVoiceLevel?(level: number | null): void;
  onEnded(): void;
}

/**
 * A call over LiveKit: the browser sends its microphone and plays Friday's voice; the voice agent
 * does speech to text and back, and both sides' words arrive as live transcripts.
 */
export class LiveKitCall {
  readonly #room = new Room({ adaptiveStream: true, dynacast: true });
  readonly #audio: HTMLAudioElement[] = [];
  #meterStop: (() => void) | null = null;

  constructor(private readonly handlers: LiveKitHandlers) {
    const room = this.#room;
    room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
      if (track.kind !== Track.Kind.Audio) return;
      const el = track.attach();
      el.autoplay = true;
      this.#audio.push(el);
      document.body.append(el);
      this.#startVoiceMeter(track.mediaStreamTrack);
    });
    room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
      if (track.kind !== Track.Kind.Audio) return;
      for (const el of track.detach()) {
        el.remove();
        const idx = this.#audio.indexOf(el as HTMLAudioElement);
        if (idx >= 0) this.#audio.splice(idx, 1);
      }
      this.#stopVoiceMeter();
    });
    room.on(
      RoomEvent.ParticipantAttributesChanged,
      (changed: Record<string, string>, p: Participant) => {
        const state = changed['lk.agent.state'];
        if (state && p !== room.localParticipant) handlers.onAgentState(state);
      },
    );
    room.on(RoomEvent.Disconnected, () => {
      this.#stopVoiceMeter();
      for (const el of this.#audio.splice(0)) el.remove();
      handlers.onEnded();
    });
    room.registerTextStreamHandler('lk.transcription', (reader, from) => {
      void this.#read(reader, from.identity);
    });
  }

  async connect(url: string, token: string): Promise<{ micEnabled: boolean }> {
    await this.#room.connect(url, token);
    try {
      await this.#room.localParticipant.setMicrophoneEnabled(true, {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      });
      return { micEnabled: true };
    } catch {
      return { micEnabled: false };
    }
  }

  /** Typed words go to the agent as if spoken. */
  async say(text: string): Promise<void> {
    await this.#room.localParticipant.sendText(text, { topic: 'lk.chat' });
  }

  async setMicrophone(on: boolean): Promise<void> {
    await this.#room.localParticipant.setMicrophoneEnabled(on);
  }

  async disconnect(): Promise<void> {
    this.#stopVoiceMeter();
    await this.#room.disconnect();
    for (const el of this.#audio.splice(0)) el.remove();
  }

  #startVoiceMeter(mediaTrack: MediaStreamTrack): void {
    if (!this.handlers.onVoiceLevel || typeof AudioContext === 'undefined') return;
    this.#stopVoiceMeter();
    let ctx: AudioContext | null = null;
    try {
      ctx = new AudioContext();
      void ctx.resume().catch(() => {});
      const source = ctx.createMediaStreamSource(new MediaStream([mediaTrack]));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.6;
      source.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      let raf = 0;
      let stopped = false;
      const activeCtx = ctx;
      const tick = () => {
        if (stopped) return;
        if (activeCtx.state !== 'running') {
          this.handlers.onVoiceLevel?.(null);
          raf = requestAnimationFrame(tick);
          return;
        }
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) {
          const v = ((data[i] ?? 128) - 128) / 128;
          sum += v * v;
        }
        const rms = Math.sqrt(sum / data.length);
        // Scale typical conversational RMS (~0.02–0.22) cleanly onto 0..1 for Visi.
        const level = Math.min(1, Math.max(0, (rms - 0.012) * 5.2));
        this.handlers.onVoiceLevel?.(level);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      this.#meterStop = () => {
        stopped = true;
        cancelAnimationFrame(raf);
        source.disconnect();
        void activeCtx.close().catch(() => {});
        this.handlers.onVoiceLevel?.(null);
      };
    } catch {
      void ctx?.close().catch(() => {});
      // Ignore if browser blocks AudioContext; Visi falls back to its own speaking rhythm.
    }
  }

  #stopVoiceMeter(): void {
    this.#meterStop?.();
    this.#meterStop = null;
  }

  async #read(reader: TextStreamReader, identity: string): Promise<void> {
    const attrs = reader.info.attributes ?? {};
    const id = attrs['lk.segment_id'] ?? reader.info.id;
    const who = identity === this.#room.localParticipant.identity ? 'you' : 'friday';
    const final = attrs['lk.transcription_final'] !== 'false';
    if (who === 'friday' && attrs['lk.expression'] && this.handlers.onExpression) {
      try {
        const parsed = JSON.parse(attrs['lk.expression']) as {
          expression?: string;
          mood?: string;
        };
        this.handlers.onExpression(parsed);
      } catch {
        // Ignore malformed expression attribute.
      }
    }
    // Words show as they arrive, in step with Friday's voice; the same id updates the same line.
    let text = '';
    try {
      for await (const chunk of reader) {
        text += chunk;
        this.handlers.onSegment({ id, who, text, final: false });
      }
    } catch {
      // A stream can break off mid-way; the next one carries the text again.
    }
    if (text) this.handlers.onSegment({ id, who, text, final });
  }
}
