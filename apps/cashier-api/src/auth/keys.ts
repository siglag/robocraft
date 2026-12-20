import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

/** A new API key: `ck_` and 32 random bytes. Only its hash is stored. */
export function newKey(): { token: string; hash: string; prefix: string } {
  const token = `ck_${randomBytes(32).toString('base64url')}`;
  return { token, hash: hashKey(token), prefix: token.slice(0, 7) };
}

export const hashKey = (token: string) => createHash('sha256').update(token).digest('hex');

/** A six-digit pairing code, shown as "482 913". */
export function newCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export async function hashPin(pin: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scryptAsync(pin, salt, 32);
  return `${salt.toString('base64url')}.${key.toString('base64url')}`;
}

export async function checkPin(pin: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split('.');
  if (!salt || !key) return false;
  const want = Buffer.from(key, 'base64url');
  const got = await scryptAsync(pin, Buffer.from(salt, 'base64url'), want.length);
  return timingSafeEqual(want, got);
}
