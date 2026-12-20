import { describe, expect, it } from 'vitest';
import { checkPin, hashKey, hashPin, newCode, newKey } from './keys.js';

describe('keys', () => {
  it('makes keys whose hash matches and codes of six digits', () => {
    const k = newKey();
    expect(k.token).toMatch(/^ck_[\w-]{43}$/);
    expect(hashKey(k.token)).toBe(k.hash);
    expect(newCode()).toMatch(/^\d{6}$/);
  });

  it('checks PINs', async () => {
    const h = await hashPin('482913');
    expect(await checkPin('482913', h)).toBe(true);
    expect(await checkPin('000000', h)).toBe(false);
    expect(await checkPin('482913', 'broken')).toBe(false);
  });
});
