import { PACKAGE_NAME as CONTRACTS_PACKAGE } from '@caselens/contracts';
import { describe, expect, it } from 'vitest';

import { PACKAGE_NAME } from './index';

describe('@caselens/fixtures public entry', () => {
  it('exposes its package marker', () => {
    expect(PACKAGE_NAME).toBe('@caselens/fixtures');
  });

  it('resolves its workspace dependencies through their public exports', () => {
    expect([CONTRACTS_PACKAGE]).toEqual(['@caselens/contracts']);
  });
});
