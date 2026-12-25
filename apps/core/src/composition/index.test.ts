import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../platform/config.js';
import {
  buildComposition,
  findPowershell,
  inferCliHarness,
  onPath,
  withWindowsPath,
} from './index.js';

function makeBinDir(...names: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'friday-cli-'));
  for (const name of names) {
    const file = join(dir, name);
    writeFileSync(file, '#!/bin/sh\n');
    chmodSync(file, 0o755);
  }
  return dir;
}

const claudeDir = makeBinDir('claude');
const codexDir = makeBinDir('codex');
const agyDir = makeBinDir('agy');
const fakeClaude = join(claudeDir, 'claude');
const fakeAgy = join(agyDir, 'agy');
const fakeCodex = join(codexDir, 'codex');

const config = loadConfig({ DATABASE_URL: 'postgresql://x@localhost/x', NODE_ENV: 'development' });
const HOST_TENANT = 'tenant-host-owner';
const llm = (env: NodeJS.ProcessEnv) => buildComposition(config, env).defaults?.llm?.[0];
const subagent = (env: NodeJS.ProcessEnv) =>
  buildComposition(config, { FRIDAY_HOST_TENANT_ID: HOST_TENANT, ...env }).tenantDefaults?.[
    HOST_TENANT
  ]?.subagent?.[0];

describe('LLM default', () => {
  it('prefers Antigravity CLI, then Codex CLI, then Claude Code CLI, then API key, then demo', () => {
    const allPaths = [agyDir, codexDir, claudeDir].join(delimiter);
    expect(llm({ PATH: allPaths, ANTHROPIC_API_KEY: 'sk-x' })?.adapterId).toBe('antigravity');
    expect(
      llm({ PATH: [codexDir, claudeDir].join(delimiter), ANTHROPIC_API_KEY: 'sk-x' })?.adapterId,
    ).toBe('codex');
    expect(llm({ PATH: claudeDir, ANTHROPIC_API_KEY: 'sk-x' })?.adapterId).toBe('claude-code');
    expect(llm({ PATH: '/nowhere', ANTHROPIC_API_KEY: 'sk-x' })?.adapterId).toBe('anthropic');
    expect(llm({ PATH: '/nowhere' })?.adapterId).toBe('demo');
  });

  it('respects FRIDAY__LLM__ADAPTER and resolves the matching CLI even off PATH', () => {
    const home = mkdtempSync(join(tmpdir(), 'friday-home-'));
    mkdirSync(join(home, '.local', 'bin'), { recursive: true });
    writeFileSync(join(home, '.local', 'bin', 'agy'), '#!/bin/sh\n', { mode: 0o755 });
    writeFileSync(join(home, '.local', 'bin', 'claude'), '#!/bin/sh\n', { mode: 0o755 });

    expect(
      llm({ PATH: '/nowhere', HOME: home, FRIDAY__LLM__ADAPTER: 'claude-code' }),
    ).toMatchObject({
      adapterId: 'claude-code',
      config: { command: join(home, '.local', 'bin', 'claude') },
    });
    expect(
      llm({ PATH: '/nowhere', HOME: home, FRIDAY__LLM__ADAPTER: 'antigravity' }),
    ).toMatchObject({
      adapterId: 'antigravity',
      config: { command: join(home, '.local', 'bin', 'agy') },
    });
    expect(
      llm({ PATH: agyDir, FRIDAY__LLM__ADAPTER: 'codex', FRIDAY__LLM__COMMAND: fakeCodex }),
    ).toMatchObject({
      adapterId: 'codex',
      config: { command: fakeCodex },
    });
    expect(llm({ PATH: agyDir, FRIDAY__LLM__ADAPTER: 'demo' })?.adapterId).toBe('demo');
  });

  it('infers the harness from FRIDAY__LLM__COMMAND when FRIDAY__LLM__ADAPTER is unset', () => {
    expect(llm({ PATH: '/nowhere', FRIDAY__LLM__COMMAND: fakeClaude })?.adapterId).toBe(
      'claude-code',
    );
    expect(llm({ PATH: '/nowhere', FRIDAY__LLM__COMMAND: fakeCodex })?.adapterId).toBe('codex');
    expect(llm({ PATH: '/nowhere', FRIDAY__LLM__COMMAND: fakeAgy })?.adapterId).toBe('antigravity');
    expect(inferCliHarness('C:\\Users\\me\\AppData\\Local\\agy\\bin\\agy.exe')).toBe('antigravity');
    expect(inferCliHarness('/usr/local/bin/codex')).toBe('codex');
    expect(inferCliHarness('/home/me/.local/bin/claude')).toBe('claude-code');
  });

  it('finds CLIs where their installers put them, even off PATH', () => {
    const home = mkdtempSync(join(tmpdir(), 'friday-home-'));
    mkdirSync(join(home, '.local', 'bin'), { recursive: true });
    writeFileSync(join(home, '.local', 'bin', 'claude'), '#!/bin/sh\n', { mode: 0o755 });
    expect(llm({ PATH: '/nowhere', HOME: home })?.adapterId).toBe('claude-code');
    writeFileSync(join(home, '.local', 'bin', 'agy'), '#!/bin/sh\n', { mode: 0o755 });
    expect(llm({ PATH: '/nowhere', HOME: home })?.adapterId).toBe('antigravity');
    expect(llm({ PATH: '/nowhere', HOME: '/nowhere' })?.adapterId).toBe('demo');
  });

  it('pairs the helper subagent with the chosen CLI harness', () => {
    const allPaths = [agyDir, codexDir, claudeDir].join(delimiter);
    expect(subagent({ PATH: allPaths })?.adapterId).toBe('antigravity');
    expect(subagent({ PATH: allPaths, FRIDAY__LLM__ADAPTER: 'codex' })?.adapterId).toBe('codex');
    expect(subagent({ PATH: allPaths, FRIDAY__LLM__ADAPTER: 'claude-code' })?.adapterId).toBe(
      'claude-code',
    );
    expect(
      subagent({
        PATH: allPaths,
        FRIDAY__LLM__ADAPTER: 'codex',
        FRIDAY__SUBAGENT__ADAPTER: 'antigravity',
      })?.adapterId,
    ).toBe('antigravity');
  });

  it('finds executables only', () => {
    expect(onPath('claude', { PATH: claudeDir })).toBe(true);
    expect(onPath('agy', { PATH: agyDir })).toBe(true);
    expect(onPath('nope', { PATH: claudeDir })).toBe(false);
  });

  it('isolates host desktop/terminal/subagent to FRIDAY_HOST_TENANT_ID and defaults all tenants to local headless browser', () => {
    const allPaths = [agyDir, codexDir, claudeDir].join(delimiter);
    const comp = buildComposition(config, {
      PATH: allPaths,
      FRIDAY_HOST_TENANT_ID: HOST_TENANT,
    });
    expect(comp.defaults.browser).toEqual([
      { adapterId: 'playwright', config: { mode: 'local', headless: true } },
    ]);
    expect(comp.defaults.desktop).toBeUndefined();
    expect(comp.defaults.terminal).toBeUndefined();
    expect(comp.defaults.subagent).toBeUndefined();
    expect(comp.tenantDefaults?.[HOST_TENANT]?.terminal?.[0]?.adapterId).toBe('local');
    expect(comp.tenantDefaults?.[HOST_TENANT]?.subagent?.[0]?.adapterId).toBe('antigravity');

    const noHost = buildComposition(config, { PATH: allPaths });
    expect(noHost.defaults.terminal).toBeUndefined();
    expect(noHost.defaults.desktop).toBeUndefined();
    expect(noHost.tenantDefaults).toBeUndefined();
  });
});

describe('PowerShell', () => {
  it('is found off PATH at its Windows location, so a bare service PATH keeps computer use on', () => {
    const ps = join(claudeDir, 'powershell.exe');
    writeFileSync(ps, '#!/bin/sh\n', { mode: 0o755 });
    expect(findPowershell({ PATH: claudeDir })).toBe('powershell.exe');
    expect(findPowershell({ PATH: '/usr/bin' }, ps)).toBe(ps);
    expect(findPowershell({ PATH: '/usr/bin' }, '/nowhere/powershell.exe')).toBe(null);
  });
});

describe('Windows PATH', () => {
  it("adds Windows' folders that exist and are missing, once", () => {
    expect(withWindowsPath('/usr/bin', [claudeDir, '/nowhere'])).toBe(
      `/usr/bin${delimiter}${claudeDir}`,
    );
    expect(withWindowsPath(`/usr/bin${delimiter}${claudeDir}`, [claudeDir])).toBe(
      `/usr/bin${delimiter}${claudeDir}`,
    );
    expect(withWindowsPath(undefined, ['/nowhere'])).toBe(undefined);
  });
});
