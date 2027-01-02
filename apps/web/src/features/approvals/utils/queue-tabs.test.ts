import { describe, expect, it } from 'vitest';

import { QUEUE_TABS, tabAddress, tabForStatus } from './queue-tabs';

describe('the tabs of the queue', () => {
  it('stand in a fixed order', () => {
    expect(QUEUE_TABS.map(({ label }) => label)).toEqual([
      'Waiting',
      'Approved',
      'Rejected',
      'Expired',
    ]);
  });

  it.each([
    ['pending', '/approvals'],
    ['approved', '/approvals?status=approved'],
    ['rejected', '/approvals?status=rejected'],
    ['expired', '/approvals?status=expired'],
  ] as const)('give %s an address that leads back to it', (status, address) => {
    expect(tabAddress(status)).toBe(address);
    const asked = new URL(address, 'https://caselens.test').searchParams.get('status');
    expect(tabForStatus(asked).status).toBe(status);
  });

  it.each(['', 'APPROVED', 'unknown'])('take the address status "%s" as Waiting', (asked) => {
    expect(tabForStatus(asked).status).toBe('pending');
  });
});
