import { newId, type PolicyVersionSummary, type RoleLimits } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { policyKeys } from '../queries';
import { PolicyList } from './policy-list';

const randomLimit = () => 1 + Math.floor(Math.random() * 9_000_000);

const randomLimits = (): RoleLimits => ({
  tier1: randomLimit(),
  tier2: randomLimit(),
  manager: randomLimit(),
  admin: randomLimit(),
});

const activeId = newId('policyVersion');
const retiredId = newId('policyVersion');
const clauseId = newId('policyClause');

const server: {
  status: number;
  versions: PolicyVersionSummary[];
  requested: string[];
} = { status: 200, versions: [], requested: [] };

const version = (
  id: string,
  number: number,
  status: PolicyVersionSummary['status'],
): PolicyVersionSummary => ({
  id,
  version: number,
  status,
  limits: { refundApprovalLimitMinor: randomLimits() },
  createdAt: `2026-12-0${String(number)}T09:30:00.000Z`,
});

const reply = (status: number, body: unknown) =>
  Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    }),
  );

const failure = (code: string) => ({ error: { code, message: 'no', requestId: 'r' } });

function answer(request: Request) {
  const { pathname } = new URL(request.url);
  server.requested.push(pathname);
  if (server.status !== 200) {
    const code =
      server.status === 401 ? 'unauthenticated' : server.status === 403 ? 'forbidden' : 'internal';
    return reply(server.status, failure(code));
  }
  if (pathname === '/api/v1/policies') return reply(200, { items: server.versions });
  const found = server.versions.find((item) => pathname === `/api/v1/policies/${item.id}`);
  if (!found) return reply(404, failure('not_found'));
  return reply(200, {
    ...found,
    clauses:
      found.id === activeId
        ? [
            {
              id: clauseId,
              clauseKey: 'LD-1',
              title: 'Late delivery refund',
              text: 'Refund the shipping fee when a parcel is late.',
              appliesTo: ['late_delivery'],
            },
          ]
        : [],
  });
}

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <PolicyList />
    </QueryClientProvider>,
  );
  return client;
}

const limitsTable = () =>
  screen.findByRole('table', { name: 'Refund approval limit per role, in minor units' });

const cellsOf = (table: HTMLElement, versionNumber: number) =>
  within(
    within(table)
      .getByRole('rowheader', { name: `Version ${String(versionNumber)}` })
      .closest('tr') as HTMLElement,
  )
    .getAllByRole('cell')
    .map((cell) => cell.textContent);

const shown = (limits: RoleLimits) =>
  [limits.tier1, limits.tier2, limits.manager, limits.admin].map((value) =>
    value.toLocaleString('en'),
  );

describe('PolicyList', () => {
  beforeEach(() => {
    server.status = 200;
    server.requested = [];
    server.versions = [version(activeId, 2, 'active'), version(retiredId, 1, 'retired')];
    vi.stubGlobal('fetch', vi.fn(answer));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the query keys the workspace used, so cached reads still match', () => {
    expect(policyKeys.list()).toEqual(['workspace', 'policies']);
    expect(policyKeys.version(activeId)).toEqual(['workspace', 'policies', activeId]);
  });

  it('scrolls the limits sideways inside a named region the keyboard can reach', async () => {
    show();
    const table = await limitsTable();

    const region = screen.getByRole('region', {
      name: 'Refund approval limit per role, in minor units',
    });
    expect(region).toContainElement(table);
    expect(region).toHaveAttribute('tabindex', '0');
    expect(region).toHaveClass('overflow-x-auto');
  });

  it('says it is loading until the server answers', async () => {
    show();

    expect(screen.getByRole('status')).toHaveTextContent('Loading policies…');
    expect(await limitsTable()).toBeInTheDocument();
  });

  it('shows every version with the limits the server holds, per role, without a currency', async () => {
    show();
    const table = await limitsTable();

    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((cell) => cell.textContent),
    ).toEqual([
      'Version',
      'Status',
      'Created (UTC)',
      'Tier 1 agent',
      'Tier 2 agent',
      'Manager',
      'Administrator',
    ]);
    const [active, retired] = server.versions as [PolicyVersionSummary, PolicyVersionSummary];
    expect(cellsOf(table, 2)).toEqual([
      'Active',
      '2 Dec 2026, 09:30 UTC',
      ...shown(active.limits.refundApprovalLimitMinor),
    ]);
    expect(cellsOf(table, 1)).toEqual([
      'Retired',
      '1 Dec 2026, 09:30 UTC',
      ...shown(retired.limits.refundApprovalLimitMinor),
    ]);
    expect(table.textContent).not.toMatch(/[$€£¥]|USD|EUR|GBP/);
    expect(screen.getByText(/the server records no currency for a policy/)).toBeInTheDocument();
    expect(server.requested).toEqual(['/api/v1/policies']);
  });

  it('shows a changed limit after the server changes it, so the server is the only source', async () => {
    const client = show();
    const table = await limitsTable();
    const before = (server.versions[0] as PolicyVersionSummary).limits.refundApprovalLimitMinor;
    expect(cellsOf(table, 2).slice(2)).toEqual(shown(before));

    const after = { ...before, tier2: before.tier2 + 1 + randomLimit() };
    server.versions = [
      {
        ...(server.versions[0] as PolicyVersionSummary),
        limits: { refundApprovalLimitMinor: after },
      },
      ...server.versions.slice(1),
    ];
    await client.invalidateQueries({ queryKey: policyKeys.list() });

    await vi.waitFor(() => {
      expect(cellsOf(table, 2).slice(2)).toEqual(shown(after));
    });
  });

  it('opens the clauses of a version with the keyboard and reads them from the server', async () => {
    show();
    await limitsTable();
    const toggle = screen.getByRole('button', { name: 'Show the clauses of version 2' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');

    toggle.focus();
    await userEvent.setup().keyboard('{Enter}');

    expect(await screen.findByText('LD-1: Late delivery refund')).toBeInTheDocument();
    expect(screen.getByText('Refund the shipping fee when a parcel is late.')).toBeInTheDocument();
    expect(screen.getByText('Applies to: late_delivery')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hide the clauses of version 2' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(server.requested).toEqual(['/api/v1/policies', `/api/v1/policies/${activeId}`]);
  });

  it('says when a version has no clauses', async () => {
    show();
    await limitsTable();

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Show the clauses of version 1' }));

    expect(await screen.findByText('This version has no clauses.')).toBeInTheDocument();
  });

  it('offers no control that changes a policy', async () => {
    show();
    await limitsTable();

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Show the clauses of version 2',
      'Show the clauses of version 1',
    ]);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('spinbutton')).toBeNull();
  });

  it('says when the organization has no policy version', async () => {
    server.versions = [];
    show();

    expect(
      await screen.findByText('No policy version is recorded for your organization.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it.each([
    [403, 'Policies are not available for your role.'],
    [401, 'You are signed out.'],
    [500, 'Something went wrong. Reload the page to try again.'],
  ])('answers a %i without a table', async (status, words) => {
    server.status = status;
    show();

    expect(await screen.findByRole('alert')).toHaveTextContent(words);
    expect(screen.queryByRole('table')).toBeNull();
  });
});
