import { randomBytes, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';

import { describe, expect, it, vi } from 'vitest';

import { buildApp } from './app';
import { loadConfig } from './platform/config';
import { createLogger } from './platform/logging';
import {
  installProcessHandlers,
  reportStartupFailure,
  startServer,
  startupFailureText,
  type ShutdownHook,
} from './server';
import { unitTestDeps } from './testing/unit-deps';

const logger = createLogger({ log: { level: 'silent' } });

function testConfig(shutdownTimeoutMs = 5_000) {
  return { http: { host: '127.0.0.1', port: 0 }, shutdownTimeoutMs };
}

describe('startServer', () => {
  it('listens, serves requests and shuts down cleanly', async () => {
    const app = buildApp(unitTestDeps({ logger }));
    const server = await startServer({ app, config: testConfig(), logger });

    const response = await fetch(`${server.address}/api/v1/healthz`);
    expect(response.status).toBe(200);

    await expect(server.shutdown('test')).resolves.toBe(0);
    await expect(fetch(`${server.address}/api/v1/healthz`)).rejects.toThrow();
  });

  it('drains in-flight requests before closing', async () => {
    const app = buildApp(unitTestDeps({ logger }));
    const entered = Promise.withResolvers<undefined>();
    const gate = Promise.withResolvers<undefined>();
    app.get('/slow', async () => {
      entered.resolve(undefined);
      await gate.promise;
      return { done: true };
    });
    const server = await startServer({ app, config: testConfig(), logger });

    const inFlight = fetch(`${server.address}/slow`);
    await entered.promise;
    const closing = server.shutdown('test');
    gate.resolve(undefined);

    const response = await inFlight;
    expect(await response.json()).toEqual({ done: true });
    await expect(closing).resolves.toBe(0);
  });

  it('runs shutdown hooks in reverse registration order', async () => {
    const order: string[] = [];
    const hook = (name: string): ShutdownHook => ({
      name,
      close: () => {
        order.push(name);
        return Promise.resolve();
      },
    });
    const server = await startServer({
      app: buildApp(unitTestDeps({ logger })),
      config: testConfig(),
      logger,
      hooks: [hook('db'), hook('agent')],
    });

    await server.shutdown('test');

    expect(order).toEqual(['agent', 'db']);
  });

  it('is idempotent when shutdown is requested twice', async () => {
    const close = vi.fn(() => Promise.resolve());
    const server = await startServer({
      app: buildApp(unitTestDeps({ logger })),
      config: testConfig(),
      logger,
      hooks: [{ name: 'db', close }],
    });

    const [first, second] = await Promise.all([server.shutdown('a'), server.shutdown('b')]);

    expect([first, second]).toEqual([0, 0]);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('exits non-zero when a hook fails or shutdown times out', async () => {
    const failing = await startServer({
      app: buildApp(unitTestDeps({ logger })),
      config: testConfig(),
      logger,
      hooks: [{ name: 'db', close: () => Promise.reject(new Error('boom')) }],
    });
    await expect(failing.shutdown('test')).resolves.toBe(1);

    const hanging = await startServer({
      app: buildApp(unitTestDeps({ logger })),
      config: testConfig(50),
      logger,
      hooks: [{ name: 'agent', close: () => new Promise<void>(() => undefined) }],
    });
    await expect(hanging.shutdown('test')).resolves.toBe(1);
  });
});

describe('installProcessHandlers', () => {
  function fakeProcess() {
    const emitter = new EventEmitter();
    const exit = vi.fn<(code: number) => void>();
    return { emitter, exit, proc: Object.assign(emitter, { exit }) };
  }

  it.each([['SIGTERM'], ['SIGINT']])('shuts down gracefully on %s', async (signal) => {
    const { emitter, exit, proc } = fakeProcess();
    const shutdown = vi.fn(() => Promise.resolve(0));
    installProcessHandlers(proc, { shutdown }, logger);

    emitter.emit(signal);

    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(0);
    });
    expect(shutdown).toHaveBeenCalledWith(signal);
  });

  it('shuts down with exit code 1 on an unhandled rejection', async () => {
    const { emitter, exit, proc } = fakeProcess();
    const shutdown = vi.fn(() => Promise.resolve(0));
    installProcessHandlers(proc, { shutdown }, logger);

    emitter.emit('unhandledRejection', new Error('lost promise'));

    await vi.waitFor(() => {
      expect(exit).toHaveBeenCalledWith(1);
    });
    expect(shutdown).toHaveBeenCalledWith('unhandledRejection');
  });
});

describe('reportStartupFailure', () => {
  const report = (env: Record<string, string>) => {
    const written: string[] = [];
    const failure = (() => {
      try {
        loadConfig(env);
      } catch (error) {
        return error;
      }
      throw new Error('expected the configuration to be refused');
    })();
    reportStartupFailure(failure, {
      write: (chunk: string | Uint8Array) => {
        written.push(String(chunk));
        return true;
      },
    });
    return written.join('');
  };

  const otherSettings = () => ({
    BETTER_AUTH_SECRET: randomBytes(24).toString('hex'),
    APP_BASE_URL: 'http://127.0.0.1:3000',
  });

  it('names a missing setting', () => {
    const output = report(otherSettings());

    expect(output).toContain('Invalid API configuration');
    expect(output).toMatch(/→ at DATABASE_URL\n/);
  });

  it('describes another failure by name, code and stack, never by its message (B60)', () => {
    const planted = `planted-${randomUUID()}`;
    const cause = Object.assign(new Error(`connect to ${planted}`), { code: 'ECONNREFUSED' });
    const written: string[] = [];

    reportStartupFailure(new TypeError(`cannot start with ${planted}`, { cause }), {
      write: (chunk: string | Uint8Array) => {
        written.push(String(chunk));
        return true;
      },
    });

    const output = written.join('');
    expect(output).toMatch(
      /^Start failed: errorName=TypeError causeName=Error errorCode=ECONNREFUSED\nat /,
    );
    expect(output).toContain('server.test.ts');
    expect(output).not.toContain(planted);
  });

  it('prints nothing of a thrown value that is not an error', () => {
    const planted = `planted-${randomUUID()}`;

    expect(startupFailureText(planted)).toBe('Start failed: errorName=NonError');
  });

  it('names an invalid setting without printing its value', () => {
    const planted = `planted-${randomUUID()}`;
    const settings = { ...otherSettings(), DATABASE_URL: `mysql://${planted}@127.0.0.1/db` };

    const output = report(settings);

    expect(output).toMatch(/→ at DATABASE_URL\n/);
    expect(output).not.toMatch(/→ at (?!DATABASE_URL)/);
    expect(output).not.toContain(planted);
    expect(output).not.toContain(settings.BETTER_AUTH_SECRET);
  });
});
