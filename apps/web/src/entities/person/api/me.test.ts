import { expect, it } from 'vitest';

import { personKeys } from './me';

it('keeps the value of the key, whatever its name in the code', () => {
  expect(personKeys.me()).toEqual(['navigation', 'me']);
});
