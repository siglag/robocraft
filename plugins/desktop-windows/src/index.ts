import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import {
  type ControlTarget,
  type DesktopControl,
  DesktopPort,
  type DesktopWindow,
  defineAdapter,
  definePlugin,
  defineTool,
  type SpeechClip,
  SpeechPort,
} from '@friday/adapter-kit';
import { z } from 'zod';
import { DesktopBridge, windowsSession } from './bridge.js';
import { UIA_SCRIPT } from './uia.ps1.js';

const run = promisify(execFile);
const ENCODED = Buffer.from(UIA_SCRIPT, 'utf16le').toString('base64');

/** Runs one request through PowerShell and UI Automation on Windows (from WSL or Windows). */
export async function uia<T>(powershell: string, request: Record<string, unknown>): Promise<T> {
  const env = {
    ...process.env,
    FRIDAY_REQ: Buffer.from(JSON.stringify(request), 'utf8').toString('base64'),
    WSLENV: [process.env.WSLENV, 'FRIDAY_REQ'].filter(Boolean).join(':'),
  };
  const { stdout } = await run(
    powershell,
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', ENCODED],
    {
      env,
      timeout: 60_000,
      maxBuffer: 8 * 1024 * 1024,
      windowsHide: true,
      cwd: process.platform === 'win32' ? undefined : '/mnt/c',
    },
  );
  return parseUia<T>(stdout);
}

/** uia.ps1 prints one JSON line last: the answer, or { error }. */
export function parseUia<T>(stdout: string): T {
  const line = stdout.trim().split(/\r?\n/).pop() ?? '';
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    throw new Error(`Desktop control failed: ${stdout.trim().slice(0, 300) || 'no output'}`);
  }
  if (parsed && typeof parsed === 'object' && 'error' in parsed)
    throw new Error(String((parsed as { error: unknown }).error));
  return parsed as T;
}

const list = <T>(v: T | T[] | null | undefined): T[] =>
  v == null ? [] : Array.isArray(v) ? v : [v];

export type DesktopSession = 'auto' | 'direct' | 'bridge';

export class WindowsDesktop implements DesktopPort {
  readonly #bridge: DesktopBridge;
  #mode: Promise<'direct' | 'bridge'> | null = null;

  /**
   * `session`: "direct" runs PowerShell straight from Friday's process; "bridge" goes through the
   * signed-in user's session (see bridge.ts); "auto" uses the bridge when Friday's own Windows
   * session is the desktop-less session 0, as when WSL was started at boot.
   */
  constructor(
    private readonly powershell: string,
    private readonly session: DesktopSession = 'auto',
  ) {
    this.#bridge = new DesktopBridge(powershell);
  }

  #via(): Promise<'direct' | 'bridge'> {
    if (this.session !== 'auto') return Promise.resolve(this.session);
    if (process.platform === 'win32') return Promise.resolve('direct');
    this.#mode ??= windowsSession(this.powershell).then((s) => (s === 0 ? 'bridge' : 'direct'));
    return this.#mode;
  }

  async #uia<T>(request: Record<string, unknown>): Promise<T> {
    if ((await this.#via()) === 'bridge') return parseUia<T>(await this.#bridge.request(request));
    return uia<T>(this.powershell, request);
  }

  async open(target: string): Promise<void> {
    await this.#uia({ op: 'open', target });
  }

  async windows(): Promise<DesktopWindow[]> {
    return list(await this.#uia<DesktopWindow[] | DesktopWindow>({ op: 'windows' }));
  }

  async inspect(window: string) {
    const r = await this.#uia<{
      window: DesktopWindow;
      controls: DesktopControl[] | DesktopControl;
    }>({ op: 'inspect', window });
    return { window: r.window, controls: list(r.controls) };
  }

  async click(window: string, control: ControlTarget): Promise<void> {
    await this.#uia({ op: 'click', window, control });
  }

  async type(window: string, control: ControlTarget | null, text: string): Promise<void> {
    await this.#uia({ op: 'type', window, control, text });
  }

  async keys(window: string, keys: string): Promise<void> {
    await this.#uia({ op: 'keys', window, keys });
  }
}

/** Windows' own voices to a WAV file, then ffmpeg to OGG Opus (WhatsApp's voice-note format). */
export class WindowsSpeech implements SpeechPort {
  constructor(
    private readonly powershell: string,
    private readonly ffmpeg: string,
  ) {}

  async synthesize(text: string, lang: 'en' | 'ar'): Promise<SpeechClip> {
    const id = randomUUID();
    const { stdout } = await run('cmd.exe', ['/c', 'echo %TEMP%'], { cwd: '/mnt/c' });
    const winWav = `${stdout.trim()}\\friday-${id}.wav`;
    await uia(this.powershell, { op: 'speak', text, lang, out: winWav });
    const wav = (await run('wslpath', ['-u', winWav])).stdout.trim();
    const ogg = join(tmpdir(), `friday-voice-${id}.ogg`);
    try {
      await run(this.ffmpeg, [
        '-y',
        '-loglevel',
        'error',
        '-i',
        wav,
        '-c:a',
        'libopus',
        '-b:a',
        '32k',
        ogg,
      ]);
    } finally {
      await rm(wav, { force: true });
    }
    const probe = await run(this.ffmpeg, ['-i', ogg], { encoding: 'utf8' }).catch(
      (e: { stderr?: string }) => ({ stderr: e.stderr ?? '' }),
    );
    const m = /Duration: (\d+):(\d+):(\d+\.\d+)/.exec(probe.stderr ?? '');
    const durationMs = m
      ? Math.round((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000)
      : null;
    return { path: ogg, mimeType: 'audio/ogg', durationMs };
  }
}

const powershellSchema = z.string().default('powershell.exe');
const control = z
  .object({
    index: z.number().int().min(0).optional().describe('The index from desktop.inspect'),
    name: z.string().optional().describe("The control's visible name, if you have no index"),
  })
  .refine((c) => c.index !== undefined || c.name, 'Give an index or a name');
const window = z
  .string()
  .min(1)
  .describe('The window title (or part of it), app name, or id from desktop.windows');

const tools = [
  defineTool({
    id: 'desktop.windows',
    description: "List the windows open on the owner's computer.",
    risk: 'T0_READ',
    latency: 'fast',
    requires: [DesktopPort],
    input: z.object({}),
    output: z.object({
      windows: z.array(z.object({ id: z.string(), title: z.string(), app: z.string() })),
    }),
    run: async (_, ctx) => ({ windows: await (await ctx.port(DesktopPort)).windows() }),
  }),
  defineTool({
    id: 'desktop.open',
    description:
      'Open an app, file, folder or link on the owner\'s computer, e.g. "notepad", "calc", "explorer", "whatsapp:", "ms-outlook:", "C:\\\\Users\\\\…\\\\file.xlsx", or a URL.',
    risk: 'T1_REVERSIBLE',
    latency: 'fast',
    ownerOnly: true,
    requires: [DesktopPort],
    input: z.object({ target: z.string().min(1).max(500) }),
    output: z.object({ opened: z.string() }),
    run: async ({ target }, ctx) => {
      await (await ctx.port(DesktopPort)).open(target);
      return { opened: target };
    },
    describe: async ({ target }) => `Open ${target} on the computer`,
  }),
  defineTool({
    id: 'desktop.inspect',
    description:
      'Read a window: its buttons, fields, menu items, list items and text, each with an index you can pass to desktop.click or desktop.type.',
    risk: 'T0_READ',
    latency: 'fast',
    requires: [DesktopPort],
    input: z.object({ window }),
    output: z.object({
      window: z.object({ id: z.string(), title: z.string(), app: z.string() }),
      controls: z.array(z.object({ index: z.number(), type: z.string(), name: z.string() })),
    }),
    run: async ({ window }, ctx) => (await ctx.port(DesktopPort)).inspect(window),
  }),
  defineTool({
    id: 'desktop.click',
    description:
      'Click a button, menu item, tab or list item in a window. Inspect the window first. To message or email people, use the WhatsApp and email tools.',
    risk: 'T1_REVERSIBLE',
    latency: 'fast',
    ownerOnly: true,
    requires: [DesktopPort],
    input: z.object({ window, control }),
    output: z.object({ clicked: z.literal(true) }),
    run: async ({ window, control }, ctx) => {
      await (await ctx.port(DesktopPort)).click(window, control as ControlTarget);
      return { clicked: true as const };
    },
    describe: async ({ window, control }) =>
      `Click "${control.name ?? `#${control.index}`}" in ${window}`,
  }),
  defineTool({
    id: 'desktop.type',
    description:
      'Type text into a field of a window (or wherever the cursor is, without a control). Never type passwords: ask the owner.',
    risk: 'T1_REVERSIBLE',
    latency: 'fast',
    ownerOnly: true,
    requires: [DesktopPort],
    input: z.object({ window, control: control.optional(), text: z.string().max(5000) }),
    output: z.object({ typed: z.literal(true) }),
    run: async ({ window, control, text }, ctx) => {
      await (await ctx.port(DesktopPort)).type(window, (control as ControlTarget) ?? null, text);
      return { typed: true as const };
    },
    describe: async ({ window, text }) => `Type "${text.slice(0, 60)}" in ${window}`,
  }),
  defineTool({
    id: 'desktop.keys',
    description:
      'Send key presses to a window, in SendKeys notation: "^s" is Ctrl+S, "%{F4}" Alt+F4, "{ENTER}", "{TAB}".',
    risk: 'T1_REVERSIBLE',
    latency: 'fast',
    ownerOnly: true,
    requires: [DesktopPort],
    input: z.object({ window, keys: z.string().min(1).max(200) }),
    output: z.object({ sent: z.literal(true) }),
    run: async ({ window, keys }, ctx) => {
      await (await ctx.port(DesktopPort)).keys(window, keys);
      return { sent: true as const };
    },
    describe: async ({ window, keys }) => `Press ${keys} in ${window}`,
  }),
];

export default definePlugin({
  id: 'desktop-windows',
  version: '0.1.0',
  factories: [
    defineAdapter({
      port: DesktopPort,
      id: 'windows',
      decorate: false,
      configSchema: z.object({
        powershell: powershellSchema,
        session: z.enum(['auto', 'direct', 'bridge']).default('auto'),
      }),
      create: (cfg) => new WindowsDesktop(cfg.powershell, cfg.session),
    }),
    defineAdapter({
      port: SpeechPort,
      id: 'windows',
      decorate: false,
      configSchema: z.object({
        powershell: powershellSchema,
        ffmpeg: z.string().default('ffmpeg'),
      }),
      create: (cfg) => new WindowsSpeech(cfg.powershell, cfg.ffmpeg),
    }),
  ],
  tools,
});
