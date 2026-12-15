import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadConfig } from '../platform/config.js';
import { buildComposition, findPowershell, onPath, withWindowsPath } from './index.js';

const dir = mkdtempSync(join(tmpdir(), 'friday-cli-'));
const fakeClaude = join(dir, 'claude');
writeFileSync(fakeClaude, '#!/bin/sh\n');
chmodSync(fakeClaude, 0o755);

const config = loadConfig({ DATABASE_URL: 'postgresql://x@localhost/x', NODE_ENV: 'development' });
const llm = (env: NodeJS.ProcessEnv) => buildComposition(config, env).defaults?.llm?.[0]?.adapterId;

describe('LLM default', () => {
  it('prefers the Claude Code CLI, then the API key, then the demo model', () => {
    expect(llm({ PATH: dir, ANTHROPIC_API_KEY: 'sk-x' })).toBe('claude-code');
    expect(llm({ PATH: '/nowhere', ANTHROPIC_API_KEY: 'sk-x' })).toBe('anthropic');
    expect(llm({ PATH: '/nowhere' })).toBe('demo');
    expect(llm({ PATH: '/nowhere', FRIDAY__LLM__COMMAND: fakeClaude })).toBe('claude-code');
  });

  it('finds the CLI where its installer puts it, even off PATH', () => {
    const home = mkdtempSync(join(tmpdir(), 'friday-home-'));
    mkdirSync(join(home, '.local', 'bin'), { recursive: true });
    writeFileSync(join(home, '.local', 'bin', 'claude'), '#!/bin/sh\n', { mode: 0o755 });
    expect(llm({ PATH: '/nowhere', HOME: home })).toBe('claude-code');
    expect(llm({ PATH: '/nowhere', HOME: '/nowhere' })).toBe('demo');
  });

  it('finds executables only', () => {
    expect(onPath('claude', { PATH: dir })).toBe(true);
    expect(onPath('nope', { PATH: dir })).toBe(false);
  });
});

describe('PowerShell', () => {
  it('is found off PATH at its Windows location, so a bare service PATH keeps computer use on', () => {
    const ps = join(dir, 'powershell.exe');
    writeFileSync(ps, '#!/bin/sh\n', { mode: 0o755 });
    expect(findPowershell({ PATH: dir })).toBe('powershell.exe');
    expect(findPowershell({ PATH: '/usr/bin' }, ps)).toBe(ps);
    expect(findPowershell({ PATH: '/usr/bin' }, '/nowhere/powershell.exe')).toBe(null);
  });
});

describe('Windows PATH', () => {
  it("adds Windows' folders that exist and are missing, once", () => {
    expect(withWindowsPath('/usr/bin', [dir, '/nowhere'])).toBe(`/usr/bin:${dir}`);
    expect(withWindowsPath(`/usr/bin:${dir}`, [dir])).toBe(`/usr/bin:${dir}`);
    expect(withWindowsPath(undefined, ['/nowhere'])).toBe(undefined);
  });
});
