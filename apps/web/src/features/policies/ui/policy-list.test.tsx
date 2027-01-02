import { newId, type PolicyVersionSummary, type RoleLimits } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { policyKeys } from '@/entities/policy';
import { formatMinor } from '@/shared/utils/money';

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
const lateDelivery = {
  id: newId('policyClause'),
  clauseKey: 'LD-1',
  title: 'Late delivery refund',
  text: 'Refund the shipping fee when a parcel is late.',
  appliesTo: ['late_delivery', 'a_type_of_tomorrow'],
};

const server: {
  status: number;
  clausesStatus: number;
  versions: PolicyVersionSummary[];
  clauses: Record<string, (typeof lateDelivery)[]>;
  requested: string[];
  held: Promise<undefined> | null;
} = { status: 200, clausesStatus: 200, versions: [], clauses: {}, requested: [], held: null };

const version = (
  id: string,
  number: number,
  status: PolicyVersionSummary['status'],
  limits = randomLimits(),
): PolicyVersionSummary => ({
  id,
  version: number,
  status,
  limits: { refundApprovalLimitMinor: limits },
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

async function answer(request: Request) {
  const { pathname } = new URL(request.url);
  server.requested.push(pathname);
  if (server.held) await server.held;
  if (server.status !== 200) {
    const code =
      server.status === 401 ? 'unauthenticated' : server.status === 403 ? 'forbidden' : 'internal';
    return reply(server.status, failure(code));
  }
  if (pathname === '/api/v1/policies') return reply(200, { items: server.versions });
  if (server.clausesStatus !== 200) return reply(server.clausesStatus, failure('internal_error'));
  const found = server.versions.find((item) => pathname === `/api/v1/policies/${item.id}`);
  if (!found) return reply(404, failure('not_found'));
  return reply(200, { ...found, clauses: server.clauses[found.id] ?? [] });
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

const limitsTable = () => screen.findByRole('table', { name: 'Refund limits, version 2' });

const rowsOf = (table: HTMLElement) =>
  within(table)
    .getAllByRole('row')
    .slice(1)
    .map((row) => row.textContent);

const shown = (limits: RoleLimits) => [
  `Tier 1 agent${formatMinor(limits.tier1, null)}`,
  `Tier 2 agent${formatMinor(limits.tier2, null)}`,
  `Manager${formatMinor(limits.manager, null)}`,
  `Administrator${formatMinor(limits.admin, null)}`,
];

describe('PolicyList', () => {
  beforeEach(() => {
    server.status = 200;
    server.clausesStatus = 200;
    server.requested = [];
    server.held = null;
    server.versions = [version(activeId, 2, 'active'), version(retiredId, 1, 'retired')];
    server.clauses = { [activeId]: [lateDelivery] };
    vi.stubGlobal('fetch', vi.fn(answer));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the query keys the workspace used, so cached reads still match', () => {
    expect(policyKeys.list()).toEqual(['workspace', 'policies']);
    expect(policyKeys.version(activeId)).toEqual(['workspace', 'policies', activeId]);
  });

  it('says it is loading until the server answers', async () => {
    show();

    expect(screen.getByRole('status')).toHaveTextContent('Loading policies…');
    expect(await limitsTable()).toBeInTheDocument();
  });

  it('shows the version in force with its status and creation time in words', async () => {
    show();

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Version 2, in force' }),
    ).toBeInTheDocument();
    expect(screen.getByText('2 Dec 2026, 09:30 UTC')).toBeInTheDocument();
  });

  it('shows the limits as money, and names no currency because a policy holds none', async () => {
    server.versions = [
      version(activeId, 2, 'active', { tier1: 5000, tier2: 1, manager: 500_000, admin: 0 }),
    ];
    show();
    const table = await limitsTable();

    expect(rowsOf(table)).toEqual([
      'Tier 1 agent50.00',
      'Tier 2 agent0.01',
      'Manager5000.00',
      'AdministratorNone',
    ]);
    expect(
      screen.getByText(
        'Per order in total, with earlier refunds counted. In the currency of the order.',
      ),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/[$€£¥]|USD|EUR|GBP|minor unit/);
  });

  it.each(['USD', 'EUR', 'GBP'] as const)(
    'shows an amount that is right for an order in %s',
    async (currency) => {
      const [active] = server.versions as [PolicyVersionSummary];
      const { tier1 } = active.limits.refundApprovalLimitMinor;
      show();

      const [first] = rowsOf(await limitsTable());
      expect(`${String(first)} ${currency}`).toBe(`Tier 1 agent${formatMinor(tier1, currency)}`);
    },
  );

  it('shows no table when a role has no limit in the answer', async () => {
    const broken = version(activeId, 2, 'active');
    const withoutTier2 = { ...broken.limits.refundApprovalLimitMinor, tier2: undefined };
    server.versions = [
      { ...broken, limits: { refundApprovalLimitMinor: withoutTier2 as unknown as RoleLimits } },
    ];
    show();

    expect(await screen.findByRole('alert')).toHaveTextContent('The policies could not be loaded.');
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows a changed limit after the server changes it, so the server is the only source', async () => {
    const client = show();
    const table = await limitsTable();
    const [active, ...others] = server.versions as [PolicyVersionSummary, PolicyVersionSummary];
    const before = active.limits.refundApprovalLimitMinor;
    expect(rowsOf(table)).toEqual(shown(before));

    const after = { ...before, tier2: before.tier2 + 1 + randomLimit() };
    server.versions = [{ ...active, limits: { refundApprovalLimitMinor: after } }, ...others];
    await client.invalidateQueries({ queryKey: policyKeys.list() });

    await waitFor(() => {
      expect(rowsOf(table)).toEqual(shown(after));
    });
  });

  it('says what the server checks and what a person decides', async () => {
    show();

    expect(
      await screen.findByText(
        'The server checks the refund limits. Whether a clause applies is for a person to decide.',
      ),
    ).toBeInTheDocument();
  });

  it('reads the clauses in force from the server and shows each one whole, as policy', async () => {
    show();

    const clauses = await screen.findByRole('group', { name: 'Policy' });
    const [clause] = within(clauses).getAllByRole('listitem');
    expect(within(clauses).getAllByRole('listitem')).toHaveLength(1);
    expect(clause).toHaveClass('border-double');
    expect(within(clause as HTMLElement).getByText('LD-1')).toHaveClass('font-mono');
    expect(
      within(clause as HTMLElement).getByRole('heading', { name: 'Late delivery refund' }),
    ).toBeInTheDocument();
    expect(clause).toHaveTextContent('Refund the shipping fee when a parcel is late.');
    expect(clause).toHaveTextContent('Applies to: Late delivery, a type of tomorrow');
    expect(server.requested).toEqual(['/api/v1/policies', `/api/v1/policies/${activeId}`]);
  });

  it('never breaks a clause id across two lines (B99)', async () => {
    server.clauses = {
      [activeId]: [{ ...lateDelivery, title: 'Before LD-2 applies', text: 'See also LD-3.' }],
    };
    show();

    expect(await screen.findByText('LD-2')).toHaveClass('whitespace-nowrap');
    expect(screen.getByText('LD-3.')).toHaveClass('whitespace-nowrap');
  });

  it('cuts nothing of a clause of 4,000 characters', async () => {
    const text = `${'Unbreakable'.repeat(363)} <b>end</b>`.slice(-4000);
    server.clauses = { [activeId]: [{ ...lateDelivery, text }] };
    show();

    const words = await screen.findByText(text);
    expect(words.textContent).toHaveLength(4000);
    expect(words).toHaveClass('wrap-anywhere', 'whitespace-pre-wrap');
    expect(words.className).not.toMatch(/truncate|line-clamp|max-h|overflow/);
  });

  it('says when the clauses could not be loaded, keeps the limits, and loads them when asked', async () => {
    server.clausesStatus = 500;
    show();

    expect(await screen.findByRole('alert')).toHaveTextContent('The clauses could not be loaded.');
    expect(await limitsTable()).toBeInTheDocument();
    server.clausesStatus = 200;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('LD-1')).toBeInTheDocument();
  });

  describe('a version that is not in force', () => {
    it.each([
      ['retired', 'Version 1, retired'],
      ['draft', 'Version 1, draft'],
    ] as const)('is closed and named as %s', async (status, name) => {
      server.versions = [version(activeId, 2, 'active'), version(retiredId, 1, status)];
      show();
      await limitsTable();

      const section = screen.getByRole('region', { name });
      expect(section).toHaveTextContent('Not in force.');
      expect(within(section).queryByRole('table')).toBeNull();
      expect(screen.getAllByText(/, in force/)).toHaveLength(1);
    });

    it('opens with the keyboard and keeps saying that it is not in force', async () => {
      server.clauses = { [retiredId]: [{ ...lateDelivery, clauseKey: 'LD-0' }] };
      show();
      await limitsTable();
      const toggle = screen.getByRole('button', { name: 'Show version 1' });
      expect(toggle).toHaveAttribute('aria-expanded', 'false');

      toggle.focus();
      await userEvent.setup().keyboard('{Enter}');

      const section = screen.getByRole('region', { name: 'Version 1, retired' });
      expect(await within(section).findByText('LD-0')).toBeInTheDocument();
      expect(
        within(section).getByRole('table', { name: 'Refund limits, version 1' }),
      ).toBeInTheDocument();
      expect(section).toHaveTextContent('Not in force.');
      expect(screen.getByRole('button', { name: 'Hide version 1' })).toHaveAttribute(
        'aria-expanded',
        'true',
      );
    });

    it('is never promoted when no version is in force', async () => {
      server.versions = [version(retiredId, 1, 'retired')];
      show();

      expect(await screen.findByText('No policy version is in force.')).toBeInTheDocument();
      expect(screen.queryByRole('table')).toBeNull();
      expect(screen.getByRole('region', { name: 'Version 1, retired' })).toBeInTheDocument();
    });
  });

  it('says when a version has no clauses', async () => {
    server.clauses = {};
    show();

    expect(await screen.findByText('This version has no clauses.')).toBeInTheDocument();
  });

  it('offers no control that changes a policy', async () => {
    show();
    await limitsTable();

    expect(screen.getAllByRole('button').map((button) => button.textContent)).toEqual([
      'Show version 1',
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
    [500, 'The policies could not be loaded.'],
  ])('answers a %i without a table', async (status, words) => {
    server.status = status;
    show();

    expect(await screen.findByRole('alert')).toHaveTextContent(words);
    expect(screen.queryByRole('table')).toBeNull();
  });

  describe('after a failed load', () => {
    const again = () => screen.findByRole('button', { name: 'Try again' });
    const listReads = () => server.requested.filter((path) => path === '/api/v1/policies');

    it('keeps the focus, says that it is loading and moves the focus to the result', async () => {
      server.status = 500;
      show();
      const button = await again();
      const gate = Promise.withResolvers<undefined>();
      server.held = gate.promise;
      server.status = 200;

      await userEvent.setup().click(button);

      const loading = await screen.findByText('Loading policies…');
      expect(loading).toHaveAttribute('role', 'status');
      expect(document.body).not.toHaveFocus();
      expect(screen.queryByRole('alert')).toBeNull();
      gate.resolve(undefined);

      const heading = await screen.findByRole('heading', { name: 'Version 2, in force' });
      expect(heading).toHaveFocus();
    });

    it('announces a second failure, and the button is the next stop', async () => {
      server.status = 500;
      show();
      const first = await screen.findByRole('alert');
      const gate = Promise.withResolvers<undefined>();
      server.held = gate.promise;
      const user = userEvent.setup();
      await user.click(await again());

      await screen.findByText('Loading policies…');
      expect(listReads()).toHaveLength(2);
      gate.resolve(undefined);
      const button = await again();
      expect(screen.getByRole('alert')).not.toBe(first);
      expect(document.body).not.toHaveFocus();
      await user.tab();
      expect(button).toHaveFocus();
    });

    it.each([400, 401, 403, 404])('offers no second try after a %i', async (status) => {
      server.status = status;
      show();

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });

    it('takes no focus on a first load that works', async () => {
      show();

      await limitsTable();
      expect(document.body).toHaveFocus();
    });

    it('reads only the clauses again when only they failed, and keeps the focus', async () => {
      server.clausesStatus = 500;
      show();
      const button = await again();
      server.clausesStatus = 200;
      server.requested = [];

      await userEvent.setup().click(button);

      expect(await screen.findByText('LD-1')).toBeInTheDocument();
      await waitFor(() => {
        expect(screen.getByRole('heading', { name: 'Clauses' })).toHaveFocus();
      });
      expect(server.requested).toEqual([`/api/v1/policies/${activeId}`]);
    });

    it('offers no second try for clauses that do not exist', async () => {
      server.clausesStatus = 404;
      show();

      expect(await screen.findByRole('alert')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    });
  });

  describe('a later read', () => {
    const words = 'The policies could not be refreshed, so this page may be out of date.';

    it('keeps the policies when it fails, and asks once for two fast clicks', async () => {
      const client = show();
      await limitsTable();
      await screen.findByText('LD-1');
      server.status = 500;
      await act(() => client.invalidateQueries({ queryKey: policyKeys.list(), exact: true }));
      expect(await screen.findByRole('alert')).toHaveTextContent(`Warning: ${words}`);
      expect(await limitsTable()).toBeInTheDocument();
      server.status = 200;
      server.requested = [];
      const button = screen.getByRole('button', { name: 'Try again' });

      act(() => {
        button.click();
        button.click();
      });

      await waitFor(() => {
        expect(screen.queryByRole('alert')).toBeNull();
      });
      expect(server.requested).toEqual(['/api/v1/policies']);
      expect(await limitsTable()).toBeInTheDocument();
    });

    it('takes the policies off the page once the server refuses them', async () => {
      const client = show();
      await limitsTable();
      server.status = 403;
      await act(() => client.invalidateQueries({ queryKey: policyKeys.list(), exact: true }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Policies are not available for your role.',
      );
      expect(screen.queryByRole('table')).toBeNull();
    });
  });

  it('shows bars while it loads, which a screen reader does not hear and which move only if a person accepts motion', () => {
    show();

    const bars = screen.getByRole('status').nextElementSibling;
    expect(bars).toHaveAttribute('aria-hidden', 'true');
    expect(bars?.innerHTML).toContain('motion-safe:animate-skeleton');
    expect(bars?.innerHTML).not.toMatch(/(?<!motion-safe:)animate|transition/);
  });
});
