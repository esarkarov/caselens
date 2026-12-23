/** Fixed values shared by the Playwright config, the harness and the run tests. */

export const PORTS = { web: 3100, proxy: 4101, api: 4100 } as const;

export const WEB_ORIGIN = `http://127.0.0.1:${String(PORTS.web)}`;
export const HARNESS_URL = `http://127.0.0.1:${String(PORTS.proxy)}/__harness`;

/** Dedicated database: reset and seeded each time the harness starts. */
export const E2E_DATABASE = 'caselens_e2e';

export const MANAGER_EMAIL = 'manager@harbor.example';
export const SEED_PASSWORD = 'caselens-e2e-password';

/** One seeded case per test: a session allows one active run. */
export const CASES = {
  happy: 'HG-1001',
  streaming: 'HG-1002',
  drop: 'HG-1003',
  stop: 'HG-1004',
  keepalive: 'HG-1005',
  retry: 'HG-1006',
} as const;

const stalled = [CASES.streaming, CASES.drop, CASES.keepalive].map((ref) => `${ref}=stall`);

export const SCENARIOS = [...stalled, `${CASES.retry}=stall`].join(',');
/** After the restart the retried run is allowed to finish. */
export const SCENARIOS_FOR_RETRY = [...stalled, `${CASES.retry}=happy`].join(',');

const E2E_RATE_LIMIT = '100000';

/**
 * Every rate-limit setting of the API, far above what the run tests and journeys send (one
 * signed-in manager starts many runs a minute); a test that is about a limit lowers it.
 */
export const RATE_LIMITS: Readonly<Record<string, string>> = Object.fromEntries(
  [
    'RATE_LIMIT_SIGN_IN_FAILURES_PER_EMAIL_MINUTE',
    'RATE_LIMIT_SIGN_IN_ATTEMPTS_MINUTE',
    'RATE_LIMIT_RUN_STARTS_PER_USER_MINUTE',
    'RATE_LIMIT_RUN_STARTS_PER_USER_HOUR',
    'RATE_LIMIT_RUN_STARTS_PER_ORGANIZATION_HOUR',
    'RATE_LIMIT_INTERACTIONS_PER_USER_MINUTE',
    'RATE_LIMIT_ACTION_REQUESTS_PER_USER_MINUTE',
    'RATE_LIMIT_ACTION_REQUESTS_PER_USER_HOUR',
    'RATE_LIMIT_ACTION_REQUESTS_PER_ORGANIZATION_HOUR',
    'RATE_LIMIT_APPROVAL_DECISIONS_PER_USER_MINUTE',
    'RATE_LIMIT_ROLE_CHANGES_PER_USER_MINUTE',
    'RATE_LIMIT_STREAM_OPENS_PER_USER_MINUTE',
    'RATE_LIMIT_READS_PER_USER_MINUTE',
  ].map((name) => [name, E2E_RATE_LIMIT]),
);

/** The journey tests: a scripted proposal per case, on a database reset before each journey. */
export const JOURNEY_CASES = {
  lateDelivery: 'HG-1001',
  aboveLimit: 'HG-1002',
  accountAccess: 'HG-1003',
  missingFacts: 'HG-1004',
  /** Closed; its past is written by the reset (`apps/api/src/scripts/e2e-history.ts`). */
  closed: 'HG-1006',
} as const;

export const JOURNEY_SCENARIOS = [
  `${JOURNEY_CASES.lateDelivery}=propose-refund`,
  `${JOURNEY_CASES.aboveLimit}=propose-full-refund`,
  `${JOURNEY_CASES.accountAccess}=escalate`,
  `${JOURNEY_CASES.missingFacts}=missing-facts`,
].join(',');

export const USERS = {
  tier1: { email: 'tier1@harbor.example', name: 'Avery Tier1' },
  tier2: { email: 'tier2@harbor.example', name: 'Blake Tier2' },
  manager: { email: MANAGER_EMAIL, name: 'Casey Manager' },
  admin: { email: 'admin@harbor.example', name: 'Dana Admin' },
} as const;
