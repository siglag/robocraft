import { z } from 'zod';

export const Config = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3100),
  DATABASE_URL: z.string().min(1),
  /** Where the API is reachable from outside (the skill and pairing screen show it). */
  PUBLIC_URL: z.url().default('http://localhost:3100'),
  /** The shop's time zone: days and months are counted in it. */
  TIMEZONE: z.string().default('Asia/Amman'),
  /** The owner PIN on first start; after that it lives (hashed) in the database. */
  OWNER_PIN: z
    .string()
    .regex(/^\d{4,8}$/, 'OWNER_PIN is 4 to 8 digits')
    .default('000000'),
});
export type Config = z.infer<typeof Config>;
export const CONFIG = Symbol('CONFIG');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = Config.safeParse(env);
  if (!parsed.success) throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  return parsed.data;
}
