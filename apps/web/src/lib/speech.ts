/** Thin wrappers over the Web Speech API (browser call mode, ADR-0003 fallback without LiveKit). */

interface RecognitionResult {
  readonly isFinal: boolean;
  readonly 0: { readonly transcript: string };
}
interface RecognitionEvent {
  readonly resultIndex: number;
  readonly results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: RecognitionEvent) => void) | null;
  onspeechstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort?(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  const w = globalThis as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const canListen = () => recognitionCtor() !== null;
export const canSpeak = () => typeof speechSynthesis !== 'undefined';

export interface Listener {
  stop(): void;
  /** Stops hearing for a while (while Friday talks), without ending the session. */
  pause(): void;
  resume(): void;
}

/** Listens until stopped, restarting after silences. Calls onFinal for each finished utterance. */
export function listen(
  lang: 'en' | 'ar',
  handlers: {
    onFinal: (text: string) => void;
    onSpeechStart?: () => void;
    onInterim?: (t: string) => void;
  },
): Listener | null {
  const Ctor = recognitionCtor();
  if (!Ctor) return null;
  let stopped = false;
  let paused = false;
  let running = false;
  const rec = new Ctor();
  rec.lang = lang === 'ar' ? 'ar-JO' : 'en-US';
  rec.continuous = true;
  rec.interimResults = true;
  rec.onspeechstart = () => handlers.onSpeechStart?.();
  rec.onresult = (e) => {
    if (paused) return;
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      if (!r) continue;
      const text = r[0].transcript.trim();
      if (r.isFinal && text) handlers.onFinal(text);
      else handlers.onInterim?.(text);
    }
  };
  const start = () => {
    if (running || stopped || paused) return;
    try {
      rec.start();
      running = true;
    } catch {
      // Already starting.
    }
  };
  rec.onend = () => {
    running = false;
    if (!stopped && !paused) setTimeout(start, 150);
  };
  rec.onerror = () => {};
  start();
  return {
    stop: () => {
      stopped = true;
      rec.stop();
    },
    pause: () => {
      paused = true;
      handlers.onInterim?.('');
      rec.abort?.();
      rec.stop();
    },
    resume: () => {
      paused = false;
      start();
    },
  };
}

/**
 * Speaks streamed text sentence by sentence, so Friday starts talking before the reply is done.
 * Reports when it starts and stops talking, so the microphone can pause meanwhile (half duplex:
 * otherwise the call hears Friday's own voice as the owner).
 */
export class Speaker {
  #buffer = '';
  #queued = 0;
  #lang: 'en' | 'ar';
  muted = false;
  onSpeaking: (speaking: boolean) => void = () => {};

  constructor(lang: 'en' | 'ar') {
    this.#lang = lang;
  }

  setLang(lang: 'en' | 'ar'): void {
    this.#lang = lang;
  }

  get speaking(): boolean {
    return this.#queued > 0;
  }

  push(text: string): void {
    this.#buffer += text;
    for (;;) {
      const match = /^(.*?[.!?؟\n])\s+(.*)$/s.exec(this.#buffer);
      if (!match?.[1]) break;
      this.#say(match[1]);
      this.#buffer = match[2] ?? '';
    }
  }

  flush(): void {
    if (this.#buffer.trim()) this.#say(this.#buffer);
    this.#buffer = '';
  }

  stop(): void {
    this.#buffer = '';
    if (canSpeak()) speechSynthesis.cancel();
    if (this.#queued > 0) {
      this.#queued = 0;
      this.onSpeaking(false);
    }
  }

  #say(raw: string): void {
    const text = raw.replace(/[*_`#>]/g, '').trim();
    if (this.muted || !canSpeak() || !text) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = this.#lang === 'ar' ? 'ar-JO' : 'en-US';
    const done = () => {
      if (this.#queued === 0) return;
      this.#queued -= 1;
      if (this.#queued === 0) this.onSpeaking(false);
    };
    u.onend = done;
    u.onerror = done;
    if (this.#queued++ === 0) this.onSpeaking(true);
    speechSynthesis.speak(u);
  }
}
