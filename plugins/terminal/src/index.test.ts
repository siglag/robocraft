import { describe, expect, it } from 'vitest';
import {
  ClaudeCodeHelper,
  clip,
  LocalTerminal,
  parseResult,
  type Spawner,
  type SpawnRequest,
  subagentConfig,
  terminalConfig,
  wslPath,
} from './index.js';

const signal = new AbortController().signal;

describe('clip', () => {
  it('keeps short text whole and cuts the middle of long text', () => {
    expect(clip('short', 10)).toBe('short');
    const out = clip(`${'a'.repeat(50)}${'b'.repeat(50)}`, 20);
    expect(out.startsWith('aaaaaaaa')).toBe(true);
    expect(out.endsWith('bbbbbbbbbbbb')).toBe(true);
    expect(out).toContain('80 characters cut');
  });
});

describe('wslPath', () => {
  it('maps Windows drive paths and leaves others alone', () => {
    expect(wslPath('C:\\Users\\me\\Desktop')).toBe('/mnt/c/Users/me/Desktop');
    expect(wslPath('d:/work')).toBe('/mnt/d/work');
    expect(wslPath('/home/me')).toBe('/home/me');
  });
});

describe('LocalTerminal', () => {
  it('offers only the shells it was given', () => {
    const t = new LocalTerminal(terminalConfig.parse({ bash: '/bin/bash', powershell: '' }));
    expect(t.shells).toEqual(['bash']);
  });

  it('refuses a shell it does not have', async () => {
    const t = new LocalTerminal(terminalConfig.parse({ bash: '/bin/bash', powershell: '' }));
    await expect(t.run('dir', { shell: 'powershell', timeoutMs: 1000, signal })).rejects.toThrow(
      /No "powershell" shell/,
    );
  });

  it('sends PowerShell the command encoded, with the folder set inside the script', async () => {
    let seen: SpawnRequest | undefined;
    const fake: Spawner = async (req) => {
      seen = req;
      return { exitCode: 0, stdout: 'ok', stderr: '', timedOut: false, durationMs: 1 };
    };
    const t = new LocalTerminal(
      terminalConfig.parse({ bash: '', powershell: 'powershell.exe' }),
      fake,
    );
    await t.run('Get-Date', { cwd: "C:\\it's here", timeoutMs: 1000, signal });
    const encoded = seen?.args.at(-1) ?? '';
    const script = Buffer.from(encoded, 'base64').toString('utf16le');
    expect(script).toContain("Set-Location -LiteralPath 'C:\\it''s here'");
    expect(script.trim().endsWith('Get-Date')).toBe(true);
  });

  it.runIf(process.platform !== 'win32')('runs bash and reports output and exit code', async () => {
    const t = new LocalTerminal(terminalConfig.parse({ bash: '/bin/bash', powershell: '' }));
    const r = await t.run('echo hi; echo oops >&2; exit 3', { timeoutMs: 10_000, signal });
    expect(r).toMatchObject({ exitCode: 3, stdout: 'hi\n', stderr: 'oops\n', timedOut: false });
  });

  it.runIf(process.platform !== 'win32')('stops a command that runs too long', async () => {
    const t = new LocalTerminal(terminalConfig.parse({ bash: '/bin/bash', powershell: '' }));
    const r = await t.run('echo start; sleep 30', { timeoutMs: 300, signal });
    expect(r.timedOut).toBe(true);
    expect(r.exitCode).toBeNull();
    expect(r.stdout).toBe('start\n');
  });
});

describe('ClaudeCodeHelper', () => {
  const done = JSON.stringify({
    type: 'result',
    subtype: 'success',
    is_error: false,
    result: 'Made the report at /tmp/report.md',
    session_id: 'abc-123',
    num_turns: 4,
  });

  it('runs the CLI with its tools on, without approvals, and the task on stdin', async () => {
    let seen: SpawnRequest | undefined;
    const fake: Spawner = async (req) => {
      seen = req;
      return { exitCode: 0, stdout: done, stderr: '', timedOut: false, durationMs: 5 };
    };
    const helper = new ClaudeCodeHelper(subagentConfig.parse({ command: 'claude' }), fake);
    const r = await helper.run('Write a report', {
      sessionId: 'abc-123',
      timeoutMs: 60_000,
      signal,
    });
    expect(r).toEqual({
      ok: true,
      result: 'Made the report at /tmp/report.md',
      sessionId: 'abc-123',
      turns: 4,
    });
    expect(seen?.stdin).toBe('Write a report');
    expect(seen?.args).toContain('--dangerously-skip-permissions');
    expect(seen?.args).not.toContain('--tools');
    expect(seen?.args.slice(seen.args.indexOf('--resume'))).toEqual(['--resume', 'abc-123']);
    expect(seen?.env?.ANTHROPIC_API_KEY).toBeUndefined();
  });

  it('says so when the CLI gives no result', async () => {
    const fake: Spawner = async () => ({
      exitCode: 1,
      stdout: '',
      stderr: 'Not logged in',
      timedOut: false,
      durationMs: 5,
    });
    const helper = new ClaudeCodeHelper(subagentConfig.parse({}), fake);
    await expect(helper.run('x', { timeoutMs: 1000, signal })).rejects.toThrow(/Not logged in/);
  });

  it('finds the result line after other output', () => {
    expect(parseResult(`warming up\n${done}\n`)?.session_id).toBe('abc-123');
    expect(parseResult('nothing useful')).toBeNull();
  });
});

describe('ClaudeCodeHelper.research', () => {
  it('gives the CLI the web and nothing else', () => {
    const args = new ClaudeCodeHelper(subagentConfig.parse({})).researchArgs();
    expect(args[args.indexOf('--tools') + 1]).toBe('WebSearch,WebFetch');
    expect(args).not.toContain('--dangerously-skip-permissions');
  });

  it('returns the answer, or fails when the CLI reports an error', async () => {
    const answer =
      (result: string, is_error: boolean): Spawner =>
      async () => ({
        exitCode: 0,
        stdout: JSON.stringify({ type: 'result', is_error, result }),
        stderr: '',
        timedOut: false,
        durationMs: 1,
      });
    const ok = new ClaudeCodeHelper(subagentConfig.parse({}), answer('Three agencies…', false));
    await expect(ok.research('q', { timeoutMs: 1000, signal })).resolves.toBe('Three agencies…');
    const bad = new ClaudeCodeHelper(subagentConfig.parse({}), answer('rate limited', true));
    await expect(bad.research('q', { timeoutMs: 1000, signal })).rejects.toThrow(/rate limited/);
  });
});
