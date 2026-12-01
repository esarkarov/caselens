import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const PostgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(0).max(65535).default(4000),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
  DATABASE_URL: PostgresUrl,
  DATABASE_ADMIN_URL: PostgresUrl.optional(),
  BETTER_AUTH_SECRET: z.string().min(32),
  APP_BASE_URL: z.url({ protocol: /^https?$/ }).transform((value) => new URL(value).origin),
  SEED_PASSWORD: z.string().min(12).optional(),
  RUN_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().min(100).default(5_000),
  RUN_STALE_AFTER_MS: z.coerce.number().int().min(1_000).default(30_000),
  RUN_REAPER_INTERVAL_MS: z.coerce.number().int().min(1_000).default(15_000),
});

const ConfigSchema = EnvSchema.refine(
  (env) => env.RUN_STALE_AFTER_MS >= 2 * env.RUN_HEARTBEAT_INTERVAL_MS,
  {
    path: ['RUN_STALE_AFTER_MS'],
    error: 'RUN_STALE_AFTER_MS must be at least twice RUN_HEARTBEAT_INTERVAL_MS',
  },
).transform((env) => ({
  nodeEnv: env.NODE_ENV,
  http: { host: env.API_HOST, port: env.API_PORT },
  log: { level: env.LOG_LEVEL },
  shutdownTimeoutMs: env.SHUTDOWN_TIMEOUT_MS,
  database: { url: env.DATABASE_URL, adminUrl: env.DATABASE_ADMIN_URL },
  auth: { secret: env.BETTER_AUTH_SECRET, appBaseUrl: env.APP_BASE_URL },
  seedPassword: env.SEED_PASSWORD,
  runs: {
    heartbeatIntervalMs: env.RUN_HEARTBEAT_INTERVAL_MS,
    staleAfterMs: env.RUN_STALE_AFTER_MS,
    reaperIntervalMs: env.RUN_REAPER_INTERVAL_MS,
  },
}));

export type Config = z.infer<typeof ConfigSchema>;

export type Environment = Readonly<Record<string, string | undefined>>;

export class ConfigError extends Error {
  override readonly name = 'ConfigError';
}

export function loadConfig(env: Environment = process.env): Config {
  const result = ConfigSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigError(`Invalid API configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

export function requireAdminUrl(config: Config): string {
  if (config.database.adminUrl === undefined) {
    throw new ConfigError('DATABASE_ADMIN_URL is required for this command');
  }
  return config.database.adminUrl;
}

export function requireSeedPassword(config: Config): string {
  if (config.seedPassword === undefined) {
    throw new ConfigError('SEED_PASSWORD is required for this command');
  }
  return config.seedPassword;
}

export function refuseProduction(config: Config, command: string): void {
  if (config.nodeEnv === 'production') {
    throw new ConfigError(`${command} refuses to run when NODE_ENV=production`);
  }
}
