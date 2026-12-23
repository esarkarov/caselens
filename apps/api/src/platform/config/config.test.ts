import { describe, expect, it } from 'vitest';

import { ConfigError, loadConfig, refuseProduction, requireAdminUrl } from './index';

const REQUIRED = {
  DATABASE_URL: 'postgres://app:app-password-123@127.0.0.1:5432/caselens',
  BETTER_AUTH_SECRET: 'x'.repeat(32),
  APP_BASE_URL: 'http://127.0.0.1:3000/',
};

describe('loadConfig', () => {
  it('applies local-development defaults to the optional variables', () => {
    expect(loadConfig(REQUIRED)).toEqual({
      nodeEnv: 'development',
      http: { host: '127.0.0.1', port: 4000 },
      log: { level: 'info' },
      shutdownTimeoutMs: 10_000,
      database: { url: REQUIRED.DATABASE_URL, adminUrl: undefined },
      auth: { secret: REQUIRED.BETTER_AUTH_SECRET, appBaseUrl: 'http://127.0.0.1:3000' },
      seedPassword: undefined,
      agent: {
        runner: 'fake',
        modelCallsOff: false,
        provider: 'anthropic',
        model: undefined,
        apiKey: undefined,
        prices: undefined,
      },
      runs: { heartbeatIntervalMs: 5_000, staleAfterMs: 30_000, reaperIntervalMs: 15_000 },
      rateLimits: {
        signInFailuresPerEmailMinute: 5,
        signInAttemptsMinute: 300,
        runStartsPerUserMinute: 10,
        runStartsPerUserHour: 100,
        runStartsPerOrganizationHour: 300,
        interactionsPerUserMinute: 20,
        actionRequestsPerUserMinute: 20,
        actionRequestsPerUserHour: 70,
        actionRequestsPerOrganizationHour: 200,
        approvalDecisionsPerUserMinute: 30,
        roleChangesPerUserMinute: 10,
        streamOpensPerUserMinute: 30,
        readsPerUserMinute: 60,
      },
    });
  });

  it('reads every rate limit from its setting and refuses one that would switch it off', () => {
    const config = loadConfig({
      ...REQUIRED,
      RATE_LIMIT_SIGN_IN_FAILURES_PER_EMAIL_MINUTE: '3',
      RATE_LIMIT_SIGN_IN_ATTEMPTS_MINUTE: '4',
      RATE_LIMIT_RUN_STARTS_PER_USER_MINUTE: '5',
      RATE_LIMIT_RUN_STARTS_PER_USER_HOUR: '6',
      RATE_LIMIT_RUN_STARTS_PER_ORGANIZATION_HOUR: '7',
      RATE_LIMIT_INTERACTIONS_PER_USER_MINUTE: '8',
      RATE_LIMIT_ACTION_REQUESTS_PER_USER_MINUTE: '9',
      RATE_LIMIT_ACTION_REQUESTS_PER_USER_HOUR: '10',
      RATE_LIMIT_ACTION_REQUESTS_PER_ORGANIZATION_HOUR: '11',
      RATE_LIMIT_APPROVAL_DECISIONS_PER_USER_MINUTE: '12',
      RATE_LIMIT_ROLE_CHANGES_PER_USER_MINUTE: '13',
      RATE_LIMIT_STREAM_OPENS_PER_USER_MINUTE: '14',
      RATE_LIMIT_READS_PER_USER_MINUTE: '15',
    });
    expect(Object.values(config.rateLimits)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]);
    for (const value of ['0', '-1', '1.5', 'off', '1000001']) {
      const load = () => loadConfig({ ...REQUIRED, RATE_LIMIT_READS_PER_USER_MINUTE: value });
      expect(load).toThrow(ConfigError);
      expect(load).toThrow(/RATE_LIMIT_READS_PER_USER_MINUTE/);
    }
  });

  it('parses and coerces provided values', () => {
    const config = loadConfig({
      ...REQUIRED,
      NODE_ENV: 'production',
      API_HOST: '0.0.0.0',
      API_PORT: '8080',
      LOG_LEVEL: 'warn',
      SHUTDOWN_TIMEOUT_MS: '2500',
      DATABASE_ADMIN_URL: 'postgresql://owner:pw@127.0.0.1:5432/caselens',
    });
    expect(config.http).toEqual({ host: '0.0.0.0', port: 8080 });
    expect(config.log.level).toBe('warn');
    expect(config.shutdownTimeoutMs).toBe(2500);
    expect(requireAdminUrl(config)).toBe('postgresql://owner:pw@127.0.0.1:5432/caselens');
  });

  it('fails fast with a message naming every invalid variable', () => {
    const load = () => loadConfig({ ...REQUIRED, API_PORT: 'not-a-port', LOG_LEVEL: 'loud' });
    expect(load).toThrow(ConfigError);
    expect(load).toThrow(/API_PORT/);
    expect(load).toThrow(/LOG_LEVEL/);
  });

  it('parses the run heartbeat settings and rejects a stale threshold below two heartbeats', () => {
    const config = loadConfig({
      ...REQUIRED,
      RUN_HEARTBEAT_INTERVAL_MS: '1000',
      RUN_STALE_AFTER_MS: '4000',
      RUN_REAPER_INTERVAL_MS: '2000',
    });
    expect(config.runs).toEqual({
      heartbeatIntervalMs: 1000,
      staleAfterMs: 4000,
      reaperIntervalMs: 2000,
    });
    const load = () =>
      loadConfig({ ...REQUIRED, RUN_HEARTBEAT_INTERVAL_MS: '10000', RUN_STALE_AFTER_MS: '15000' });
    expect(load).toThrow(ConfigError);
    expect(load).toThrow(/RUN_STALE_AFTER_MS/);
  });

  describe('fake runner settings', () => {
    it('is unset by default and when the variables are blank', () => {
      expect(loadConfig(REQUIRED).agent.fake).toBeUndefined();
      expect(
        loadConfig({ ...REQUIRED, AGENT_FAKE_SCENARIOS: '', AGENT_FAKE_STEP_DELAY_MS: '' }).agent
          .fake,
      ).toBeUndefined();
    });

    it('reads scenarios per case reference and a step delay', () => {
      const { fake } = loadConfig({
        ...REQUIRED,
        AGENT_FAKE_SCENARIOS: 'HG-1002=slow, HG-1003=stall',
        AGENT_FAKE_STEP_DELAY_MS: '25',
      }).agent;

      expect(Object.fromEntries(fake?.scenarios ?? [])).toEqual({
        'HG-1002': 'slow',
        'HG-1003': 'stall',
      });
      expect(fake?.stepDelayMs).toBe(25);
    });

    it.each(['HG-1002', 'HG-1002=fast', '=slow', 'HG-1=slow,HG-1=stall', 'HG-1=slow=x', 'a=slow,'])(
      'rejects the scenario list %j',
      (value) => {
        expect(() => loadConfig({ ...REQUIRED, AGENT_FAKE_SCENARIOS: value })).toThrow(
          /AGENT_FAKE_SCENARIOS/,
        );
      },
    );

    it.each([
      ['AGENT_FAKE_SCENARIOS', 'HG-1002=slow'],
      ['AGENT_FAKE_STEP_DELAY_MS', '25'],
    ])('refuses %s in production', (name, value) => {
      const load = () => loadConfig({ ...REQUIRED, NODE_ENV: 'production', [name]: value });

      expect(load).toThrow(ConfigError);
      expect(load).toThrow(new RegExp(`${name} is a test setting`));
      expect(() => loadConfig({ ...REQUIRED, NODE_ENV: 'test', [name]: value })).not.toThrow();
    });
  });

  describe('agent settings', () => {
    it('defaults to the fake runner and needs no key', () => {
      expect(loadConfig(REQUIRED).agent.runner).toBe('fake');
      expect(loadConfig({ ...REQUIRED, AGENT_MODEL: '', AGENT_API_KEY: '' }).agent).toMatchObject({
        model: undefined,
        apiKey: undefined,
      });
    });

    it('requires a model and a key for the sdk runner and names what is missing', () => {
      const load = () => loadConfig({ ...REQUIRED, AGENT_RUNNER: 'sdk', AGENT_MODEL: 'm' });
      expect(load).toThrow(ConfigError);
      expect(load).toThrow(/AGENT_MODEL and AGENT_API_KEY/);
      expect(
        loadConfig({ ...REQUIRED, AGENT_RUNNER: 'sdk', AGENT_MODEL: 'm', AGENT_API_KEY: 'k' })
          .agent,
      ).toMatchObject({ runner: 'sdk', provider: 'anthropic', model: 'm', apiKey: 'k' });
    });

    it('accepts prices only as a pair and rejects unknown runners and providers', () => {
      expect(() =>
        loadConfig({ ...REQUIRED, AGENT_PRICE_INPUT_MICROS_PER_MTOK: '3000000' }),
      ).toThrow(/both AGENT_PRICE/);
      expect(
        loadConfig({
          ...REQUIRED,
          AGENT_PRICE_INPUT_MICROS_PER_MTOK: '3000000',
          AGENT_PRICE_OUTPUT_MICROS_PER_MTOK: '15000000',
        }).agent.prices,
      ).toEqual({
        inputMicrosPerMillionTokens: 3_000_000,
        outputMicrosPerMillionTokens: 15_000_000,
      });
      expect(() => loadConfig({ ...REQUIRED, AGENT_RUNNER: 'live' })).toThrow(ConfigError);
      expect(() => loadConfig({ ...REQUIRED, AGENT_PROVIDER: 'other' })).toThrow(ConfigError);
    });

    it('turns model calls off with the kill switch, which needs neither a model nor a key', () => {
      expect(loadConfig(REQUIRED).agent.modelCallsOff).toBe(false);
      expect(
        loadConfig({ ...REQUIRED, AGENT_RUNNER: 'sdk', AGENT_KILL_SWITCH: 'on' }).agent,
      ).toMatchObject({ runner: 'sdk', modelCallsOff: true, model: undefined, apiKey: undefined });
      expect(() => loadConfig({ ...REQUIRED, AGENT_RUNNER: 'sdk' })).toThrow(
        /unless AGENT_KILL_SWITCH=on/,
      );
      for (const value of ['true', '1', 'ON', '']) {
        expect(() => loadConfig({ ...REQUIRED, AGENT_KILL_SWITCH: value })).toThrow(
          /AGENT_KILL_SWITCH/,
        );
      }
    });

    it('reads prices as micro-units of the currency per million tokens', () => {
      expect(
        loadConfig({
          ...REQUIRED,
          AGENT_PRICE_INPUT_MICROS_PER_MTOK: '2000000',
          AGENT_PRICE_OUTPUT_MICROS_PER_MTOK: '10000000',
        }).agent.prices,
      ).toEqual({
        inputMicrosPerMillionTokens: 2_000_000,
        outputMicrosPerMillionTokens: 10_000_000,
      });
      for (const value of ['-1', '2.5', 'two']) {
        expect(() =>
          loadConfig({
            ...REQUIRED,
            AGENT_PRICE_INPUT_MICROS_PER_MTOK: value,
            AGENT_PRICE_OUTPUT_MICROS_PER_MTOK: '1',
          }),
        ).toThrow(/AGENT_PRICE_INPUT_MICROS_PER_MTOK/);
      }
    });

    it('does not echo the key in a validation error', () => {
      let message = '';
      try {
        loadConfig({ ...REQUIRED, AGENT_API_KEY: 'sk-secret-value', AGENT_RUNNER: 'nope' });
      } catch (error) {
        message = error instanceof Error ? error.message : '';
      }
      expect(message).toMatch(/AGENT_RUNNER/);
      expect(message).not.toContain('sk-secret-value');
    });
  });

  it('requires the database URL, auth secret and app origin', () => {
    const load = () => loadConfig({});
    expect(load).toThrow(/DATABASE_URL/);
    expect(load).toThrow(/BETTER_AUTH_SECRET/);
    expect(load).toThrow(/APP_BASE_URL/);
  });

  it('rejects weak secrets, non-Postgres URLs and out-of-range ports', () => {
    expect(() => loadConfig({ ...REQUIRED, BETTER_AUTH_SECRET: 'short' })).toThrow(ConfigError);
    expect(() => loadConfig({ ...REQUIRED, DATABASE_URL: 'mysql://a:b@h/db' })).toThrow(
      ConfigError,
    );
    expect(() => loadConfig({ ...REQUIRED, API_PORT: '70000' })).toThrow(ConfigError);
  });

  it('does not echo secret values in the error message', () => {
    const secret = 'too-short-secret';
    expect(() => loadConfig({ ...REQUIRED, BETTER_AUTH_SECRET: secret })).toThrow(
      expect.not.objectContaining({ message: expect.stringContaining(secret) as unknown }),
    );
  });
});

describe('command guards', () => {
  it('requires the admin URL only when asked for it', () => {
    expect(() => requireAdminUrl(loadConfig(REQUIRED))).toThrow(/DATABASE_ADMIN_URL/);
  });

  it('refuses production for dev-only commands', () => {
    expect(() => {
      refuseProduction(loadConfig({ ...REQUIRED, NODE_ENV: 'production' }), 'db:reset');
    }).toThrow(/refuses to run/);
    expect(() => {
      refuseProduction(loadConfig(REQUIRED), 'db:reset');
    }).not.toThrow();
  });
});
