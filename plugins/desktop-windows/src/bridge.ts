import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { UIA_SCRIPT } from './uia.ps1.js';

const run = promisify(execFile);

/**
 * Desktop control from a background session.
 *
 * When WSL starts at boot (so Friday keeps running with nobody at the PC), every Windows program it
 * launches lands in session 0: a session with no desktop, where UI Automation sees no windows and
 * opened apps stay invisible. The bridge is a scheduled task that runs as the signed-in user, in
 * their own session: Friday drops a request file, starts the task, and reads the answer file.
 */

const TASK = '\\Friday\\DesktopBridge';

/** Runs every waiting request; started by the scheduled task, hidden, in the user's session. */
export const BRIDGE_SCRIPT = `
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
foreach ($f in Get-ChildItem -LiteralPath $dir -Filter *.req) {
  $work = [IO.Path]::ChangeExtension($f.FullName, 'work')
  try { [IO.File]::Move($f.FullName, $work) } catch { continue }
  $env:FRIDAY_REQ = ([IO.File]::ReadAllText($work)).Trim()
  $out = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File (Join-Path $dir 'uia.ps1') 2>&1 | Out-String
  $tmp = [IO.Path]::ChangeExtension($f.FullName, 'part')
  [IO.File]::WriteAllText($tmp, $out, (New-Object Text.UTF8Encoding $false))
  Move-Item -LiteralPath $tmp -Destination ([IO.Path]::ChangeExtension($f.FullName, 'out')) -Force
  Remove-Item -LiteralPath $work -ErrorAction SilentlyContinue
}
`;

/** Starts the bridge with no window at all (powershell's own -WindowStyle Hidden still flashes). */
export const launcher = (winDir: string) =>
  `CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File ""${winDir}\\bridge.ps1""", 0, False\r\n`;

const registerScript = (winDir: string) => String.raw`
$ErrorActionPreference = 'Stop'
$user = "$env:USERDOMAIN\$env:USERNAME"
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument ('"' + '${winDir}\bridge.vbs' + '"')
$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
$settings = New-ScheduledTaskSettingsSet -MultipleInstances Parallel -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
Register-ScheduledTask -TaskPath '\Friday\' -TaskName 'DesktopBridge' -Action $action -Principal $principal -Settings $settings -Description 'Lets Friday see and use windows on this desktop.' -Force | Out-Null
'ok'
`;

const encoded = (script: string) => Buffer.from(script, 'utf16le').toString('base64');
const BOM = '﻿';

export class DesktopBridge {
  #ready: Promise<{ dir: string }> | null = null;

  constructor(
    private readonly powershell: string,
    private readonly timeoutMs = 60_000,
  ) {}

  /** Writes the scripts and (re)registers the task, once per process. */
  #setup(): Promise<{ dir: string }> {
    this.#ready ??= (async () => {
      const { stdout } = await run('cmd.exe', ['/c', 'echo %LOCALAPPDATA%'], { cwd: '/mnt/c' });
      const winDir = `${stdout.trim()}\\Friday\\bridge`;
      const dir = (await run('wslpath', ['-u', winDir])).stdout.trim();
      await mkdir(dir, { recursive: true });
      // PowerShell 5 reads a script without a BOM as the ANSI code page.
      await writeFile(join(dir, 'uia.ps1'), BOM + UIA_SCRIPT);
      await writeFile(join(dir, 'bridge.ps1'), BOM + BRIDGE_SCRIPT);
      await writeFile(join(dir, 'bridge.vbs'), launcher(winDir));
      const reg = await run(
        this.powershell,
        ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded(registerScript(winDir))],
        { cwd: '/mnt/c', timeout: 60_000, windowsHide: true },
      );
      if (!reg.stdout.includes('ok'))
        throw new Error(`Couldn't set up desktop control: ${reg.stderr || reg.stdout}`);
      return { dir };
    })();
    this.#ready.catch(() => {
      this.#ready = null; // try again next time
    });
    return this.#ready;
  }

  /** One UI Automation request, run in the signed-in user's session. Returns uia.ps1's stdout. */
  async request(request: Record<string, unknown>): Promise<string> {
    const { dir } = await this.#setup();
    const id = randomUUID();
    const req = join(dir, `${id}.req`);
    const out = join(dir, `${id}.out`);
    const body = Buffer.from(JSON.stringify(request), 'utf8').toString('base64');
    await writeFile(join(dir, `${id}.new`), body);
    await rename(join(dir, `${id}.new`), req);
    await run('schtasks.exe', ['/Run', '/TN', TASK], { cwd: '/mnt/c', windowsHide: true });

    const deadline = Date.now() + this.timeoutMs;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 150));
      try {
        const text = await readFile(out, 'utf8');
        await rm(out, { force: true });
        return text;
      } catch {
        // not there yet
      }
    }
    const claimed = await rm(req).then(
      () => false,
      () => true,
    );
    throw new Error(
      claimed
        ? 'Desktop control took too long and was stopped.'
        : "Desktop control couldn't reach the Windows desktop: nobody seems to be signed in to Windows on this PC.",
    );
  }
}

/** The Windows session this process's Windows programs run in; 0 is the desktop-less one. */
export async function windowsSession(powershell: string): Promise<number | null> {
  try {
    const { stdout } = await run(
      powershell,
      ['-NoProfile', '-NonInteractive', '-Command', '(Get-Process -Id $PID).SessionId'],
      { cwd: process.platform === 'win32' ? undefined : '/mnt/c', timeout: 30_000 },
    );
    const n = Number.parseInt(stdout.trim(), 10);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}
