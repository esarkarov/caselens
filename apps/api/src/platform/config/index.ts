import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(0).max(65535).default(4000),
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().positive().default(10_000),
});

const ConfigSchema = EnvSchema.transform((env) => ({
  nodeEnv: env.NODE_ENV,
  http: { host: env.API_HOST, port: env.API_PORT },
  log: { level: env.LOG_LEVEL },
  shutdownTimeoutMs: env.SHUTDOWN_TIMEOUT_MS,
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
