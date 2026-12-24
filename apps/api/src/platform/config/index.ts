import { FAKE_SCENARIOS, type FakeScenario } from '@caselens/agent';
import { z } from 'zod';

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const PostgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

const blankAsUnset = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema);

const FakeScenarioList = z.string().transform((value, ctx) => {
  const byCase = new Map<string, FakeScenario>();
  for (const entry of value.split(',')) {
    const [externalRef = '', name = '', ...rest] = entry.split('=').map((part) => part.trim());
    const scenario = FAKE_SCENARIOS.find((candidate) => candidate === name);
    if (
      externalRef === '' ||
      scenario === undefined ||
      rest.length > 0 ||
      byCase.has(externalRef)
    ) {
      ctx.addIssue({
        code: 'custom',
        message: `Expected unique <caseExternalRef>=<scenario> pairs separated by commas; scenarios: ${FAKE_SCENARIOS.join(', ')}`,
      });
      return z.NEVER;
    }
    byCase.set(externalRef, scenario);
  }
  return byCase;
});

const FAKE_VARIABLES = ['AGENT_FAKE_SCENARIOS', 'AGENT_FAKE_STEP_DELAY_MS'] as const;

const MAX_RATE_LIMIT = 1_000_000;

/** A number of requests per window; at least 1, so no setting switches a limit off. */
const rateLimit = (fallback: number) =>
  z.coerce.number().int().min(1).max(MAX_RATE_LIMIT).default(fallback);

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
  AGENT_RUNNER: z.enum(['fake', 'sdk']).default('fake'),
  AGENT_KILL_SWITCH: z.enum(['on', 'off']).default('off'),
  AGENT_PROVIDER: z.enum(['anthropic']).default('anthropic'),
  AGENT_MODEL: blankAsUnset(z.string().min(1).optional()),
  AGENT_API_KEY: blankAsUnset(z.string().min(1).optional()),
  AGENT_PRICE_INPUT_MICROS_PER_MTOK: blankAsUnset(z.coerce.number().int().min(0).optional()),
  AGENT_PRICE_OUTPUT_MICROS_PER_MTOK: blankAsUnset(z.coerce.number().int().min(0).optional()),
  AGENT_FAKE_SCENARIOS: blankAsUnset(FakeScenarioList.optional()),
  AGENT_FAKE_STEP_DELAY_MS: blankAsUnset(z.coerce.number().int().min(0).max(60_000).optional()),
  RATE_LIMIT_SIGN_IN_FAILURES_PER_EMAIL_MINUTE: rateLimit(5),
  RATE_LIMIT_SIGN_IN_ATTEMPTS_MINUTE: rateLimit(300),
  RATE_LIMIT_RUN_STARTS_PER_USER_MINUTE: rateLimit(10),
  RATE_LIMIT_RUN_STARTS_PER_USER_HOUR: rateLimit(100),
  RATE_LIMIT_RUN_STARTS_PER_ORGANIZATION_HOUR: rateLimit(300),
  RATE_LIMIT_INTERACTIONS_PER_USER_MINUTE: rateLimit(20),
  RATE_LIMIT_ACTION_REQUESTS_PER_USER_MINUTE: rateLimit(20),
  RATE_LIMIT_ACTION_REQUESTS_PER_USER_HOUR: rateLimit(70),
  RATE_LIMIT_ACTION_REQUESTS_PER_ORGANIZATION_HOUR: rateLimit(200),
  RATE_LIMIT_APPROVAL_DECISIONS_PER_USER_MINUTE: rateLimit(30),
  RATE_LIMIT_ROLE_CHANGES_PER_USER_MINUTE: rateLimit(10),
  RATE_LIMIT_STREAM_OPENS_PER_USER_MINUTE: rateLimit(30),
  RATE_LIMIT_READS_PER_USER_MINUTE: rateLimit(60),
});

const ConfigSchema = EnvSchema.superRefine((env, ctx) => {
  if (env.NODE_ENV !== 'production') return;
  for (const name of FAKE_VARIABLES) {
    if (env[name] === undefined) continue;
    ctx.addIssue({
      code: 'custom',
      path: [name],
      message: `${name} is a test setting and is not allowed when NODE_ENV=production`,
    });
  }
})
  .refine(
    (env) =>
      env.AGENT_RUNNER === 'fake' ||
      env.AGENT_KILL_SWITCH === 'on' ||
      (env.AGENT_MODEL !== undefined && env.AGENT_API_KEY !== undefined),
    {
      path: ['AGENT_RUNNER'],
      error: 'AGENT_RUNNER=sdk requires AGENT_MODEL and AGENT_API_KEY unless AGENT_KILL_SWITCH=on',
    },
  )
  .refine(
    (env) =>
      (env.AGENT_PRICE_INPUT_MICROS_PER_MTOK === undefined) ===
      (env.AGENT_PRICE_OUTPUT_MICROS_PER_MTOK === undefined),
    {
      path: ['AGENT_PRICE_INPUT_MICROS_PER_MTOK'],
      error: 'Set both AGENT_PRICE_* variables or neither',
    },
  )
  .refine((env) => env.RUN_STALE_AFTER_MS >= 2 * env.RUN_HEARTBEAT_INTERVAL_MS, {
    path: ['RUN_STALE_AFTER_MS'],
    error: 'RUN_STALE_AFTER_MS must be at least twice RUN_HEARTBEAT_INTERVAL_MS',
  })
  .transform((env) => ({
    nodeEnv: env.NODE_ENV,
    http: { host: env.API_HOST, port: env.API_PORT },
    log: { level: env.LOG_LEVEL },
    shutdownTimeoutMs: env.SHUTDOWN_TIMEOUT_MS,
    database: { url: env.DATABASE_URL, adminUrl: env.DATABASE_ADMIN_URL },
    auth: { secret: env.BETTER_AUTH_SECRET, appBaseUrl: env.APP_BASE_URL },
    seedPassword: env.SEED_PASSWORD,
    agent: {
      runner: env.AGENT_RUNNER,
      modelCallsOff: env.AGENT_KILL_SWITCH === 'on',
      provider: env.AGENT_PROVIDER,
      model: env.AGENT_MODEL,
      apiKey: env.AGENT_API_KEY,
      prices:
        env.AGENT_PRICE_INPUT_MICROS_PER_MTOK === undefined ||
        env.AGENT_PRICE_OUTPUT_MICROS_PER_MTOK === undefined
          ? undefined
          : {
              inputMicrosPerMillionTokens: env.AGENT_PRICE_INPUT_MICROS_PER_MTOK,
              outputMicrosPerMillionTokens: env.AGENT_PRICE_OUTPUT_MICROS_PER_MTOK,
            },
      fake:
        env.AGENT_FAKE_SCENARIOS === undefined && env.AGENT_FAKE_STEP_DELAY_MS === undefined
          ? undefined
          : {
              scenarios: env.AGENT_FAKE_SCENARIOS ?? new Map<string, FakeScenario>(),
              stepDelayMs: env.AGENT_FAKE_STEP_DELAY_MS,
            },
    },
    runs: {
      heartbeatIntervalMs: env.RUN_HEARTBEAT_INTERVAL_MS,
      staleAfterMs: env.RUN_STALE_AFTER_MS,
      reaperIntervalMs: env.RUN_REAPER_INTERVAL_MS,
    },
    rateLimits: {
      signInFailuresPerEmailMinute: env.RATE_LIMIT_SIGN_IN_FAILURES_PER_EMAIL_MINUTE,
      signInAttemptsMinute: env.RATE_LIMIT_SIGN_IN_ATTEMPTS_MINUTE,
      runStartsPerUserMinute: env.RATE_LIMIT_RUN_STARTS_PER_USER_MINUTE,
      runStartsPerUserHour: env.RATE_LIMIT_RUN_STARTS_PER_USER_HOUR,
      runStartsPerOrganizationHour: env.RATE_LIMIT_RUN_STARTS_PER_ORGANIZATION_HOUR,
      interactionsPerUserMinute: env.RATE_LIMIT_INTERACTIONS_PER_USER_MINUTE,
      actionRequestsPerUserMinute: env.RATE_LIMIT_ACTION_REQUESTS_PER_USER_MINUTE,
      actionRequestsPerUserHour: env.RATE_LIMIT_ACTION_REQUESTS_PER_USER_HOUR,
      actionRequestsPerOrganizationHour: env.RATE_LIMIT_ACTION_REQUESTS_PER_ORGANIZATION_HOUR,
      approvalDecisionsPerUserMinute: env.RATE_LIMIT_APPROVAL_DECISIONS_PER_USER_MINUTE,
      roleChangesPerUserMinute: env.RATE_LIMIT_ROLE_CHANGES_PER_USER_MINUTE,
      streamOpensPerUserMinute: env.RATE_LIMIT_STREAM_OPENS_PER_USER_MINUTE,
      readsPerUserMinute: env.RATE_LIMIT_READS_PER_USER_MINUTE,
    },
  }));

export type RateLimitSettings = Config['rateLimits'];

/** The model a run records while `AGENT_KILL_SWITCH` is on. */
export const MODEL_CALLS_OFF = 'none:model-calls-off';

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
