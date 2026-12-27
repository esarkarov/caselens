import { describe, expect, it } from 'vitest';

import { MeResponse } from './platform';

/** The response as it was before the name. */
const EarlierMeResponse = MeResponse.pick({ principal: true, organization: true });

const person = {
  principal: { userId: 'user-1', organizationId: 'organization-1', role: 'tier2' },
  organization: { id: 'organization-1', name: 'Harbor Goods', slug: 'harbor' },
};

describe('MeResponse', () => {
  it('carries the name of the signed-in person', () => {
    expect(MeResponse.parse({ ...person, name: 'Tess Tier' }).name).toBe('Tess Tier');
  });

  it('is read by an earlier web, which drops the name', () => {
    expect(EarlierMeResponse.parse({ ...person, name: 'Tess Tier' })).toEqual(person);
  });

  it('is read from an earlier API, which sends no name', () => {
    expect(MeResponse.parse(person)).toEqual(person);
  });

  it.each(['', 'x'.repeat(201), null])('refuses a name that no server sends', (name) => {
    expect(MeResponse.safeParse({ ...person, name }).success).toBe(false);
  });
});
