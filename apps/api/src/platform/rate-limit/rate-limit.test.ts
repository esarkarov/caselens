import type { FastifyRequest } from 'fastify';
import { describe, expect, it, vi } from 'vitest';

import { defaultRateLimits } from '../../testing/unit-deps';
import type { RateLimitSettings } from '../config';
import { RateLimitedError } from '../errors';
import {
  LIMIT_WINDOWS_MS,
  PRINCIPAL_LIMITS,
  RUN_START_HOURLY_LIMITS,
  createMemoryStore,
  createRateLimiter,
  principalCharges,
  type LimitCharge,
} from './index';

const MINUTE = 60_000;

function clock(start = 1_000_000) {
  let at = start;
  return {
    now: () => at,
    advance(ms: number) {
      at += ms;
    },
  };
}

function fakeRequest() {
  const warn = vi.fn();
  const request = { method: 'POST', routeOptions: { url: '/api/v1/x' }, log: { warn } };
  return { request: request as unknown as FastifyRequest, warn };
}

const settings = (overrides: Partial<RateLimitSettings>): RateLimitSettings => ({
  ...defaultRateLimits(),
  ...overrides,
});

async function refusal(promise: Promise<unknown>): Promise<RateLimitedError> {
  const error: unknown = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  if (!(error instanceof RateLimitedError)) throw new Error('expected a rate-limit refusal');
  return error;
}

describe('the memory store', () => {
  const charge = { counter: 'c', key: 'k', max: 2, windowMs: MINUTE };

  it('counts up to the limit, refuses the next with the time left, and opens again after it', async () => {
    const store = createMemoryStore();
    expect((await store.take([charge], 0)).allowed).toBe(true);
    expect((await store.take([charge], 10_000)).allowed).toBe(true);
    expect(await store.take([charge], 15_000)).toEqual({
      allowed: false,
      counter: 'c',
      retryAfterMs: 45_000,
    });
    expect((await store.take([charge], MINUTE - 1)).allowed).toBe(false);
    expect((await store.take([charge], MINUTE)).allowed).toBe(true);
  });

  it('counts nothing when one charge is refused', async () => {
    const store = createMemoryStore();
    const full = { counter: 'full', key: 'k', max: 1, windowMs: MINUTE };
    const other = { counter: 'other', key: 'k', max: 2, windowMs: MINUTE };
    await store.take([full], 0);
    expect((await store.take([other, full], 1)).allowed).toBe(false);
    expect((await store.take([other, full], 2)).allowed).toBe(false);
    expect((await store.take([other], 3)).allowed).toBe(true);
    expect((await store.take([other], 4)).allowed).toBe(true);
    expect((await store.take([other], 5)).allowed).toBe(false);
  });

  it('gives a count back only in the window it was taken in', async () => {
    const store = createMemoryStore();
    const first = await store.take([charge], 0);
    if (!first.allowed) throw new Error('expected a grant');
    await store.take([charge], 1);
    await store.giveBack(first.receipt, ['c'], 2);
    expect((await store.take([charge], 3)).allowed).toBe(true);
    expect((await store.take([charge], 4)).allowed).toBe(false);

    await store.giveBack(first.receipt, ['c'], MINUTE + 1);
    const later = await store.take([charge], MINUTE + 2);
    expect(later.allowed).toBe(true);
  });

  it('gives back only the counters named', async () => {
    const store = createMemoryStore();
    const kept = { counter: 'kept', key: 'k', max: 1, windowMs: MINUTE };
    const taken = await store.take([charge, kept], 0);
    if (!taken.allowed) throw new Error('expected a grant');
    await store.giveBack(taken.receipt, ['c'], 1);
    expect((await store.take([kept], 2)).allowed).toBe(false);
  });

  it('refuses a new key when full of live keys, and never resets a key already limited', async () => {
    const store = createMemoryStore({ maxKeysPerCounter: 3 });
    const limited = { ...charge, key: 'limited', max: 1 };
    await store.take([limited], 0);
    expect((await store.take([limited], 1)).allowed).toBe(false);

    const flood = Array.from({ length: 50 }, (_, index) => ({
      ...charge,
      key: `new-${String(index)}`,
    }));
    const answers = await Promise.all(flood.map((one, index) => store.take([one], 10 + index)));
    expect(answers.filter((answer) => answer.allowed)).toHaveLength(2);
    expect(answers.at(-1)).toEqual({ allowed: false, counter: 'c', retryAfterMs: MINUTE - 59 });

    expect((await store.take([limited], 100)).allowed).toBe(false);
    expect((await store.take([{ ...charge, key: 'late' }], MINUTE)).allowed).toBe(true);
  });
});

describe('createRateLimiter', () => {
  it('declares a window for every setting', () => {
    expect(Object.keys(LIMIT_WINDOWS_MS).sort()).toEqual(Object.keys(defaultRateLimits()).sort());
  });

  it('answers a refusal with a 429 and Retry-After in whole seconds, rounded up', async () => {
    const time = clock();
    const limiter = createRateLimiter({
      settings: settings({ readsPerUserMinute: 1 }),
      now: time.now,
    });
    const { request } = fakeRequest();
    const charges: LimitCharge[] = [{ limit: 'readsPerUserMinute', key: 'u' }];
    await limiter.take(request, charges);
    time.advance(500);
    const error = await refusal(limiter.take(request, charges));
    expect(error.statusCode).toBe(429);
    expect(error.code).toBe('too_many_requests');
    expect(error.retryAfterSeconds).toBe(60);
    time.advance(59_000);
    expect((await refusal(limiter.take(request, charges))).retryAfterSeconds).toBe(1);
    time.advance(500);
    await expect(limiter.take(request, charges)).resolves.toBeDefined();
  });

  it('names the longest wait when several limits refuse', async () => {
    const time = clock();
    const limiter = createRateLimiter({
      settings: settings({ runStartsPerUserMinute: 1, runStartsPerUserHour: 1 }),
      now: time.now,
    });
    const { request, warn } = fakeRequest();
    const who = { userId: 'u1', organizationId: 'o1' };
    await limiter.take(request, principalCharges('runStarts', who), who);
    const error = await refusal(limiter.take(request, principalCharges('runStarts', who), who));
    expect(error.retryAfterSeconds).toBe(3600);
    expect(warn).toHaveBeenCalledWith(
      {
        route: 'POST /api/v1/x',
        limit: 'runStartsPerUserHour',
        userId: 'u1',
        organizationId: 'o1',
      },
      'rate limit refused a request',
    );
  });

  it('logs refusals at a bounded rate and reports how many it left out', async () => {
    const time = clock();
    const limiter = createRateLimiter({
      settings: settings({ readsPerUserMinute: 1 }),
      now: time.now,
      logLinesPerMinute: 2,
    });
    const { request, warn } = fakeRequest();
    const charges: LimitCharge[] = [{ limit: 'readsPerUserMinute', key: 'u' }];
    await limiter.take(request, charges);
    for (let index = 0; index < 10; index += 1) await refusal(limiter.take(request, charges));
    expect(warn).toHaveBeenCalledTimes(2);

    time.advance(MINUTE);
    await limiter.take(request, charges);
    await refusal(limiter.take(request, charges));
    expect(warn).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenLastCalledWith(
      expect.objectContaining({ suppressedBefore: 8 }),
      'rate limit refused a request',
    );
  });
});

describe('principal keys', () => {
  it('keys a user within the organization and an organization by its id', () => {
    const charges = principalCharges('actionRequests', { userId: 'u1', organizationId: 'o1' });
    expect(charges).toEqual([
      { limit: 'actionRequestsPerUserMinute', key: '["user","o1","u1"]' },
      { limit: 'actionRequestsPerUserHour', key: '["user","o1","u1"]' },
      { limit: 'actionRequestsPerOrganizationHour', key: '["organization","o1"]' },
    ]);
  });

  it('gives messages and run starts and action requests a per-user hourly limit', () => {
    expect(PRINCIPAL_LIMITS.runStarts.map(([limit]) => limit)).toContain('runStartsPerUserHour');
    expect(PRINCIPAL_LIMITS.actionRequests.map(([limit]) => limit)).toContain(
      'actionRequestsPerUserHour',
    );
  });

  it('counts an interaction against its own minute and the hourly run-start budgets', () => {
    expect(principalCharges('interactions', { userId: 'u1', organizationId: 'o1' })).toEqual([
      { limit: 'interactionsPerUserMinute', key: '["user","o1","u1"]' },
      { limit: 'runStartsPerUserHour', key: '["user","o1","u1"]' },
      { limit: 'runStartsPerOrganizationHour', key: '["organization","o1"]' },
    ]);
    expect(RUN_START_HOURLY_LIMITS).toEqual([
      'runStartsPerUserHour',
      'runStartsPerOrganizationHour',
    ]);
  });
});
