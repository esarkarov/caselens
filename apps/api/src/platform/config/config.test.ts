import { describe, expect, it } from 'vitest';

import { ConfigError, loadConfig } from './index';

describe('loadConfig', () => {
  it('applies local-development defaults to an empty environment', () => {
    expect(loadConfig({})).toEqual({
      nodeEnv: 'development',
      http: { host: '127.0.0.1', port: 4000 },
      log: { level: 'info' },
      shutdownTimeoutMs: 10_000,
    });
  });

  it('parses and coerces provided values', () => {
    const config = loadConfig({
      NODE_ENV: 'production',
      API_HOST: '0.0.0.0',
      API_PORT: '8080',
      LOG_LEVEL: 'warn',
      SHUTDOWN_TIMEOUT_MS: '2500',
    });
    expect(config.http).toEqual({ host: '0.0.0.0', port: 8080 });
    expect(config.log.level).toBe('warn');
    expect(config.shutdownTimeoutMs).toBe(2500);
  });

  it('fails fast with a message naming every invalid variable', () => {
    const load = () => loadConfig({ API_PORT: 'not-a-port', LOG_LEVEL: 'loud' });
    expect(load).toThrow(ConfigError);
    expect(load).toThrow(/API_PORT/);
    expect(load).toThrow(/LOG_LEVEL/);
  });

  it('rejects out-of-range ports', () => {
    expect(() => loadConfig({ API_PORT: '70000' })).toThrow(ConfigError);
  });
});
