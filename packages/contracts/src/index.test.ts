import { describe, expect, it } from 'vitest';

import { PACKAGE_NAME } from './index';

describe('@caselens/contracts public entry', () => {
  it('exposes its package marker', () => {
    expect(PACKAGE_NAME).toBe('@caselens/contracts');
  });
});
