import { type ClientToServer, ServerToClient } from '@friday/contracts';

type Listener = (event: ServerToClient) => void;
type StatusListener = (connected: boolean) => void;
type SocketCtor = new (url: string) => WebSocket;

/**
 * The chat socket (/ws): validated server events, reconnects with backoff until stopped.
 * Messages sent while disconnected are dropped and `send` returns false.
 */
export class RealtimeClient {
  readonly #listeners = new Set<Listener>();
  readonly #status = new Set<StatusListener>();
  #socket: WebSocket | null = null;
  #stopped = true;
  #attempt = 0;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #connected = false;

  constructor(
    private readonly url: () => string,
    private readonly Socket: SocketCtor = WebSocket,
  ) {}

  get connected(): boolean {
    return this.#connected;
  }

  start(): void {
    if (!this.#stopped) return;
    this.#stopped = false;
    this.#open();
  }

  stop(): void {
    this.#stopped = true;
    clearTimeout(this.#timer);
    this.#socket?.close();
    this.#socket = null;
    this.#setConnected(false);
  }

  send(message: ClientToServer): boolean {
    const ws = this.#socket;
    if (ws?.readyState !== 1) return false;
    ws.send(JSON.stringify(message));
    return true;
  }

  subscribe(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  onStatus(listener: StatusListener): () => void {
    this.#status.add(listener);
    return () => this.#status.delete(listener);
  }

  #open(): void {
    const ws = new this.Socket(this.url());
    this.#socket = ws;
    ws.onopen = () => {
      if (this.#socket !== ws) return;
      this.#attempt = 0;
      this.#setConnected(true);
    };
    ws.onmessage = (raw) => {
      if (this.#socket !== ws) return;
      let data: unknown;
      try {
        data = JSON.parse(String(raw.data));
      } catch {
        return;
      }
      const parsed = ServerToClient.safeParse(data);
      if (!parsed.success) return;
      for (const l of this.#listeners) l(parsed.data);
    };
    ws.onclose = () => {
      if (this.#socket !== ws) return;
      this.#setConnected(false);
      if (this.#stopped) return;
      this.#timer = setTimeout(() => this.#open(), Math.min(10_000, 500 * 2 ** this.#attempt++));
    };
  }

  #setConnected(value: boolean): void {
    if (this.#connected === value) return;
    this.#connected = value;
    for (const l of this.#status) l(value);
  }
}
