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
  onEnded(): void;
}

/**
 * A call over LiveKit: the browser sends its microphone and plays Friday's voice; the voice agent
 * does speech to text and back, and both sides' words arrive as live transcripts.
 */
export class LiveKitCall {
  readonly #room = new Room({ adaptiveStream: true, dynacast: true });
  readonly #audio: HTMLAudioElement[] = [];

  constructor(private readonly handlers: LiveKitHandlers) {
    const room = this.#room;
    room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
      if (track.kind !== Track.Kind.Audio) return;
      const el = track.attach();
      el.autoplay = true;
      this.#audio.push(el);
      document.body.append(el);
    });
    room.on(
      RoomEvent.ParticipantAttributesChanged,
      (changed: Record<string, string>, p: Participant) => {
        const state = changed['lk.agent.state'];
        if (state && p !== room.localParticipant) handlers.onAgentState(state);
      },
    );
    room.on(RoomEvent.Disconnected, () => handlers.onEnded());
    room.registerTextStreamHandler('lk.transcription', (reader, from) => {
      void this.#read(reader, from.identity);
    });
  }

  async connect(url: string, token: string): Promise<void> {
    await this.#room.connect(url, token);
    await this.#room.localParticipant.setMicrophoneEnabled(true, {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    });
  }

  /** Typed words go to the agent as if spoken. */
  async say(text: string): Promise<void> {
    await this.#room.localParticipant.sendText(text, { topic: 'lk.chat' });
  }

  async setMicrophone(on: boolean): Promise<void> {
    await this.#room.localParticipant.setMicrophoneEnabled(on);
  }

  async disconnect(): Promise<void> {
    await this.#room.disconnect();
    for (const el of this.#audio.splice(0)) el.remove();
  }

  async #read(reader: TextStreamReader, identity: string): Promise<void> {
    const attrs = reader.info.attributes ?? {};
    const id = attrs['lk.segment_id'] ?? reader.info.id;
    const who = identity === this.#room.localParticipant.identity ? 'you' : 'friday';
    const final = attrs['lk.transcription_final'] !== 'false';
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
