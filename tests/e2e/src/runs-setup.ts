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
