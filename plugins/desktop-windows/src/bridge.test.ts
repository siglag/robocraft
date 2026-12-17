import { describe, expect, it } from 'vitest';
import { BRIDGE_SCRIPT, launcher } from './bridge.js';
import { parseUia } from './index.js';

describe('desktop bridge', () => {
  it('launches the bridge script hidden, quoted for paths with spaces', () => {
    const vbs = launcher('C:\\Users\\A B\\AppData\\Local\\Friday\\bridge');
    expect(vbs).toContain('-File ""C:\\Users\\A B\\AppData\\Local\\Friday\\bridge\\bridge.ps1""');
    expect(vbs.trim().endsWith(', 0, False')).toBe(true);
  });

  it('claims each request before running it, so two runs never share one', () => {
    expect(BRIDGE_SCRIPT).toContain('[IO.File]::Move($f.FullName, $work)');
    expect(BRIDGE_SCRIPT.indexOf('Move($f.FullName')).toBeLessThan(
      BRIDGE_SCRIPT.indexOf('uia.ps1'),
    );
  });
});

describe('parseUia', () => {
  it('reads the last JSON line and turns { error } into an error', () => {
    expect(parseUia<{ ok: boolean }>('noise\r\n{"ok":true}\r\n')).toEqual({ ok: true });
    expect(() => parseUia('{"error":"No open window matches \'x\'"}')).toThrow(/No open window/);
    expect(() => parseUia('')).toThrow(/no output/);
  });
});
