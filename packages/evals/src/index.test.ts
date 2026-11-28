import { PACKAGE_NAME as AGENT_PACKAGE } from '@caselens/agent';
import { PACKAGE_NAME as CATALOG_PACKAGE } from '@caselens/catalog';
import { PACKAGE_NAME as CONTRACTS_PACKAGE } from '@caselens/contracts';
import { PACKAGE_NAME as FIXTURES_PACKAGE } from '@caselens/fixtures';
import { describe, expect, it } from 'vitest';

import { PACKAGE_NAME } from './index';

describe('@caselens/evals public entry', () => {
  it('exposes its package marker', () => {
    expect(PACKAGE_NAME).toBe('@caselens/evals');
  });

  it('resolves its workspace dependencies through their public exports', () => {
    expect([AGENT_PACKAGE, CATALOG_PACKAGE, CONTRACTS_PACKAGE, FIXTURES_PACKAGE]).toEqual([
      '@caselens/agent',
      '@caselens/catalog',
      '@caselens/contracts',
      '@caselens/fixtures',
    ]);
  });
});
