import { PACKAGE_NAME as CATALOG_PACKAGE } from '@caselens/catalog';
import { PACKAGE_NAME as CONTRACTS_PACKAGE } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { PACKAGE_NAME } from './index';

describe('@caselens/renderer public entry', () => {
  it('exposes its package marker', () => {
    expect(PACKAGE_NAME).toBe('@caselens/renderer');
  });

  it('resolves its workspace dependencies through their public exports', () => {
    expect([CATALOG_PACKAGE, CONTRACTS_PACKAGE]).toEqual([
      '@caselens/catalog',
      '@caselens/contracts',
    ]);
  });
});
