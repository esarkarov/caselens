import type { Principal } from '@caselens/contracts';
import type { FastifyRequest, onRequestAsyncHookHandler } from 'fastify';

import type { RateLimitSettings } from '../config';
import { RateLimitedError, unauthenticated } from '../errors';
import { createMemoryStore, type CounterStore, type Receipt } from './store';

export { createMemoryStore, type CounterStore, type Receipt } from './store';

export type LimitName = keyof RateLimitSettings;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

export const LIMIT_WINDOWS_MS: Readonly<Record<LimitName, number>> = {
  signInFailuresPerEmailMinute: MINUTE_MS,
  signInAttemptsMinute: MINUTE_MS,
  runStartsPerUserMinute: MINUTE_MS,
  runStartsPerUserHour: HOUR_MS,
  runStartsPerOrganizationHour: HOUR_MS,
  interactionsPerUserMinute: MINUTE_MS,
  actionRequestsPerUserMinute: MINUTE_MS,
  actionRequestsPerUserHour: HOUR_MS,
  actionRequestsPerOrganizationHour: HOUR_MS,
  approvalDecisionsPerUserMinute: MINUTE_MS,
  roleChangesPerUserMinute: MINUTE_MS,
  streamOpensPerUserMinute: MINUTE_MS,
  readsPerUserMinute: MINUTE_MS,
};

type Scope = 'user' | 'organization';

/** The limits of each kind of authenticated request, and whom each one counts. */
export const PRINCIPAL_LIMITS = {
  runStarts: [
    ['runStartsPerUserMinute', 'user'],
    ['runStartsPerUserHour', 'user'],
    ['runStartsPerOrganizationHour', 'organization'],
  ],
  interactions: [
    ['interactionsPerUserMinute', 'user'],
    ['runStartsPerUserHour', 'user'],
    ['runStartsPerOrganizationHour', 'organization'],
  ],
  actionRequests: [
    ['actionRequestsPerUserMinute', 'user'],
    ['actionRequestsPerUserHour', 'user'],
    ['actionRequestsPerOrganizationHour', 'organization'],
  ],
  approvalDecisions: [['approvalDecisionsPerUserMinute', 'user']],
  roleChanges: [['roleChangesPerUserMinute', 'user']],
  streamOpens: [['streamOpensPerUserMinute', 'user']],
  reads: [['readsPerUserMinute', 'user']],
} as const satisfies Record<string, readonly (readonly [LimitName, Scope])[]>;

export type PrincipalLimit = keyof typeof PRINCIPAL_LIMITS;

/** The run-start budgets an interaction also counts against; given back when it starts no run. */
export const RUN_START_HOURLY_LIMITS = [
  'runStartsPerUserHour',
  'runStartsPerOrganizationHour',
] as const satisfies readonly LimitName[];

/**
 * What a route declares in its `config`: a kind of authenticated request, sign-in (which limits
 * itself), or why it has no limit.
 */
export type RouteRateLimit = PrincipalLimit | 'signIn' | { readonly exempt: string };

declare module 'fastify' {
  interface FastifyContextConfig {
    rateLimit?: RouteRateLimit;
  }
  interface FastifyRequest {
    /** What the limiter counted for this request, so that a route can give a part of it back. */
    rateLimitReceipt: Receipt | null;
  }
}

export interface LimitCharge {
  readonly limit: LimitName;
  readonly key: string;
}

export interface Refusal {
  readonly route: string;
  readonly limit: LimitName;
  readonly userId?: string;
  readonly organizationId?: string;
}

export interface RateLimiter {
  /** Counts the request against every charge, or against none and throws a `429`. */
  take(
    request: FastifyRequest,
    charges: readonly LimitCharge[],
    who?: Pick<Principal, 'userId' | 'organizationId'>,
  ): Promise<Receipt>;
  giveBack(receipt: Receipt, limits: readonly LimitName[]): Promise<void>;
}

export interface RateLimiterOptions {
  readonly settings: RateLimitSettings;
  readonly store?: CounterStore;
  readonly now?: () => number;
  /** Refusal log lines per minute; the rest are counted and reported with the next line. */
  readonly logLinesPerMinute?: number;
}

const DEFAULT_LOG_LINES_PER_MINUTE = 60;

const ownedKey = (scope: Scope, principal: Pick<Principal, 'userId' | 'organizationId'>) =>
  scope === 'user'
    ? JSON.stringify(['user', principal.organizationId, principal.userId])
    : JSON.stringify(['organization', principal.organizationId]);

export function principalCharges(
  kind: PrincipalLimit,
  principal: Pick<Principal, 'userId' | 'organizationId'>,
): LimitCharge[] {
  return PRINCIPAL_LIMITS[kind].map(([limit, scope]) => ({
    limit,
    key: ownedKey(scope, principal),
  }));
}

function isLimitName(value: string): value is LimitName {
  return Object.hasOwn(LIMIT_WINDOWS_MS, value);
}

export function createRateLimiter({
  settings,
  store = createMemoryStore(),
  now = Date.now,
  logLinesPerMinute = DEFAULT_LOG_LINES_PER_MINUTE,
}: RateLimiterOptions): RateLimiter {
  let logWindowStart = Number.NEGATIVE_INFINITY;
  let logLines = 0;
  let suppressed = 0;

  const logRefusal = (request: FastifyRequest, refusal: Refusal) => {
    const at = now();
    if (at >= logWindowStart + MINUTE_MS) {
      logWindowStart = at;
      logLines = 0;
    }
    if (logLines >= logLinesPerMinute) {
      suppressed += 1;
      return;
    }
    logLines += 1;
    request.log.warn(
      { ...refusal, ...(suppressed > 0 ? { suppressedBefore: suppressed } : {}) },
      'rate limit refused a request',
    );
    suppressed = 0;
  };

  return {
    async take(request, charges, who) {
      const taken = await store.take(
        charges.map(({ limit, key }) => ({
          counter: limit,
          key,
          max: settings[limit],
          windowMs: LIMIT_WINDOWS_MS[limit],
        })),
        now(),
      );
      if (taken.allowed) return taken.receipt;
      const limit = isLimitName(taken.counter) ? taken.counter : charges[0]?.limit;
      if (limit === undefined) throw new Error('A refused take names no limit');
      logRefusal(request, {
        route: `${request.method} ${request.routeOptions.url ?? ''}`,
        limit,
        ...(who ? { userId: who.userId, organizationId: who.organizationId } : {}),
      });
      throw new RateLimitedError(
        'Too many requests. Try again later.',
        Math.max(1, Math.ceil(taken.retryAfterMs / 1000)),
      );
    },

    giveBack(receipt, limits) {
      return store.giveBack(receipt, limits, now());
    },
  };
}

/** Runs after authentication and before the body is read: a refused request does no work. */
export function limitPrincipalRequests(limiter: RateLimiter): onRequestAsyncHookHandler {
  return async (request) => {
    const declared = request.routeOptions.config.rateLimit;
    if (declared === undefined || declared === 'signIn' || typeof declared !== 'string') return;
    const { principal } = request;
    if (!principal) throw unauthenticated();
    request.rateLimitReceipt = await limiter.take(
      request,
      principalCharges(declared, principal),
      principal,
    );
  };
}
