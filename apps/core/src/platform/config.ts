import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

/** Process configuration. Adapter settings live in FRIDAY__<PORT>__* (see adapter-kit envConfigSource). */
export const AppConfig = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.string().min(1),
  /** Comma-separated origins allowed to call the API from a browser. */
  CORS_ORIGINS: z.string().default('http://localhost:5173'),
  /** Signs session tokens for email/password accounts. Required in production. */
  AUTH_SECRET: z.string().min(32).optional(),
  /** Days a session lasts; apps renew it on every open, so active people never sign in again. */
  AUTH_SESSION_DAYS: z.coerce.number().int().min(1).max(3650).default(365),
  /** Shared secret the voice-worker uses to open brain sessions. */
  BRAIN_SERVICE_TOKEN: z.string().min(16).optional(),
  /** Run the outbox poller and job workers in this process. Off in tests, which drive them by hand. */
  RUN_WORKERS: bool.default(true),
  /** Escalation ladder timing, in seconds (domain.md §6). */
  ESCALATION_PUSH_AFTER_S: z.coerce.number().int().min(0).default(0),
  ESCALATION_RING_AFTER_S: z.coerce.number().int().min(0).default(60),
  ESCALATION_NEXT_MEMBER_AFTER_S: z.coerce.number().int().min(0).default(600),
  /** Where chat pictures and files are kept. Defaults to ~/.friday/files. */
  FILES_DIR: z.string().min(1).optional(),
  APPROVAL_TTL_HOURS: z.coerce.number().positive().default(24),
  RING_TIMEOUT_S: z.coerce.number().int().min(5).default(30),
  /** Where this server is reachable from outside (e.g. https://api.example.com), for sign-in redirects. */
  PUBLIC_URL: z.string().url().optional(),
});
export type AppConfig = z.infer<typeof AppConfig>;

export const APP_CONFIG = Symbol('APP_CONFIG');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = AppConfig.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  }
  if (parsed.data.NODE_ENV === 'production' && !parsed.data.AUTH_SECRET) {
    throw new Error('Set AUTH_SECRET (32+ random characters) to sign sessions in production');
  }
  return parsed.data;
}
