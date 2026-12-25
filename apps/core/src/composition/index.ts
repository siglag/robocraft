import { accessSync, constants, accessSync as exists, statSync } from 'node:fs';
import { basename, delimiter, join } from 'node:path';
import { type BindingInput } from '@friday/adapter-kit';
import authDev from '@friday/plugin-auth-dev';
import browser from '@friday/plugin-browser';
import desktopWindows from '@friday/plugin-desktop-windows';
import gmail from '@friday/plugin-gmail';
import llmAnthropic from '@friday/plugin-llm-anthropic';
import llmAntigravity from '@friday/plugin-llm-antigravity';
import llmClaudeCode from '@friday/plugin-llm-claude-code';
import llmCodex from '@friday/plugin-llm-codex';
import llmDemo from '@friday/plugin-llm-demo';
import llmLivekit from '@friday/plugin-llm-livekit';
import mailSmtp from '@friday/plugin-mail-smtp';
import mediaLivekit from '@friday/plugin-media-livekit';
import openData from '@friday/plugin-open-data';
import pushFcm from '@friday/plugin-push-fcm';
import queuePgboss from '@friday/plugin-queue-pgboss';
import ringPush from '@friday/plugin-ring-push';
import supplierDemo from '@friday/plugin-supplier-demo';
import terminal from '@friday/plugin-terminal';
import { type Composition } from '../platform/adapters.js';
import { AppConfig } from '../platform/config.js';

export type CliHarnessId = 'antigravity' | 'codex' | 'claude-code';

const CLI_HARNESSES: readonly CliHarnessId[] = ['antigravity', 'codex', 'claude-code'];

function isCliHarness(id: string | undefined): id is CliHarnessId {
  return id === 'antigravity' || id === 'codex' || id === 'claude-code';
}

/**
 * The composition root: the only place in core that names plugins (Principle 3).
 * Defaults here are the lowest config layer; FRIDAY__<PORT>__* env vars and adapter_binding rows override them.
 */
export function buildComposition(
  config: AppConfig,
  env: NodeJS.ProcessEnv = process.env,
): Composition {
  const defaults: Record<string, BindingInput[]> = {
    queue: [{ adapterId: 'pg-boss', config: { connectionString: config.DATABASE_URL } }],
  };
  const tenantDefaults: Record<string, Record<string, BindingInput[]>> = {};
  const hostTenantId = env.FRIDAY_HOST_TENANT_ID?.trim() || null;
  // Purchase orders go out by real email. Without an SMTP server (FRIDAY__MAIL__ADAPTER=smtp and
  // FRIDAY__MAIL__HOST/USER/PASS) mail goes to an Ethereal test mailbox, where each sent message
  // has a public preview link. Tests keep the in-memory demo supplier.
  if (config.NODE_ENV === 'test') {
    defaults.supplier = [{ adapterId: 'demo' }];
  } else {
    defaults.mail = [{ adapterId: 'smtp' }];
    defaults.supplier = [{ adapterId: 'email' }];
  }
  if (config.NODE_ENV !== 'production') defaults.auth = [{ adapterId: 'dev' }];

  // The model harness (FRIDAY__LLM__ADAPTER picks one explicitly:
  // antigravity | codex | claude-code | anthropic | demo).
  // Without FRIDAY__LLM__ADAPTER, Friday prefers the installed CLI harnesses in order:
  // Antigravity CLI (`agy`), Codex CLI (`codex`), Claude Code CLI (`claude`), then the
  // Anthropic API when ANTHROPIC_API_KEY is set, and outside production the offline demo model.
  const selectedLlm = resolveDefaultLlm(config, env);
  if (selectedLlm) defaults.llm = [selectedLlm];

  // Browser & computer use:
  // Every tenant gets their own isolated headless Chromium profile (~/.friday/browsers/<tenantId>)
  // so tenants never share cookies, WhatsApp Web, Discord, or Gmail sessions.
  // Host-machine adapters (Windows desktop, host Chrome window, host terminal & subagent) are
  // scoped strictly to FRIDAY_HOST_TENANT_ID so other tenants cannot access the host PC.
  const hostBindings = (): Record<string, BindingInput[]> => {
    if (!hostTenantId) return {};
    let host = tenantDefaults[hostTenantId];
    if (!host) {
      host = {};
      tenantDefaults[hostTenantId] = host;
    }
    return host;
  };
  if (env.FRIDAY_COMPUTER_USE !== 'off' && config.NODE_ENV !== 'test') {
    defaults.browser = [{ adapterId: 'playwright', config: { mode: 'local', headless: true } }];
    const powershell = env.FRIDAY_POWERSHELL ?? findPowershell(env);
    if (hostTenantId && powershell && onPath(powershell, env)) {
      const host = hostBindings();
      host.desktop = [{ adapterId: 'windows', config: { powershell } }];
      if (onPath('ffmpeg', env)) host.speech = [{ adapterId: 'windows', config: { powershell } }];
      if (WINDOWS_BROWSERS.some(canRead))
        host.browser = [{ adapterId: 'playwright', config: { mode: 'windows' } }];
    }
  }
  // Host terminal & local subagent: scoped strictly to FRIDAY_HOST_TENANT_ID so remote/multi-tenant
  // users never get shell access on the host computer.
  if (env.FRIDAY_TERMINAL !== 'off' && config.NODE_ENV !== 'test' && hostTenantId) {
    const powershell = env.FRIDAY_POWERSHELL ?? findPowershell(env);
    const host = hostBindings();
    host.terminal = [
      {
        adapterId: 'local',
        config: powershell && onPath(powershell, env) ? { powershell } : {},
      },
    ];
    const subagent = resolveDefaultSubagent(selectedLlm, env);
    if (subagent) host.subagent = [subagent];
  }
  // Gmail through Google's Gmail MCP server, one sign-in per address (Settings → Mailboxes).
  // Needs an OAuth client from the owner's Google Cloud project; without it, mail goes through
  // Gmail in Friday's browser.
  if (env.GOOGLE_OAUTH_CLIENT_ID && env.GOOGLE_OAUTH_CLIENT_SECRET)
    defaults.gmail = [
      {
        adapterId: 'google',
        config: {
          clientId: env.GOOGLE_OAUTH_CLIENT_ID,
          clientSecret: env.GOOGLE_OAUTH_CLIENT_SECRET,
        },
      },
    ];
  // Calls over LiveKit (with the voice-worker running) when its keys and the brain token are set;
  // otherwise calls use the browser's own speech.
  if (env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET && env.BRAIN_SERVICE_TOKEN) {
    defaults.media = [
      {
        adapterId: 'livekit',
        config: {
          url: env.LIVEKIT_URL,
          apiKey: env.LIVEKIT_API_KEY,
          apiSecret: env.LIVEKIT_API_SECRET,
          agentName: env.FRIDAY_AGENT_NAME ?? 'friday',
        },
      },
    ];
  }
  // Optional low-latency LLM for live voice calls via LiveKit Inference. Opt-in via
  // FRIDAY__VOICE_LLM__ADAPTER=livekit (so voice stays on the main CLI harness by default and
  // never unexpectedly consumes LiveKit Inference gateway credits).
  if (
    config.NODE_ENV !== 'test' &&
    env.FRIDAY__VOICE_LLM__ADAPTER?.trim() === 'livekit' &&
    env.LIVEKIT_API_KEY &&
    env.LIVEKIT_API_SECRET
  ) {
    defaults['voice-llm'] = [
      {
        adapterId: 'livekit',
        config: {
          apiKey: env.LIVEKIT_API_KEY,
          apiSecret: env.LIVEKIT_API_SECRET,
          ...(env.FRIDAY__VOICE_LLM__MODEL ? { model: env.FRIDAY__VOICE_LLM__MODEL } : {}),
        },
      },
    ];
  }
  // Phones ring through push, so ringing is on whenever push is configured (FRIDAY__PUSH__*).
  if (env.FRIDAY__PUSH__ADAPTER) defaults.ring = [{ adapterId: 'push' }];

  return {
    plugins: [
      authDev,
      browser,
      desktopWindows,
      gmail,
      llmAnthropic,
      llmAntigravity,
      llmClaudeCode,
      llmCodex,
      llmDemo,
      llmLivekit,
      mailSmtp,
      mediaLivekit,
      openData,
      pushFcm,
      queuePgboss,
      ringPush,
      supplierDemo,
      terminal,
    ],
    defaults,
    ...(Object.keys(tenantDefaults).length > 0 ? { tenantDefaults } : {}),
    env,
  };
}

function resolveDefaultLlm(config: AppConfig, env: NodeJS.ProcessEnv): BindingInput | null {
  const requested = env.FRIDAY__LLM__ADAPTER?.trim();
  if (requested) {
    if (isCliHarness(requested)) {
      const command = env.FRIDAY__LLM__COMMAND ?? findCli(requested, env);
      return { adapterId: requested, ...(command ? { config: { command } } : {}) };
    }
    if (requested === 'anthropic') {
      return {
        adapterId: 'anthropic',
        ...(env.ANTHROPIC_API_KEY ? { config: { apiKey: env.ANTHROPIC_API_KEY } } : {}),
      };
    }
    return { adapterId: requested };
  }

  // FRIDAY__LLM__COMMAND without FRIDAY__LLM__ADAPTER: infer the harness from the binary name.
  if (env.FRIDAY__LLM__COMMAND && onPath(env.FRIDAY__LLM__COMMAND, env)) {
    const inferred = inferCliHarness(env.FRIDAY__LLM__COMMAND);
    return { adapterId: inferred, config: { command: env.FRIDAY__LLM__COMMAND } };
  }

  for (const id of CLI_HARNESSES) {
    const command = findCli(id, env);
    if (command) return { adapterId: id, config: { command } };
  }
  if (env.ANTHROPIC_API_KEY) {
    return { adapterId: 'anthropic', config: { apiKey: env.ANTHROPIC_API_KEY } };
  }
  if (config.NODE_ENV !== 'production') {
    // No CLI or key: the offline demo model, so the app still works end to end.
    return { adapterId: 'demo' };
  }
  return null;
}

function resolveDefaultSubagent(
  selectedLlm: BindingInput | null,
  env: NodeJS.ProcessEnv,
): BindingInput | null {
  const requested = env.FRIDAY__SUBAGENT__ADAPTER?.trim();
  if (requested) {
    if (isCliHarness(requested)) {
      const command = env.FRIDAY__SUBAGENT__COMMAND ?? findCli(requested, env);
      return { adapterId: requested, ...(command ? { config: { command } } : {}) };
    }
    return { adapterId: requested };
  }
  if (selectedLlm && isCliHarness(selectedLlm.adapterId)) {
    const command =
      (selectedLlm.config as { command?: string } | undefined)?.command ??
      findCli(selectedLlm.adapterId, env);
    if (command && onPath(command, env)) {
      return { adapterId: selectedLlm.adapterId, config: { command } };
    }
  }
  for (const id of CLI_HARNESSES) {
    const command = findCli(id, env);
    if (command) return { adapterId: id, config: { command } };
  }
  return null;
}

/** Guesses the CLI harness from an explicit command path when FRIDAY__LLM__ADAPTER is unset. */
export function inferCliHarness(command: string): CliHarnessId {
  const name = basename(command)
    .toLowerCase()
    .replace(/\.(exe|cmd|bat)$/i, '');
  if (name.includes('claude')) return 'claude-code';
  if (name.includes('codex')) return 'codex';
  return 'antigravity';
}

export function findCli(id: CliHarnessId, env: NodeJS.ProcessEnv): string | null {
  if (id === 'antigravity') return findAntigravity(env);
  if (id === 'codex') return findCodex(env);
  return findClaude(env);
}

const WINDOWS_BROWSERS = [
  '/mnt/c/Program Files/Google/Chrome/Application/chrome.exe',
  '/mnt/c/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  '/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
];

function canRead(file: string): boolean {
  try {
    exists(file);
    return true;
  } catch {
    return false;
  }
}

/**
 * The Antigravity CLI (`agy` / `agy.exe`): on PATH, or where its installers put it
 * (`~/.local/bin/agy`, `%LOCALAPPDATA%\agy\bin\agy.exe`).
 */
export function findAntigravity(env: NodeJS.ProcessEnv): string | null {
  for (const name of ['agy', 'agy.exe']) {
    if (onPath(name, env)) return name;
  }
  const home = env.HOME ?? env.USERPROFILE;
  const localAppData = env.LOCALAPPDATA ?? (home ? join(home, 'AppData', 'Local') : undefined);
  const candidates = [
    ...(home ? [join(home, '.local', 'bin', 'agy'), join(home, '.agy', 'bin', 'agy')] : []),
    ...(localAppData ? [join(localAppData, 'agy', 'bin', 'agy.exe')] : []),
  ];
  return candidates.find((file) => onPath(file, env)) ?? null;
}

/** The OpenAI Codex CLI (`codex`): on PATH, or in common user bin folders. */
export function findCodex(env: NodeJS.ProcessEnv): string | null {
  for (const name of ['codex', 'codex.exe', 'codex.cmd']) {
    if (onPath(name, env)) return name;
  }
  const home = env.HOME ?? env.USERPROFILE;
  if (!home) return null;
  return (
    [join(home, '.local', 'bin', 'codex'), join(home, '.npm-global', 'bin', 'codex')].find((file) =>
      onPath(file, env),
    ) ?? null
  );
}

/**
 * The Claude Code CLI: on PATH, or where its installers put it (~/.local/bin, ~/.claude/local),
 * which a shell started without the user's profile (an IDE, a service, turbo) may not have on PATH.
 */
export function findClaude(env: NodeJS.ProcessEnv): string | null {
  for (const name of ['claude', 'claude.exe']) {
    if (onPath(name, env)) return name;
  }
  const home = env.HOME ?? env.USERPROFILE;
  if (!home) return null;
  return (
    [
      join(home, '.local', 'bin', 'claude'),
      join(home, '.local', 'bin', 'claude.exe'),
      join(home, '.claude', 'local', 'claude'),
    ].find((file) => onPath(file, env)) ?? null
  );
}

/** Windows' own program folders, as WSL sees them. */
export const WINDOWS_SYSTEM_DIRS = [
  '/mnt/c/Windows/System32',
  '/mnt/c/Windows',
  '/mnt/c/Windows/System32/WindowsPowerShell/v1.0',
];

/**
 * PATH with Windows' program folders added when this is WSL and they're missing, as under a
 * systemd service. Plugins run cmd.exe and powershell.exe by name; without these they fail.
 */
export function withWindowsPath(
  path: string | undefined,
  dirs: readonly string[] = WINDOWS_SYSTEM_DIRS,
): string | undefined {
  const parts = (path ?? '').split(delimiter).filter(Boolean);
  const have = new Set(parts.map((p) => p.replace(/\/+$/, '').toLowerCase()));
  const missing = dirs.filter((d) => !have.has(d.toLowerCase()) && canRead(d));
  return missing.length ? [...parts, ...missing].join(delimiter) : path;
}

/** Where Windows keeps PowerShell, as WSL sees it. */
export const WINDOWS_POWERSHELL = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';

/**
 * PowerShell on PATH, or at its fixed Windows location: a service started with a bare PATH
 * (systemd, an IDE) doesn't have the Windows folders on it, and computer use would quietly turn off.
 */
export function findPowershell(
  env: NodeJS.ProcessEnv,
  fallback = WINDOWS_POWERSHELL,
): string | null {
  if (onPath('powershell.exe', env)) return 'powershell.exe';
  return onPath(fallback, env) ? fallback : null;
}

const WINDOWS_EXTS = ['.exe', '.cmd', '.bat'];

function isExecutableFile(file: string): boolean {
  try {
    if (!statSync(file).isFile()) return false;
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** True when `command` is an executable path, or found on PATH. */
export function onPath(command: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const isPath = command.includes('/') || command.includes('\\');
  const dirs = isPath ? [''] : (env.PATH ?? env.Path ?? '').split(delimiter).filter(Boolean);
  const exts =
    process.platform === 'win32' && !/\.[a-z0-9]+$/i.test(command) ? ['', ...WINDOWS_EXTS] : [''];
  for (const dir of dirs) {
    const base = isPath ? command : join(dir, command);
    for (const ext of exts) {
      if (isExecutableFile(`${base}${ext}`)) return true;
    }
  }
  return false;
}
