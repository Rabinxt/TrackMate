import { existsSync } from 'node:fs';
import { z } from 'zod';

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1');

const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: int(1, 65535).default(5000),
    APP_ORIGIN: z.url().optional(),
    /** Spec name for APP_ORIGIN; accepted as an alias. */
    CLIENT_URL: z.url().optional(),
    MONGODB_URI: z
      .string()
      .regex(/^mongodb(\+srv)?:\/\//, 'MONGODB_URI must start with mongodb:// or mongodb+srv://'),
    SESSION_TTL_DAYS: int(1, 365).default(30),
    /** Proxy hops in front of the app. Defaults to 1 in production (Render), 0 otherwise. */
    TRUST_PROXY: int(0, 5).optional(),
    AI_PROVIDER: z.enum(['gemini', 'fake']).default('fake'),
    GEMINI_API_KEY: z.string().min(1).optional(),
    GEMINI_MODEL: z.string().min(1).optional(),
    GEMINI_MODEL_LIGHT: z.string().min(1).optional(),
    AI_TIMEOUT_MS: int(1000, 120_000).default(45_000),
    AI_QUOTA_GENERATIONS: int(0, 1000).default(10),
    AI_QUOTA_REQUESTS: int(0, 10_000).default(60),
    /** Fixture folder for AI_PROVIDER=fake (defaults to the current recorded prompt set). */
    AI_FIXTURES_DIR: z.string().min(1).optional(),
    /** `console` prints mail (development only); `disabled` turns password reset off (B1 pending). */
    MAIL_TRANSPORT: z.enum(['console', 'smtp', 'disabled']).default('console'),
    /** SMTP (MAIL_TRANSPORT=smtp): any provider's SMTP relay. */
    SMTP_HOST: z.string().min(1).optional(),
    SMTP_PORT: int(1, 65535).default(587),
    SMTP_USER: z.string().min(1).optional(),
    SMTP_PASS: z.string().min(1).optional(),
    /** Sender, e.g. "TrackMate <no-reply@your-domain>" (the domain must be verified with the provider). */
    MAIL_FROM: z.string().min(3).optional(),
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    /** Serve client/dist from Express (single-service deploy, Q1). Defaults to true in production. */
    SERVE_CLIENT: bool.optional(),
  })
  .superRefine((env, ctx) => {
    if (env.AI_PROVIDER === 'gemini') {
      for (const key of ['GEMINI_API_KEY', 'GEMINI_MODEL'] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} is required when AI_PROVIDER=gemini`,
          });
        }
      }
    }
    if (env.MAIL_TRANSPORT === 'smtp') {
      for (const key of ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM'] as const) {
        if (!env[key]) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} is required when MAIL_TRANSPORT=smtp`,
          });
        }
      }
    }
    // Console mail would print password-reset links into production logs (blocker B1).
    if (env.NODE_ENV === 'production' && env.MAIL_TRANSPORT === 'console') {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_TRANSPORT'],
        message:
          'MAIL_TRANSPORT=console is for development only (it would log reset links); use disabled until an email provider is set up',
      });
    }
    if (env.NODE_ENV === 'production' && !(env.APP_ORIGIN ?? env.CLIENT_URL)) {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_ORIGIN'],
        message: 'APP_ORIGIN is required in production',
      });
    }
  })
  .transform(({ CLIENT_URL, APP_ORIGIN, SERVE_CLIENT, TRUST_PROXY, ...rest }) => ({
    ...rest,
    TRUST_PROXY: TRUST_PROXY ?? (rest.NODE_ENV === 'production' ? 1 : 0),
    APP_ORIGIN: APP_ORIGIN ?? CLIENT_URL ?? 'http://localhost:5173',
    SERVE_CLIENT: SERVE_CLIENT ?? rest.NODE_ENV === 'production',
  }));

export type Env = z.infer<typeof EnvSchema>;

export class EnvError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Invalid environment configuration:\n  - ${issues.join('\n  - ')}`);
    this.name = 'EnvError';
  }
}

/** Validates an environment object. Never echoes secret values back. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  // Treat empty strings as unset so `KEY=` in .env behaves like a missing key.
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(([, v]) => v !== undefined && v !== ''),
  );
  const result = EnvSchema.safeParse(cleaned);
  if (!result.success) {
    throw new EnvError(
      result.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`),
    );
  }
  return result.data;
}

/** Loads server/.env (if present, dev only) into process.env, then validates. */
export function loadEnv(envFile = '.env'): Env {
  if (process.env.NODE_ENV !== 'production' && existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
  return parseEnv(process.env);
}
