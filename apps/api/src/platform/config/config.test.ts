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
    });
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
