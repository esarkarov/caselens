import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import type { Database } from '@caselens/db';
import type { Logger } from 'pino';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createActionsService, type ActionsServiceDeps } from './service';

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
  const deps = { logger } as unknown as ActionsServiceDeps;
  return { actions: createActionsService(db, deps), queries, error };
}

describe('approval expiry timer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sweeps once at start, then once per interval, and logs failures without stopping', async () => {
    const { actions, queries, error } = setup();

    actions.startExpirySweep(1_000);
    expect(queries).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(999);
    expect(queries).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(queries).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(queries).toHaveBeenCalledTimes(5);

    expect(error).toHaveBeenCalledTimes(5);
    expect(
      error.mock.calls.every(([, message]) => message === 'approval expiry sweep failed'),
    ).toBe(true);
    await actions.stopExpirySweep();
  });

  it('keeps a single timer when started twice, and none after it stops', async () => {
    const { actions, queries } = setup();

    actions.startExpirySweep(1_000);
    actions.startExpirySweep(1_000);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(queries).toHaveBeenCalledTimes(3);

    await actions.stopExpirySweep();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(queries).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
  });
});

// ADR 0007 amendment (2026-12-03): the expiry sweep is the second query that may skip the
// organization filter. Only the process timer reaches it; a new reference needs a review first.
describe('the cross-organization expiry sweep', () => {
  it.each([
    [
      'findExpiredApprovals',
      ['features/actions/approval-repository.ts', 'features/actions/approvals.ts'],
    ],
    ['expireAllApprovals', ['features/actions/approvals.ts']],
    ['startExpirySweep', ['features/actions/approvals.ts', 'main.ts']],
    ['expireApprovalsInOrganization', ['features/actions/approvals.ts']],
  ])('keeps %s on the system path', (name, allowed) => {
    expect(filesNaming(name)).toEqual(allowed);
  });

  it('is not offered to the routes by type', () => {
    const routes = productionSources.find(({ file }) => file === 'features/actions/routes.ts');
    expect(routes?.text).not.toMatch(/expire|ExpirySweep/i);
  });
});
