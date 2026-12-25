import { execFile, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';
import {
  type BrowserPort,
  type Logger,
  mediaType,
  type PageElement,
  type PageSnapshot,
  type PageTarget,
} from '@friday/adapter-kit';
import {
  type BrowserContext,
  chromium,
  type ElementHandle,
  type Frame,
  type Locator,
  type Page,
} from 'playwright-core';

const run = promisify(execFile);

/** Playwright refuses to send a file of more than 50 MB in one message; past this, send it in pieces. */
const BUFFER_LIMIT = 45 * 1024 * 1024;
const CHUNK = 4 * 1024 * 1024;

/** A WSL path on a Windows drive (/mnt/c/...) as Windows sees it, or undefined. */
const windowsPathOf = (path: string): string | undefined => {
  const m = /^\/mnt\/([a-z])\/(.+)$/.exec(path);
  return m ? `${m[1]?.toUpperCase()}:\\${m[2]?.replaceAll('/', '\\')}` : undefined;
};

/**
 * Picks a file the Windows browser can read itself, by its Windows path, the way the
 * file dialog would: no bytes cross the debugging socket, so size doesn't matter.
 */
async function attachByWindowsPath(page: Page, input: ElementHandle, path: string): Promise<void> {
  const mark = `friday-upload-${Date.now()}`;
  await input.evaluate((el, m) => (el as Element).setAttribute('data-friday-upload', m), mark);
  const cdp = await page.context().newCDPSession(page);
  try {
    const { root } = await cdp.send('DOM.getDocument', { depth: 0 });
    const { nodeId } = await cdp.send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: `[data-friday-upload="${mark}"]`,
    });
    if (!nodeId) throw new Error("Couldn't find the file field");
    await cdp.send('DOM.setFileInputFiles', { nodeId, files: [path] });
  } finally {
    await cdp.detach().catch(() => {});
    await input
      .evaluate((el) => (el as Element).removeAttribute('data-friday-upload'))
      .catch(() => {});
  }
}

/**
 * Hands a large file to a file input by sending its bytes into the page piece by piece,
 * then setting the input's files there, as a person picking the file would.
 */
async function attachInChunks(
  page: Page,
  input: ElementHandle,
  file: { name: string; mimeType: string; buffer: Buffer },
): Promise<void> {
  const key = `__fridayUpload${Date.now()}`;
  await page.evaluate((k) => {
    (window as unknown as Record<string, Uint8Array[]>)[k] = [];
  }, key);
  for (let at = 0; at < file.buffer.length; at += CHUNK) {
    const part = file.buffer.subarray(at, at + CHUNK).toString('base64');
    await page.evaluate(
      ([k, b64]) => {
        const bin = atob(b64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        (window as unknown as Record<string, Uint8Array[]>)[k]?.push(bytes);
      },
      [key, part] as const,
    );
  }
  await input.evaluate(
    (el, [k, name, type]) => {
      const store = window as unknown as Record<string, Uint8Array[] | undefined>;
      const parts = store[k] ?? [];
      delete store[k];
      const transfer = new DataTransfer();
      transfer.items.add(new File(parts as BlobPart[], name, { type }));
      const field = el as HTMLInputElement;
      field.files = transfer.files;
      field.dispatchEvent(new Event('input', { bubbles: true }));
      field.dispatchEvent(new Event('change', { bubbles: true }));
    },
    [key, file.name, file.mimeType] as const,
  );
}

export interface BrowserOptions {
  /**
   * windows: Chrome (or Edge if Chrome isn't installed) on the Windows desktop, reached over CDP (from WSL, with mirrored networking).
   * local: a Chromium-family browser on this machine.
   */
  readonly mode: 'windows' | 'local';
  /** CDP port for windows mode. */
  readonly port: number;
  /** Browser executable. Defaults to Chrome on Windows, then Edge. */
  readonly executable?: string;
  /** Profile folder Friday's logins live in (a Windows path in windows mode). */
  readonly profileDir?: string;
  /** Tenant owning this browser instance; isolates cookies, WhatsApp, Gmail and Discord per tenant. */
  readonly tenantId?: string | null;
  readonly headless: boolean;
  readonly logger: Logger;
}

/** Sanitizes a tenant id for safe use as a profile directory segment. */
export function safeTenantSegment(tenantId: string): string {
  return tenantId.replace(/[^a-zA-Z0-9_-]/g, '_');
}

/** Resolves the local Chromium profile directory, isolated per tenant when tenantId is present. */
export function localProfileDir(
  baseDir: string | undefined,
  tenantId: string | null | undefined,
  homeDir = process.env.HOME ?? '.',
): string {
  if (tenantId) {
    const seg = safeTenantSegment(tenantId);
    return baseDir
      ? `${baseDir.replace(/[/\\]+$/, '')}/${seg}`
      : `${homeDir}/.friday/browsers/${seg}`;
  }
  return baseDir ?? `${homeDir}/.friday/browser`;
}

const WINDOWS_BROWSERS = [
  '/mnt/c/Program Files/Google/Chrome/Application/chrome.exe',
  '/mnt/c/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];
const MAX_TEXT = 6000;
const MAX_ELEMENTS = 120;
/** Desktop Chrome UA so sites like WhatsApp Web don't reject Playwright's HeadlessChrome UA. */
const DESKTOP_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36';

/** A browser Friday drives with Playwright. One working tab, reused across tasks. */
export class PlaywrightBrowser implements BrowserPort {
  #context: Promise<BrowserContext> | null = null;
  #page: Page | null = null;
  #queue: Promise<unknown> = Promise.resolve();
  readonly #following = new WeakSet<BrowserContext>();

  constructor(private readonly options: BrowserOptions) {}

  open(url: string): Promise<PageSnapshot> {
    return this.#serial(async () => {
      const page = await this.page();
      await page.goto(normalizeUrl(url), { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await settle(page);
      return snapshotOf(page);
    });
  }

  snapshot(): Promise<PageSnapshot> {
    return this.#serial(async () => snapshotOf(await this.page()));
  }

  click(target: PageTarget): Promise<PageSnapshot> {
    return this.#serial(async () => {
      const page = await this.page();
      await (await find(page, target)).click({ timeout: 10_000 });
      await settle(page);
      // The click may have opened a new tab; read whichever tab Friday is on now.
      const now = await this.page();
      if (now !== page) await settle(now);
      return snapshotOf(now);
    });
  }

  type(
    target: PageTarget,
    text: string,
    options: { clear?: boolean; submit?: boolean } = {},
  ): Promise<PageSnapshot> {
    return this.#serial(async () => {
      const page = await this.page();
      const field = await find(page, target);
      await field.click({ timeout: 10_000 });
      if (options.clear !== false) {
        await page.keyboard.press('ControlOrMeta+A');
        await page.keyboard.press('Delete');
      }
      await page.keyboard.insertText(text);
      if (options.submit) await page.keyboard.press('Enter');
      await settle(page);
      return snapshotOf(page);
    });
  }

  press(key: string): Promise<PageSnapshot> {
    return this.#serial(async () => {
      const page = await this.page();
      await page.keyboard.press(key);
      await settle(page);
      return snapshotOf(page);
    });
  }

  upload(target: PageTarget, filePath: string): Promise<void> {
    return this.#serial(async () => {
      const page = await this.page();
      // Send the bytes, not the path: in windows mode the browser can't see this machine's files.
      const { readFile } = await import('node:fs/promises');
      const name = filePath.split(/[\\/]/).pop() ?? 'file';
      const buffer = await readFile(filePath);
      const mimeType = mediaType(name);
      // The bytes cross the debugging socket: allow 30 s plus 3 s per MB (an APK is ~50 MB).
      const timeout = 30_000 + Math.ceil(buffer.length / 1_000_000) * 3_000;
      const field = locate(page, target);
      const isInput = await field
        .evaluate((el) => el instanceof HTMLInputElement && el.type === 'file')
        .catch(() => false);
      if (isInput) {
        if (buffer.length > BUFFER_LIMIT) {
          const handle = await field.elementHandle({ timeout });
          if (!handle) throw new Error("Couldn't find the file field");
          await this.#attachLarge(page, handle, filePath, { name, mimeType, buffer });
          return;
        }
        await field.setInputFiles({ name, mimeType, buffer }, { timeout });
        return;
      }
      // Together, so a click that fails never leaves the chooser wait to reject unhandled.
      const [chooser] = await Promise.all([
        page.waitForEvent('filechooser', { timeout: 10_000 }),
        field.click({ timeout: 10_000 }),
      ]);
      if (buffer.length > BUFFER_LIMIT) {
        await this.#attachLarge(page, chooser.element(), filePath, { name, mimeType, buffer });
        return;
      }
      await chooser.setFiles({ name, mimeType, buffer }, { timeout });
    });
  }

  /** Past Playwright's message cap: by Windows path when the browser can read the file, else in pieces. */
  async #attachLarge(
    page: Page,
    input: ElementHandle,
    filePath: string,
    file: { name: string; mimeType: string; buffer: Buffer },
  ): Promise<void> {
    const windowsPath = this.options.mode === 'windows' ? windowsPathOf(filePath) : undefined;
    if (windowsPath) await attachByWindowsPath(page, input, windowsPath);
    else if (this.options.mode === 'local') await input.setInputFiles(filePath);
    else await attachInChunks(page, input, file);
  }

  extract(
    target: PageTarget,
    limit: number,
    fields: Readonly<Record<string, { readonly selector?: string; readonly attribute?: string }>>,
  ): Promise<Record<string, string | null>[]> {
    return this.#serial(async () => {
      const page = await this.page();
      const all = target.selector ? page.locator(target.selector) : locate(page, target);
      const rows = await all
        .evaluateAll(
          (els, f) =>
            els.map((el) => {
              const row: Record<string, string | null> = {};
              for (const [name, { selector, attribute }] of Object.entries(f)) {
                const part = selector ? el.querySelector(selector) : el;
                const value = !part
                  ? null
                  : attribute
                    ? part.getAttribute(attribute)
                    : // innerText keeps the line breaks between parts; rows scrolled out of
                      // view render none, so their raw text stands in.
                      // biome-ignore lint/performance/useDomNodeTextContent: see above
                      (part as HTMLElement).innerText?.trim() || part.textContent;
                row[name] = value === null ? null : value.replace(/\s+/g, ' ').trim();
              }
              return row;
            }),
          fields,
        )
        .catch(() => [] as Record<string, string | null>[]);
      return rows.slice(-limit);
    });
  }

  scroll(target: PageTarget, to: 'top' | 'bottom' | 'up' | 'down'): Promise<boolean> {
    return this.#serial(async () => {
      const page = await this.page();
      const first = (
        target.selector ? page.locator(target.selector) : locate(page, target)
      ).first();
      return first
        .evaluate((el, end) => {
          // The nearest ancestor that actually scrolls.
          let n: Element | null = el;
          while (n) {
            const y = getComputedStyle(n).overflowY;
            if (n.scrollHeight > n.clientHeight + 10 && (y === 'auto' || y === 'scroll')) break;
            n = n.parentElement;
          }
          if (!n) return false;
          const before = n.scrollTop;
          const page = n.clientHeight * 0.8;
          n.scrollTop =
            end === 'top'
              ? 0
              : end === 'bottom'
                ? n.scrollHeight
                : end === 'up'
                  ? before - page
                  : before + page;
          return n.scrollTop !== before;
        }, to)
        .catch(() => false);
    });
  }

  screenshot(fullPage = false): Promise<Uint8Array> {
    return this.#serial(async () => {
      const page = await this.page();
      return page.screenshot({ type: 'png', fullPage, timeout: 20_000 });
    });
  }

  waitFor(target: PageTarget, timeoutMs = 15_000): Promise<boolean> {
    return this.#serial(async () => {
      const page = await this.page();
      return locate(page, target)
        .waitFor({ state: 'visible', timeout: timeoutMs })
        .then(() => true)
        .catch(() => false);
    });
  }

  exists(target: PageTarget): Promise<boolean> {
    return this.#serial(async () => (await locate(await this.page(), target).count()) > 0);
  }

  texts(target: PageTarget, limit = 20, attribute?: string): Promise<string[]> {
    return this.#serial(async () => {
      const page = await this.page();
      const all = target.selector ? page.locator(target.selector) : locate(page, target);
      const texts = await (attribute
        ? all.evaluateAll(
            // Without the attribute, the full text, including what only screen readers get.
            (els, a) => els.map((e) => e.getAttribute(a) ?? e.textContent ?? ''),
            attribute,
          )
        : all.allInnerTexts()
      ).catch(() => [] as string[]);
      return texts
        .map((t) => t.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .slice(-limit);
    });
  }

  /** The working tab, opening the browser if needed. */
  async page(): Promise<Page> {
    if (this.#page && !this.#page.isClosed()) {
      if (this.options.mode !== 'windows' || (await pageAlive(this.#page))) return this.#page;
      this.options.logger.warn('Browser tab stopped responding; reconnecting');
      this.#context = null;
      this.#page = null;
    }
    const context = await this.#ensureContext();
    if (!this.#following.has(context)) {
      // A link or button that opens a new tab (checkouts often do) moves Friday along with it.
      this.#following.add(context);
      context.on('page', (opened) => {
        this.#page = opened;
        opened.on('close', () => {
          if (this.#page === opened) this.#page = null;
        });
      });
    }
    this.#page = context.pages().find((p) => !p.isClosed()) ?? (await context.newPage());
    return this.#page;
  }

  async close(): Promise<void> {
    const context = await this.#context?.catch(() => null);
    this.#context = null;
    this.#page = null;
    if (this.options.mode === 'local') await context?.close().catch(() => {});
    else
      await context
        ?.browser()
        ?.close()
        .catch(() => {});
  }

  /** One action at a time: tasks share the tab. */
  #serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.#queue.then(fn, fn);
    this.#queue = next.catch(() => {});
    return next;
  }

  #ensureContext(): Promise<BrowserContext> {
    if (!this.#context) {
      this.#context = (this.options.mode === 'windows' ? this.#windows() : this.#local()).catch(
        (error) => {
          this.#context = null;
          throw error;
        },
      );
    }
    return this.#context;
  }

  async #local(): Promise<BrowserContext> {
    const profileDir = localProfileDir(this.options.profileDir, this.options.tenantId);
    this.options.logger.info('Starting local browser', {
      profileDir,
      headless: this.options.headless,
      tenantId: this.options.tenantId ?? null,
    });
    const context = await chromium.launchPersistentContext(profileDir, {
      headless: this.options.headless,
      ...(this.options.executable ? { executablePath: this.options.executable } : {}),
      userAgent: DESKTOP_USER_AGENT,
      locale: 'en-US',
      viewport: { width: 1280, height: 900 },
      args: ['--disable-blink-features=AutomationControlled'],
    });
    context.on('close', () => {
      this.#context = null;
      this.#page = null;
    });
    return context;
  }

  async #windows(): Promise<BrowserContext> {
    const endpoint = `http://127.0.0.1:${this.options.port}`;
    if (!(await reachable(endpoint))) {
      const exe = this.options.executable ?? WINDOWS_BROWSERS.find((p) => existsSync(p));
      if (!exe || !existsSync(exe))
        throw new Error(`No browser found${exe ? ` at ${exe}` : ': install Google Chrome'}`);
      const profile = this.options.profileDir ?? (await windowsProfileDir(exe));
      // Already running (just busy, or wedged in a hung/background session)?
      const stuckPids = await fridayBrowserPids(profile, this.options.port);
      if (stuckPids.length > 0) {
        if (await waitReachable(endpoint, 6_000)) return this.#attach(endpoint);
        this.options.logger.warn(
          'Friday browser is unresponsive on CDP; restarting its processes',
          {
            port: this.options.port,
            pids: stuckPids,
          },
        );
        await stopWindowsPids(stuckPids);
        const remaining = await waitPidsGone(profile, this.options.port, 4_000);
        if (remaining.length > 0) {
          throw new Error(
            `Friday's browser (PID ${remaining.join(', ')}) is hung and could not be stopped automatically (it may be running in an elevated or background Windows session). End PID ${remaining[0]} in Task Manager (or run "Stop-Process -Id ${remaining.join(',')} -Force" as Administrator), then try again.`,
          );
        }
      }
      this.options.logger.info('Starting the browser', { exe, profile });
      spawn(
        exe,
        [
          `--remote-debugging-port=${this.options.port}`,
          `--user-data-dir=${profile}`,
          '--no-first-run',
          '--no-default-browser-check',
          '--disable-background-mode',
          '--disable-renderer-backgrounding',
          ...(this.options.headless ? ['--headless=new'] : []),
        ],
        { detached: true, stdio: 'ignore' },
      ).unref();
      if (!(await waitReachable(endpoint, 20_000)))
        throw new Error(`The browser didn't open its debugging port ${this.options.port}`);
    }
    return this.#attach(endpoint);
  }

  async #attach(endpoint: string): Promise<BrowserContext> {
    const browser = await chromium.connectOverCDP(endpoint);
    browser.on('disconnected', () => {
      this.#context = null;
      this.#page = null;
    });
    return browser.contexts()[0] ?? (await browser.newContext());
  }
}

async function pageAlive(page: Page, timeoutMs = 3_000): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      page.evaluate(() => true).catch(() => false),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function waitReachable(endpoint: string, ms: number): Promise<boolean> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (await reachable(endpoint)) return true;
    await new Promise((r) => setTimeout(r, 400));
  }
  return false;
}

/** Parses whitespace-separated positive integer PIDs from PowerShell output. */
export function parsePidList(output: string): number[] {
  const seen = new Set<number>();
  for (const token of output.split(/\s+/)) {
    if (!/^\d+$/.test(token)) continue;
    const pid = Number(token);
    if (Number.isSafeInteger(pid) && pid > 0) seen.add(pid);
  }
  return [...seen];
}

/**
 * PIDs of Friday's own Windows browser processes: those matching Friday's dedicated
 * --user-data-dir (plus their parent browser process, whose CommandLine can be hidden
 * across sessions) and any browser process holding Friday's CDP port.
 * Never matches the owner's personal browser profile.
 */
async function fridayBrowserPids(windowsDir: string, port: number): Promise<number[]> {
  const dir = windowsDir.replace(/'/g, "''");
  const script = [
    "$procs = @(Get-CimInstance Win32_Process -Filter \"name='chrome.exe' or name='msedge.exe'\")",
    '$byId = @{}; foreach ($p in $procs) { $byId[[int]$p.ProcessId] = $p }',
    '$ids = New-Object System.Collections.Generic.HashSet[int]',
    `foreach ($p in $procs) { if ($p.CommandLine -like '*--user-data-dir=${dir}*') { [void]$ids.Add([int]$p.ProcessId); $ppid = [int]$p.ParentProcessId; if ($byId.ContainsKey($ppid)) { [void]$ids.Add($ppid) } } }`,
    `try { foreach ($c in @(Get-NetTCPConnection -LocalPort ${port} -State Listen -ErrorAction SilentlyContinue)) { $opid = [int]$c.OwningProcess; if ($byId.ContainsKey($opid)) { [void]$ids.Add($opid) } } } catch {}`,
    '($ids | Sort-Object) -join " "',
  ].join('; ');
  try {
    const { stdout } = await run('powershell.exe', ['-NoProfile', '-Command', script], {
      timeout: 15_000,
    });
    return parsePidList(stdout);
  } catch {
    return [];
  }
}

async function stopWindowsPids(pids: readonly number[]): Promise<void> {
  if (pids.length === 0) return;
  const list = pids.join(',');
  const script = `foreach ($p in @(${list})) { try { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue } catch {} }`;
  await run('powershell.exe', ['-NoProfile', '-Command', script], { timeout: 10_000 }).catch(
    () => {},
  );
}

async function waitPidsGone(windowsDir: string, port: number, ms: number): Promise<number[]> {
  const deadline = Date.now() + ms;
  let remaining = await fridayBrowserPids(windowsDir, port);
  while (remaining.length > 0 && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 400));
    remaining = await fridayBrowserPids(windowsDir, port);
  }
  return remaining;
}

async function reachable(endpoint: string): Promise<boolean> {
  try {
    // A busy browser can take a few seconds to answer.
    const r = await fetch(`${endpoint}/json/version`, { signal: AbortSignal.timeout(5000) });
    return r.ok;
  } catch {
    return false;
  }
}

/** Friday's own profile, one per browser (Chrome and Edge can't share one). */
async function windowsProfileDir(exe: string): Promise<string> {
  const { stdout } = await run('cmd.exe', ['/c', 'echo %LOCALAPPDATA%'], { cwd: '/mnt/c' });
  return `${stdout.trim()}\\Friday\\${/msedge/i.test(exe) ? 'browser' : 'chrome'}`;
}

export function normalizeUrl(url: string): string {
  const u = url.trim();
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return u;
  return `https://${u}`;
}

/** Waits briefly for the page to calm down after an action. */
async function settle(page: Page): Promise<void> {
  await page.waitForLoadState('domcontentloaded', { timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(600);
}

/** Finds the target: a snapshot ref, a CSS selector, or the visible text or label. */
/** Frames whose elements the last snapshot labelled, by ref prefix ("f2e" → that iframe). */
const frameRefs = new WeakMap<Page, Map<string, Frame>>();
/** Each iframe keeps its prefix for as long as it lives, so its refs stay stable. */
const prefixes = new WeakMap<Frame, string>();
const prefixCount = new WeakMap<Page, number>();

function framePrefix(page: Page, frame: Frame): string {
  const known = prefixes.get(frame);
  if (known) return known;
  const n = (prefixCount.get(page) ?? 0) + 1;
  prefixCount.set(page, n);
  const prefix = `f${n}e`;
  prefixes.set(frame, prefix);
  return prefix;
}

export function locate(page: Page, target: PageTarget): Locator {
  if (target.ref) {
    const ref = target.ref.replace(/"/g, '');
    const prefix = /^f\d+e/.exec(ref)?.[0];
    const frame = (prefix && frameRefs.get(page)?.get(prefix)) || page.mainFrame();
    return frame.locator(`[data-friday-ref="${ref}"]`);
  }
  return within(page.mainFrame(), target);
}

function within(frame: Frame, target: PageTarget): Locator {
  if (target.selector) return frame.locator(target.selector).first();
  if (target.text) {
    const name = target.text;
    return (
      frame
        .getByRole('button', { name })
        .or(frame.getByRole('link', { name }))
        .or(frame.getByRole('textbox', { name }))
        .or(frame.getByLabel(name))
        .or(frame.getByPlaceholder(name))
        .or(frame.getByText(name))
        // Hidden text (icon labels like "document-PDF-icon") would otherwise match first.
        .filter({ visible: true })
        .first()
    );
  }
  throw new Error('Say what to act on: a ref from the page, or its visible text');
}

/** Like locate, but a label or text not on the page itself is also looked for inside its iframes. */
export async function find(page: Page, target: PageTarget): Promise<Locator> {
  const main = locate(page, target);
  if (target.ref || (await main.count()) > 0) return main;
  for (const frame of page.frames().slice(1)) {
    if (frame.isDetached()) continue;
    const inFrame = within(frame, target);
    if ((await inFrame.count().catch(() => 0)) > 0) return inFrame;
  }
  return main;
}

/** The page as Friday reads it: its text, and the things on it that can be clicked or typed in. */
export async function snapshotOf(page: Page): Promise<PageSnapshot> {
  const main = await read(page.mainFrame(), 'e', MAX_ELEMENTS);
  const elements = [...main.elements];
  const frames = frameRefs.get(page) ?? new Map<string, Frame>();
  const texts = [main.text];
  // Payment and login forms often sit in iframes; list their fields too, with their own refs.
  for (const [i, frame] of page.frames().slice(1).entries()) {
    if (elements.length >= MAX_ELEMENTS || i >= 12 || frame.isDetached()) continue;
    const prefix = framePrefix(page, frame);
    const inner = await read(frame, prefix, MAX_ELEMENTS - elements.length);
    if (inner.elements.length === 0) continue;
    frames.set(prefix, frame);
    elements.push(...inner.elements);
    // A form in an iframe (a checkout, say) often shows its own text: totals, errors.
    if (inner.text) texts.push(inner.text);
  }
  frameRefs.set(page, frames);
  return {
    url: page.url(),
    title: await page.title().catch(() => ''),
    text: withFrames(texts),
    elements,
  };
}

/** The page's text, keeping room for what its iframes show. */
function withFrames([main = '', ...frames]: string[]): string {
  const extra = frames.join('\n\n').slice(0, MAX_TEXT / 2);
  if (!extra) return main;
  return `${main.slice(0, MAX_TEXT - extra.length)}\n\n${extra}`;
}

async function read(
  frame: Frame,
  prefix: string,
  maxElements: number,
): Promise<{ text: string; elements: PageElement[] }> {
  return frame
    .evaluate(
      ({ maxText, maxElements, prefix }) => {
        const selector =
          'a[href], button, input:not([type=hidden]), textarea, select, [role=button], [role=link], [role=textbox], [role=checkbox], [role=tab], [role=menuitem], [role=option], [role=listitem][tabindex], [contenteditable=true], [contenteditable=""]';
        const visible = (el: Element) => {
          const r = el.getBoundingClientRect();
          if (r.width < 2 || r.height < 2) return false;
          const s = getComputedStyle(el);
          return s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0';
        };
        const roleOf = (el: Element) => {
          const explicit = el.getAttribute('role');
          if (explicit) return explicit;
          const tag = el.tagName.toLowerCase();
          if (tag === 'a') return 'link';
          if (tag === 'select') return 'combobox';
          if (tag === 'textarea' || el.getAttribute('contenteditable') !== null) return 'textbox';
          if (tag === 'input') {
            const t = (el as HTMLInputElement).type;
            if (t === 'checkbox' || t === 'radio') return t;
            if (t === 'submit' || t === 'button') return 'button';
            return 'textbox';
          }
          return tag;
        };
        const labelOf = (el: Element) => {
          const e = el as HTMLInputElement;
          const text =
            el.getAttribute('aria-label') ||
            el.getAttribute('title') ||
            (el as HTMLElement).textContent ||
            e.placeholder ||
            (e.labels?.[0]?.textContent ?? '') ||
            // Only buttons show their value: a typed password or card number must never leak.
            (e.type === 'submit' || e.type === 'button' ? e.value : '') ||
            el.getAttribute('name') ||
            '';
          return text.replace(/\s+/g, ' ').trim().slice(0, 80);
        };
        const elements: { ref: string; role: string; label: string }[] = [];
        // Refs stay the same across snapshots, so a ref read before typing still points at
        // the same button after the page re-renders around it.
        const numberOf = (ref: string | null) =>
          ref?.startsWith(prefix) ? Number(ref.slice(prefix.length)) || 0 : 0;
        let n = Math.max(
          0,
          ...Array.from(document.querySelectorAll('[data-friday-ref]')).map((el) =>
            numberOf(el.getAttribute('data-friday-ref')),
          ),
        );
        for (const el of Array.from(document.querySelectorAll(selector))) {
          if (elements.length >= maxElements) break;
          if (!visible(el)) continue;
          const label = labelOf(el);
          const role = roleOf(el);
          if (!label && role !== 'textbox') continue;
          const kept = el.getAttribute('data-friday-ref');
          const ref = kept?.startsWith(prefix) ? kept : `${prefix}${++n}`;
          el.setAttribute('data-friday-ref', ref);
          elements.push({ ref, role, label });
        }
        // biome-ignore lint/performance/useDomNodeTextContent: only the visible text, not scripts and styles
        const text = (document.body?.innerText ?? '').replace(/\n{3,}/g, '\n\n').trim();
        return { text: text.slice(0, maxText), elements };
      },
      { maxText: MAX_TEXT, maxElements, prefix },
    )
    .catch(() => ({ text: '', elements: [] as PageElement[] }));
}
