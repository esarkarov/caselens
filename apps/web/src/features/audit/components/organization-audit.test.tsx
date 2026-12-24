import { newId, type AuditEntry, type Role } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { approvedRefund, type FakeCase } from '../fake-case';
import { OrganizationAudit } from './organization-audit';

type Answer = readonly [status: number, body: unknown];

const refused = (status: number, code: string): Answer => [
  status,
  { error: { code, message: 'Internal detail', requestId: 'r' } },
];
const page = (items: readonly AuditEntry[], nextCursor: string | null = null): Answer => [
  200,
  { items, nextCursor },
];

const org = globalThis.crypto.randomUUID();
const server: { role: Role; audit: (search: URLSearchParams) => Answer } = {
  role: 'manager',
  audit: () => page([]),
};
const searches: Record<string, string>[] = [];
let fake: FakeCase;

function show() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <OrganizationAudit />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const table = () => screen.findByRole('table', { name: 'Audit entries of the organization' });
const status = () => screen.getByRole('status', { name: 'Audit log' });
const lastSearch = () => searches.at(-1);

describe('OrganizationAudit', () => {
  beforeEach(() => {
    fake = approvedRefund();
    searches.length = 0;
    server.role = 'manager';
    server.audit = () => page(fake.audit);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: Request) => {
        const { pathname, searchParams } = new URL(input.url);
        let answer: Answer;
        if (pathname === '/api/v1/me') {
          answer = [
            200,
            {
              principal: {
                userId: globalThis.crypto.randomUUID(),
                organizationId: org,
                role: server.role,
              },
              organization: { id: org, name: 'Harbor Goods', slug: 'harbor' },
            },
          ];
        } else if (pathname === '/api/v1/audit') {
          searches.push(Object.fromEntries(searchParams));
          answer = server.audit(searchParams);
        } else {
          return Promise.reject(new TypeError(`Unexpected request: ${pathname}`));
        }
        return Promise.resolve(
          new Response(JSON.stringify(answer[1]), {
            status: answer[0],
            headers: { 'content-type': 'application/json' },
          }),
        );
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows a manager each entry with its time, person, kind, case and details', async () => {
    show();

    const row = within(await table()).getByRole('row', { name: /Approval granted/ });
    expect(row.querySelector('time')).toHaveAttribute('datetime', '2026-12-14T09:00:20.000Z');
    expect(row.querySelector('time')).toHaveTextContent(/^14 Dec 2026, 09:00:20 UTC$/);
    expect(row).toHaveTextContent('Blair Tier2');
    expect(row).toHaveTextContent('Action: Refund');
    expect(within(row).getByRole('link', { name: 'Log and replay' })).toHaveAttribute(
      'href',
      `/cases/${fake.caseId}/log`,
    );
    expect(status()).toHaveTextContent('5 entries are shown, newest first.');
    expect(lastSearch()).toEqual({ limit: '25' });
  });

  it('names the system for an entry without a person, and keeps a type it does not know', async () => {
    const [first] = fake.audit;
    if (!first) throw new Error('The fake case has no audit entry');
    const system = { ...first, id: newId('audit'), type: 'case.archived', actor: null };
    server.audit = () => page([{ ...system, sessionId: null, caseId: null }]);
    show();

    const row = within(await table()).getByRole('row', { name: /case\.archived/ });
    expect(row).toHaveTextContent('System');
    expect(within(row).queryByRole('button')).toBeNull();
    expect(within(row).queryByRole('link')).toBeNull();
  });

  it('names a sign-in, a role change and a refused role change in plain words', async () => {
    const [first] = fake.audit;
    if (!first) throw new Error('The fake case has no audit entry');
    const entry = (type: string, details: AuditEntry['details']): AuditEntry => ({
      ...first,
      id: newId('audit'),
      type,
      sessionId: null,
      caseId: null,
      details,
    });
    server.audit = () =>
      page([
        entry('auth.signed_in', {}),
        entry('member.role_changed', { from: 'tier1', to: 'tier2' }),
        entry('member.role_change_refused', { reason: 'last_admin', from: 'admin', to: 'tier1' }),
        entry('member.role_change_refused', { reason: 'not_admin', to: 'manager' }),
      ]);
    show();
    const rows = within(await table());

    expect(rows.getByRole('row', { name: /Signed in/ })).toBeInTheDocument();
    expect(rows.getByRole('row', { name: /Role changed/ })).toHaveTextContent(
      /Role before: Tier 1.*Role asked for: Tier 2/,
    );
    const refusals = rows.getAllByRole('row', { name: /Role change refused/ });
    expect(refusals[0]).toHaveTextContent(
      /Reason: the organization must keep at least one administrator.*Role before: Administrator.*Role asked for: Tier 1/,
    );
    expect(refusals[1]).toHaveTextContent(
      /Reason: only an administrator may change roles.*Role asked for: Manager/,
    );
    expect(refusals[1]).not.toHaveTextContent('Role before');
  });

  it('names a type it does not know in plain words, with its code', async () => {
    const [first] = fake.audit;
    if (!first) throw new Error('The fake case has no audit entry');
    server.audit = () => page([{ ...first, id: newId('audit'), type: 'export.created' }]);
    show();

    expect(
      within(await table()).getByRole('row', { name: /Entry of another kind \(export\.created\)/ }),
    ).toBeInTheDocument();
  });

  it('offers the new kinds in the filter', async () => {
    show();
    await table();

    const kinds = within(screen.getByLabelText('What'))
      .getAllByRole('option')
      .map((option) => option.textContent);
    expect(kinds).toEqual(
      expect.arrayContaining(['Signed in', 'Role changed', 'Role change refused']),
    );
  });

  it('shows an administrator metadata only, without a link into a case', async () => {
    server.role = 'admin';
    server.audit = () => page(fake.audit.map((entry) => ({ ...entry, details: {} })));
    show();

    expect(await table()).toHaveTextContent('Approval granted');
    expect(await screen.findByText(/without details or case content/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Log and replay' })).toBeNull();
  });

  it.each(['tier1', 'tier2'] as const)(
    'tells a %s that the page is not for their role, and shows no empty list',
    async (role) => {
      server.role = role;
      server.audit = () => refused(403, 'forbidden');
      show();

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The audit log is not available for your role. Managers and administrators read it.',
      );
      expect(screen.queryByText(/No audit entry matches/)).toBeNull();
      expect(screen.queryByRole('form')).toBeNull();
    },
  );

  it('offers sign-in to a signed-out viewer', async () => {
    server.audit = () => refused(401, 'unauthenticated');
    show();

    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeInTheDocument();
  });

  it.each([400, 404, 500])('shows a %i as a problem, not as an empty list', async (code) => {
    server.audit = () => refused(code, 'internal_error');
    show();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(status()).toHaveTextContent('No entries are shown.');
    expect(screen.queryByText(/No audit entry matches/)).toBeNull();
  });

  it('says when it is loading and when nothing matches', async () => {
    server.audit = () => page([]);
    show();

    expect(status()).toHaveTextContent('Loading the audit log…');
    await waitFor(() => {
      expect(status()).toHaveTextContent('No audit entry matches.');
    });
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('filters by kind and time, and clears the filters', async () => {
    const user = show();
    await table();

    await user.selectOptions(screen.getByLabelText('What'), 'Action executed');
    fireEvent.change(screen.getByLabelText('From (UTC)'), {
      target: { value: '2026-12-14T08:00' },
    });
    fireEvent.change(screen.getByLabelText('Before (UTC)'), {
      target: { value: '2026-12-15T08:00' },
    });
    expect(searches).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => {
      expect(lastSearch()).toEqual({
        limit: '25',
        type: 'action.executed',
        from: '2026-12-14T08:00:00.000Z',
        to: '2026-12-15T08:00:00.000Z',
      });
    });

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByLabelText('What')).toHaveValue('');
    expect(screen.getByLabelText('From (UTC)')).toHaveValue('');
    expect(await table()).toBeInTheDocument();
  });

  it('narrows the list to one person or one case from a row, and back', async () => {
    const user = show();
    const row = within(await table()).getByRole('row', { name: /Approval granted/ });

    await user.click(
      within(row).getByRole('button', { name: 'Blair Tier2: show only this person' }),
    );
    expect(screen.getByText('Only entries of Blair Tier2.')).toBeInTheDocument();
    expect(status()).toHaveFocus();
    await waitFor(() => {
      expect(lastSearch()).toEqual({ limit: '25', actor: fake.approver.userId });
    });

    await user.click(screen.getByRole('button', { name: 'Show all again' }));
    expect(screen.queryByText('Only entries of Blair Tier2.')).toBeNull();

    const again = within(await table()).getByRole('row', { name: /Approval granted/ });
    await user.click(within(again).getByRole('button', { name: 'Only this case' }));
    await waitFor(() => {
      expect(lastSearch()).toEqual({ limit: '25', sessionId: fake.sessionId });
    });
  });

  it('loads older entries with the cursor it was given, with the keyboard', async () => {
    server.audit = (search) =>
      search.get('cursor') === null
        ? page(fake.audit.slice(0, 2), 'older')
        : page(fake.audit.slice(2));
    const user = show();
    expect(within(await table()).getAllByRole('rowheader')).toHaveLength(2);
    expect(status()).toHaveTextContent('2 entries are shown, newest first. Older ones follow.');

    screen.getByRole('button', { name: 'Load older entries' }).focus();
    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(status()).toHaveFocus();
    });
    expect(lastSearch()).toEqual({ limit: '25', cursor: 'older' });
    expect(within(await table()).getAllByRole('rowheader')).toHaveLength(5);
    expect(status()).toHaveTextContent('There are no older ones.');
    expect(screen.queryByRole('button', { name: 'Load older entries' })).toBeNull();
  });

  it('keeps the loaded entries when older ones fail', async () => {
    server.audit = (search) =>
      search.get('cursor') === null
        ? page(fake.audit.slice(0, 2), 'older')
        : refused(500, 'internal_error');
    const user = show();
    await user.click(await screen.findByRole('button', { name: 'Load older entries' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Older entries could not be loaded.',
    );
    expect(within(await table()).getAllByRole('rowheader')).toHaveLength(2);
  });
});
