import { accessSync, constants, accessSync as exists } from 'node:fs';
import { delimiter, join } from 'node:path';
import { type BindingInput } from '@friday/adapter-kit';
import authDev from '@friday/plugin-auth-dev';
import browser from '@friday/plugin-browser';
import desktopWindows from '@friday/plugin-desktop-windows';
import gmail from '@friday/plugin-gmail';
import llmAnthropic from '@friday/plugin-llm-anthropic';
import llmClaudeCode from '@friday/plugin-llm-claude-code';
import llmDemo from '@friday/plugin-llm-demo';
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
  // The model, in order of preference (FRIDAY__LLM__ADAPTER picks one explicitly):
  // the Claude Code CLI with its own login, the API with a key, then the offline demo model.
  const claudeCli = env.FRIDAY__LLM__COMMAND ?? findClaude(env);
  if (claudeCli && onPath(claudeCli, env)) {
    defaults.llm = [{ adapterId: 'claude-code', config: { command: claudeCli } }];
  } else if (env.ANTHROPIC_API_KEY) {
    defaults.llm = [{ adapterId: 'anthropic', config: { apiKey: env.ANTHROPIC_API_KEY } }];
  } else if (config.NODE_ENV !== 'production') {
    // No key: the offline demo model, so the app still works end to end.
    defaults.llm = [{ adapterId: 'demo' }];
  }
  // Computer use: on Windows (or WSL), Friday drives Chrome (or Edge) and the desktop by default.
  // FRIDAY_COMPUTER_USE=off turns it off; FRIDAY__BROWSER__* and FRIDAY__DESKTOP__* override it.
  if (env.FRIDAY_COMPUTER_USE !== 'off' && config.NODE_ENV !== 'test') {
    const powershell = env.FRIDAY_POWERSHELL ?? findPowershell(env);
    if (powershell && onPath(powershell, env)) {
      defaults.desktop = [{ adapterId: 'windows', config: { powershell } }];
      if (onPath('ffmpeg', env))
        defaults.speech = [{ adapterId: 'windows', config: { powershell } }];
      if (WINDOWS_BROWSERS.some(canRead))
        defaults.browser = [{ adapterId: 'playwright', config: { mode: 'windows' } }];
    }
  }
  // The owner's own computer: a terminal (bash, plus PowerShell on Windows or WSL) and a Claude
  // Code helper agent, offered only in tasks the owner started. FRIDAY_TERMINAL=off turns both off.
  if (env.FRIDAY_TERMINAL !== 'off' && config.NODE_ENV !== 'test') {
    const powershell = env.FRIDAY_POWERSHELL ?? findPowershell(env);
    defaults.terminal = [
      {
        adapterId: 'local',
        config: powershell && onPath(powershell, env) ? { powershell } : {},
      },
    ];
    if (claudeCli && onPath(claudeCli, env))
      defaults.subagent = [{ adapterId: 'claude-code', config: { command: claudeCli } }];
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
  // Phones ring through push, so ringing is on whenever push is configured (FRIDAY__PUSH__*).
  if (env.FRIDAY__PUSH__ADAPTER) defaults.ring = [{ adapterId: 'push' }];

  return {
    plugins: [
      authDev,
      browser,
      desktopWindows,
      gmail,
      llmAnthropic,
      llmClaudeCode,
      llmDemo,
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
    env,
  };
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
 * The Claude Code CLI: on PATH, or where its installers put it (~/.local/bin, ~/.claude/local),
 * which a shell started without the user's profile (an IDE, a service, turbo) may not have on PATH.
 */
export function findClaude(env: NodeJS.ProcessEnv): string | null {
  if (onPath('claude', env)) return 'claude';
  const home = env.HOME ?? env.USERPROFILE;
  if (!home) return null;
  return (
    [join(home, '.local', 'bin', 'claude'), join(home, '.claude', 'local', 'claude')].find((file) =>
      onPath(file, env),
    ) ?? null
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

/** True when `command` is an executable path, or found on PATH. */
export function onPath(command: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const candidates = command.includes('/')
    ? [command]
    : (env.PATH ?? '')
        .split(delimiter)
        .filter(Boolean)
        .map((dir) => join(dir, command));
  return candidates.some((file) => {
    try {
      accessSync(file, constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}
