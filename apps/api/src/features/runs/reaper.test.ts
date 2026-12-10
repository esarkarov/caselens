import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { Database } from '@caselens/db';
import type { Logger } from 'pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createRunsService, type RunsDeps } from './service';

const API_SRC = path.resolve(import.meta.dirname, '..', '..');

const productionSources = readdirSync(API_SRC, { withFileTypes: true, recursive: true })
  .filter((entry) => entry.isFile() && /\.ts$/.test(entry.name))
  .map((entry) => path.join(entry.parentPath, entry.name))
  .map((file) => ({ file: path.relative(API_SRC, file).split(path.sep).join('/'), path: file }))
  .filter(({ file }) => !file.endsWith('.test.ts') && !file.startsWith('testing/'))
  .map(({ file, path: absolute }) => ({ file, text: readFileSync(absolute, 'utf8') }));

const filesNaming = (name: string) =>
  productionSources
    .filter(({ text }) => new RegExp(`\\b${name}\\b`).test(text))
    .map(({ file }) => file)
    .sort();

function failingQuery(): unknown {
  const chain: unknown = new Proxy(() => undefined, {
    get: (_target, property) =>
      property === 'then'
        ? (_resolve: unknown, reject: (error: Error) => void) => {
            reject(new Error('database is down'));
          }
        : chain,
    apply: () => chain,
  });
  return chain;
}

function setup() {
  const queries = vi.fn();
  const db = {
    select: () => {
      queries();
      return failingQuery();
    },
  } as unknown as Database;
  const error = vi.fn();
  const logger = { error } as unknown as Logger;
  const deps = { logger, heartbeatIntervalMs: 5_000, staleAfterMs: 30_000 } as unknown as RunsDeps;
  return { runs: createRunsService(db, deps), queries, error };
}

describe('run reaper timer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sweeps once at start, then once per interval, and logs failures without stopping', async () => {
    const { runs, queries, error } = setup();

    runs.startReaper(1_000);
    expect(queries).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(999);
    expect(queries).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(queries).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(queries).toHaveBeenCalledTimes(5);

    expect(error).toHaveBeenCalledTimes(5);
    expect(error.mock.calls.every(([, message]) => message === 'run reaper failed')).toBe(true);
    await runs.shutdown(0);
  });

  it('keeps a single timer when started twice', async () => {
    const { runs, queries } = setup();

    runs.startReaper(1_000);
    runs.startReaper(1_000);
    await vi.advanceTimersByTimeAsync(2_000);

    expect(queries).toHaveBeenCalledTimes(3);
    await runs.shutdown(0);
  });

  it('stops sweeping after shutdown', async () => {
    const { runs, queries } = setup();

    runs.startReaper(1_000);
    await runs.shutdown(0);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(queries).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});

// ADR 0007 amendment: the one query that may skip the organization filter belongs to the
// process timer. A new reference here means a path that has to be reviewed first.
describe('the cross-organization sweep', () => {
  it.each([
    ['findStale', ['features/runs/repository.ts', 'features/runs/service.ts']],
    ['reapAll', ['features/runs/service.ts']],
    ['reapInOrganization', ['features/runs/service.ts']],
    ['reapStaleRuns', []],
    ['startReaper', ['features/runs/service.ts', 'main.ts']],
  ])('keeps %s on the system path', (name, allowed) => {
    expect(filesNaming(name)).toEqual(allowed);
  });

  it('is not offered to the routes by type', () => {
    const routes = productionSources.find(({ file }) => file === 'features/runs/routes.ts');
    expect(routes?.text).not.toMatch(/reap|Reaper/i);
  });
});
