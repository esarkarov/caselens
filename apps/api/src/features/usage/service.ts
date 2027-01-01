import type { Principal, Role, UsageQuery, UsageResponse, UsageRow } from '@caselens/contracts';
import type { Database } from '@caselens/db';

import { shownMemberName } from '../../platform/member-name';
import { validationFailed } from '../../platform/errors';
import { selectUsageRows, type StoredUsageRow } from './repository';

/** The same cap as `UsageResponse.rows` in `contracts`. */
export const USAGE_ROWS_MAX = 5_000;

const SAFE_MAX = BigInt(Number.MAX_SAFE_INTEGER);

const narrowerRange = (message: string) =>
  validationFailed('Invalid request query', [{ path: '/from', message }]);

/** A sum that a JSON number would round is refused, never rounded. */
function exact(value: bigint): number {
  if (value > SAFE_MAX) {
    throw narrowerRange('A sum of this range is too large to report exactly; choose fewer days');
  }
  return Number(value);
}

/** Who sees whose usage: decision 3 of the owner's Phase 6 decisions (ADR 0013). */
function readsOnlyOwn(role: Role): boolean {
  switch (role) {
    case 'tier1':
    case 'tier2':
      return true;
    case 'manager':
    case 'admin':
      return false;
  }
}

interface Sums {
  runs: bigint;
  inputTokens: bigint;
  outputTokens: bigint;
  /** `null` once any run has no recorded cost. */
  costMicros: bigint | null;
  runsWithoutCost: bigint;
  testRuns: bigint;
}

const sumsOf = (row: StoredUsageRow): Sums => ({
  runs: BigInt(row.runs),
  inputTokens: BigInt(row.inputTokens),
  outputTokens: BigInt(row.outputTokens),
  costMicros:
    row.costMicros !== null && row.costedRuns === row.runs ? BigInt(row.costMicros) : null,
  runsWithoutCost: BigInt(row.runs) - BigInt(row.costedRuns),
  testRuns: BigInt(row.testRuns),
});

const add = (a: Sums, b: Sums): Sums => ({
  runs: a.runs + b.runs,
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  costMicros: a.costMicros === null || b.costMicros === null ? null : a.costMicros + b.costMicros,
  runsWithoutCost: a.runsWithoutCost + b.runsWithoutCost,
  testRuns: a.testRuns + b.testRuns,
});

const NO_RUNS: Sums = {
  runs: 0n,
  inputTokens: 0n,
  outputTokens: 0n,
  costMicros: 0n,
  runsWithoutCost: 0n,
  testRuns: 0n,
};

const reported = (sums: Sums) => ({
  runs: exact(sums.runs),
  inputTokens: exact(sums.inputTokens),
  outputTokens: exact(sums.outputTokens),
  costMicros: sums.costMicros === null ? null : exact(sums.costMicros),
  runsWithoutCost: exact(sums.runsWithoutCost),
  testRuns: exact(sums.testRuns),
});

const dayStart = (day: string) => new Date(`${day}T00:00:00.000Z`);

export function createUsageService(db: Database, { rowsMax = USAGE_ROWS_MAX } = {}) {
  return {
    async read(principal: Principal, query: UsageQuery): Promise<UsageResponse> {
      const stored = await selectUsageRows(db, principal.organizationId, {
        from: dayStart(query.from),
        to: dayStart(query.to),
        startedBy: readsOnlyOwn(principal.role) ? principal.userId : undefined,
        limit: rowsMax + 1,
      });
      if (stored.length > rowsMax) {
        throw narrowerRange(
          `The range holds more than ${rowsMax.toLocaleString('en')} rows; choose fewer days`,
        );
      }
      let totals = NO_RUNS;
      const rows = stored.map((row): UsageRow => {
        const sums = sumsOf(row);
        totals = add(totals, sums);
        return {
          userId: row.userId,
          name: shownMemberName(row.name),
          day: row.day,
          ...reported(sums),
        };
      });
      return { rows, totals: reported(totals) };
    },
  };
}

export type UsageService = ReturnType<typeof createUsageService>;
