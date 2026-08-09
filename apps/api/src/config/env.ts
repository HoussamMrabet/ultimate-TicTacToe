import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/**
 * Loads `.env` files before validation.
 *
 * The monorepo keeps one `.env` at the repository root: `DATABASE_URL` and
 * `AUTH_SECRET` are shared, and duplicating them per app is how the copies
 * drift. An app-local `.env` is still read afterwards and wins, which is what
 * lets a single service be pointed at a different database without editing the
 * shared file.
 *
 * Uses Node's built-in loader rather than the `dotenv` package — one fewer
 * dependency on the path that runs before anything else.
 *
 * Real environment variables always win: in production the values come from the
 * orchestrator, and a stray `.env` left in an image must not override them.
 */
function loadDotEnvFiles(): void {
  const candidates = [resolve(process.cwd(), '../../.env'), resolve(process.cwd(), '.env')];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    try {
      process.loadEnvFile(path);
    } catch {
      // A malformed .env should not crash before the schema can report what is
      // actually wrong; validation below will fail with a useful message.
    }
  }
}

/**
 * Environment validation.
 *
 * Parsed once at boot and the process **exits** if anything is missing or
 * malformed. The alternative — reading `process.env.X` at each call site — fails
 * at 3am in whichever code path happens to run first, usually as a confusing
 * `undefined`. Failing at boot means a misconfigured deploy never receives
 * traffic, which is the fail-closed principle applied to configuration.
 *
 * Secrets have no defaults. A default secret is worse than a missing one: it
 * boots successfully and is identical across every install.
 */
/**
 * An optional variable that may legitimately be present but blank.
 *
 * `.env` files cannot express "absent" — a key listed with no value is an empty
 * string, and `.env.example` lists every optional key so developers can see
 * what exists. Without this, copying the example and filling in only what you
 * need fails at boot with "S3_ENDPOINT: Invalid URL", pointing at a feature you
 * were never trying to use.
 *
 * Blank is therefore normalised to absent *before* validation. A value that is
 * actually set still has to be valid.
 */
function optional<T extends z.ZodType>(schema: T) {
  return z.preprocess((value) => (value === '' ? undefined : value), schema.optional());
}

const EnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    /** Comma-separated list of exact origins allowed to call the API. */
    CORS_ORIGINS: z.string().default('http://localhost:3000'),

    DATABASE_URL: z.string().startsWith('postgres'),
    REDIS_URL: z.string().startsWith('redis'),

    /**
     * Signing key for sessions and realtime tokens.
     *
     * 32 bytes minimum. Anything shorter is brute-forceable offline once a
     * single token leaks, and tokens leak — in logs, in referrer headers, in
     * screenshots.
     */
    AUTH_SECRET: z.string().min(32, 'AUTH_SECRET must be at least 32 characters'),
    AUTH_URL: z.url(),

    GOOGLE_CLIENT_ID: optional(z.string()),
    GOOGLE_CLIENT_SECRET: optional(z.string()),
    GITHUB_CLIENT_ID: optional(z.string()),
    GITHUB_CLIENT_SECRET: optional(z.string()),

    S3_ENDPOINT: optional(z.url()),
    S3_BUCKET: optional(z.string()),
    S3_ACCESS_KEY_ID: optional(z.string()),
    S3_SECRET_ACCESS_KEY: optional(z.string()),
    S3_PUBLIC_URL: optional(z.url()),

    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

    /** Realtime token lifetime. Minutes, not days — it is a handshake ticket. */
    REALTIME_TOKEN_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),

    /**
     * Whether to check new passwords against the Have I Been Pwned range API.
     * On by default; disable only for air-gapped installs, never to speed up
     * sign-up.
     */
    CHECK_BREACHED_PASSWORDS: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
  })
  .superRefine((env, ctx) => {
    // OAuth providers are all-or-nothing per provider: a client id without its
    // secret produces a callback that fails only for real users, in production.
    const pairs: [string | undefined, string | undefined, string][] = [
      [env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, 'GOOGLE'],
      [env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET, 'GITHUB'],
    ];
    for (const [id, secret, name] of pairs) {
      if (Boolean(id) !== Boolean(secret)) {
        ctx.addIssue({
          code: 'custom',
          message: `${name}_CLIENT_ID and ${name}_CLIENT_SECRET must be set together`,
        });
      }
    }

    if (env.NODE_ENV === 'production') {
      if (env.CORS_ORIGINS.includes('*')) {
        ctx.addIssue({
          code: 'custom',
          message: 'CORS_ORIGINS cannot contain a wildcard in production',
        });
      }
      if (!env.AUTH_URL.startsWith('https://')) {
        ctx.addIssue({ code: 'custom', message: 'AUTH_URL must use https in production' });
      }
    }
  });

export type Env = z.infer<typeof EnvSchema>;

let cached: Env | null = null;

/** Validates and caches the environment. Throws with every problem at once. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  if (cached !== null) return cached;

  loadDotEnvFiles();
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    const problems = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    // Deliberately not a Nest logger: this runs before the container exists.
    throw new Error(`Invalid environment configuration:\n${problems}`);
  }

  cached = result.data;
  return cached;
}

/** Parsed allowlist of CORS origins. */
export function corsOrigins(env: Env): string[] {
  return env.CORS_ORIGINS.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

/** Test-only: clears the cache between cases. */
export function resetEnvCache(): void {
  cached = null;
}
