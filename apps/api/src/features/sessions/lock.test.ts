import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

const FEATURES = path.resolve(import.meta.dirname, '..');
const OPENS_A_TRANSACTION = /\.transaction\s*[<(]/;

const filesOpeningTransactions = () =>
  readdirSync(FEATURES, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /(?<!\.test)\.ts$/.test(entry.name))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .filter((file) => OPENS_A_TRANSACTION.test(readFileSync(file, 'utf8')))
    .map((file) => path.relative(FEATURES, file).split(path.sep).join('/'))
    .sort();

// ADR 0011, session lock order. A file that appears here writes outside `inLockedTransaction`
// and has to show why that cannot meet another session writer. `audit/service.ts` locks only an
// audit dedupe key, last, and writes one audit row.
describe('transactions in feature code', () => {
  it('are opened only by the lock helper, a read-only snapshot and a nested savepoint', () => {
    expect(filesOpeningTransactions()).toEqual([
      'audit/service.ts',
      'datasets/repository.ts',
      'organizations/members.ts',
      'sessions/service.ts',
      'snapshots/service.ts',
    ]);
  });
});
