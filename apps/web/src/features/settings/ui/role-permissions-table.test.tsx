import type { ListPoliciesResponse } from '@caselens/contracts';
import { newId } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { RolePermissionsTable } from './role-permissions-table';

const versionOf = (
  version: number,
  status: 'active' | 'retired',
  tier1: number,
): ListPoliciesResponse['items'][number] => ({
  id: newId('policyVersion'),
  version,
  status,
  limits: {
    refundApprovalLimitMinor: { tier1, tier2: 50_000, manager: 1_000_000, admin: 0 },
  },
  createdAt: '2026-12-01T00:00:00.000Z',
});

function show(items: ListPoliciesResponse['items'] | null) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        items === null
          ? new Response(
              JSON.stringify({ error: { code: 'internal_error', message: 'x', requestId: 'r' } }),
              { status: 500, headers: { 'content-type': 'application/json' } },
            )
          : new Response(JSON.stringify({ items }), {
              headers: { 'content-type': 'application/json' },
            }),
      ),
    ),
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <RolePermissionsTable />
    </QueryClientProvider>,
  );
}

const cellsOf = (name: RegExp) =>
  within(screen.getByRole('row', { name }))
    .getAllByRole('cell')
    .map((cell) => cell.textContent);

describe('RolePermissionsTable', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the refund limits of the active policy as money, without a currency', async () => {
    show([versionOf(2, 'active', 5000), versionOf(1, 'retired', 9900)]);

    expect(await screen.findAllByText('Up to 500.00')).toHaveLength(2);
    expect(cellsOf(/^Refund an order without approval/)).toEqual([
      'Up to 50.00',
      'Up to 500.00',
      'Up to 10000.00',
      'No',
    ]);
    expect(screen.getByText(/In the currency of the order\./)).toBeInTheDocument();
  });

  it('says in words what each role may do', () => {
    show([versionOf(1, 'active', 5000)]);

    expect(cellsOf(/^Work on cases/)).toEqual([
      'Cases assigned to them',
      'Every case',
      'Every case',
      'No',
    ]);
    expect(cellsOf(/^Read the audit log/)).toEqual([
      'No',
      'No',
      'Yes',
      'Yes, without details or case content',
    ]);
  });

  it('says so when a role has no limit, or no policy is active', async () => {
    show([versionOf(1, 'active', 0)]);
    expect(await screen.findByText('Nothing')).toBeInTheDocument();
  });

  it('shows no amount while no policy is active', async () => {
    show([versionOf(1, 'retired', 5000)]);
    expect(await screen.findAllByText('Nothing')).toHaveLength(5);
  });

  it('never shows an amount it could not read', async () => {
    show(null);

    expect(await screen.findAllByText('Up to their limit')).toHaveLength(5);
    expect(await screen.findByText(/The amounts could not be loaded\./)).toBeInTheDocument();
  });

  it('lists what a role may do under its name on a narrow screen', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    show([versionOf(1, 'active', 5000)]);

    const tier1 = await screen.findByRole('region', { name: 'Tier 1 agent' });
    expect(await within(tier1).findByText('Up to 50.00')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
