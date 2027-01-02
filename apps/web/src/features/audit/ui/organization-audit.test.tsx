import { newId, type AuditEntry, type Role } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { approvedRefund, type FakeCase } from '../testing/fake-case';
import { AuditFilters } from './audit-filters';
import { OrganizationAudit } from './organization-audit';

vi.mock('next/navigation', async () => (await import('../testing/fake-address')).fakeNavigation());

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
const server: { role: Role; audit: (search: URLSearchParams) => Answer | Promise<Answer> } = {
  role: 'manager',
  audit: () => page([]),
};
const searches: Record<string, string>[] = [];
let fake: FakeCase;

let client: QueryClient;

function show() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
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
    window.history.replaceState(null, '', '/');
    server.role = 'manager';
    server.audit = () => page(fake.audit);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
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
          answer = await server.audit(searchParams);
        } else {
          throw new TypeError(`Unexpected request: ${pathname}`);
        }
        return new Response(JSON.stringify(answer[1]), {
          status: answer[0],
          headers: { 'content-type': 'application/json' },
        });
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
      /Role before: Tier 1 agent.*Role asked for: Tier 2 agent/,
    );
    const refusals = rows.getAllByRole('row', { name: /Role change refused/ });
    expect(refusals[0]).toHaveTextContent(
      /Reason: the organization must keep at least one administrator.*Role before: Administrator.*Role asked for: Tier 1 agent/,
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

  it('says when it is loading and when nothing is recorded', async () => {
    server.audit = () => page([]);
    show();

    expect(status()).toHaveTextContent('Loading the audit log…');
    const bars = status().nextElementSibling;
    expect(bars).toHaveAttribute('aria-hidden', 'true');
    await waitFor(() => {
      expect(status()).toHaveTextContent('Nothing is recorded yet.');
    });
    expect(bars).not.toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Clear filters' })).toHaveLength(1);
  });

  it('says when nothing matches the filters, and offers to clear them there', async () => {
    window.history.replaceState(null, '', '?type=action.executed');
    server.audit = (search) => page(search.get('type') === null ? fake.audit : []);
    const user = show();

    await waitFor(() => {
      expect(status()).toHaveTextContent('No entry matches these filters.');
    });
    expect(screen.getByRole('list', { name: 'Active filters' })).toHaveTextContent(
      'What: Action executed.',
    );
    const [, second] = screen.getAllByRole('button', { name: 'Clear filters' });
    await user.click(second ?? document.body);

    expect(await table()).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Active filters' })).toBeNull();
    expect(window.location.search).toBe('');
  });

  it('tells the three records apart', () => {
    show();

    const records = within(screen.getByRole('list', { name: 'The three records' }));
    expect(records.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Audit log: who did what, and when. This page.',
      'Case log: what the server did in one case.',
      'Replay: what the case view showed at each step of that log.',
    ]);
  });

  it('keeps the filters in the address, so a reload and Back find them again', async () => {
    const user = show();
    await table();
    await user.selectOptions(screen.getByLabelText('What'), 'Action executed');
    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    expect(window.location.search).toBe('?type=action.executed');

    cleanup();
    searches.length = 0;
    show();
    await table();
    expect(screen.getByLabelText('What')).toHaveValue('action.executed');
    expect(searches).toEqual([{ limit: '25', type: 'action.executed' }]);

    window.history.back();
    await waitFor(() => {
      expect(screen.getByLabelText('What')).toHaveValue('');
    });
    expect(screen.queryByRole('list', { name: 'Active filters' })).toBeNull();
  });

  it('keeps the ids of an entry closed until somebody opens them', async () => {
    const user = show();
    const row = within(await table()).getByRole('row', { name: /Approval granted/ });
    const ids = row.querySelector('details');
    expect(ids).not.toHaveAttribute('open');

    await user.click(within(row).getByText('Technical details'));
    expect(ids).toHaveAttribute('open');
    const entry = fake.audit.find(({ type }) => type === 'approval.approved');
    expect(ids).toHaveTextContent(`Subject: approval ${entry?.subjectId ?? ''}`);
    expect(ids).toHaveTextContent(`Request: ${entry?.requestId ?? ''}`);
  });

  it('shows the same entries as a list on a narrow screen', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    show();

    const list = await screen.findByRole('list', { name: 'Audit entries of the organization' });
    expect(screen.queryByRole('table')).toBeNull();
    const [newest] = within(list).getAllByRole('listitem');
    expect(newest).toHaveTextContent(
      /14 Dec 2026, 09:00:21 UTC.*Avery Tier1.*Action executed.*Log and replay.*Action: Refund/,
    );
  });

  it('asks again after a load error', async () => {
    server.audit = () => refused(500, 'internal_error');
    const user = show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The audit log could not be loaded.',
    );

    server.audit = () => page(fake.audit);
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await table()).toBeInTheDocument();
  });

  it('keeps the filters and puts the focus on the status when it asks again', async () => {
    window.history.replaceState(null, '', '?type=approval.approved');
    server.audit = () => refused(500, 'internal_error');
    const user = show();
    const button = await screen.findByRole('button', { name: 'Try again' });
    let answer: (value: Answer) => void = () => undefined;
    server.audit = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    searches.length = 0;

    await user.click(button);

    await waitFor(() => {
      expect(status()).toHaveTextContent('Loading the audit log…');
    });
    expect(status()).toHaveFocus();
    expect(searches).toEqual([{ limit: '25', type: 'approval.approved' }]);
    answer(page(fake.audit.filter(({ type }) => type === 'approval.approved')));

    await waitFor(() => {
      expect(status()).toHaveTextContent('1 entry is shown');
    });
    expect(status()).toHaveFocus();
    expect(screen.getByLabelText('What')).toHaveValue('approval.approved');
    expect(window.location.search).toBe('?type=approval.approved');
  });

  it.each([
    [400, 'validation_failed'],
    [401, 'unauthenticated'],
    [403, 'forbidden'],
    [404, 'not_found'],
  ])('offers no second try after a %i', async (code, name) => {
    server.audit = () => refused(code, name);
    show();

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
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

  it('adds no entry to the history for the filters that are already shown', async () => {
    window.history.replaceState(null, '', '?type=action.executed');
    const user = show();
    await table();
    const before = window.history.length;

    await user.click(screen.getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => {
      expect(status()).toHaveFocus();
    });
    expect(window.history.length).toBe(before);
    expect(window.location.search).toBe('?type=action.executed');
    expect(searches).toHaveLength(1);
  });

  it('leaves out what the server would refuse in an address', async () => {
    window.history.replaceState(null, '', '?type=&from=yesterday&to=2026-12-15T08:00:00.000Z');
    show();
    await table();

    expect(searches).toEqual([{ limit: '25', to: '2026-12-15T08:00:00.000Z' }]);
    expect(screen.getByLabelText('From (UTC)')).toHaveValue('');
    expect(screen.getByLabelText('Before (UTC)')).toHaveValue('2026-12-15T08:00');
  });

  it('keeps a kind it does not know as a choice, and sends whole minutes', async () => {
    window.history.replaceState(null, '', '?type=case.archived&from=2026-12-14T08:00:30.000Z');
    const user = show();
    await table();
    expect(screen.getByLabelText('What')).toHaveValue('case.archived');
    expect(screen.getByLabelText('From (UTC)')).toHaveValue('2026-12-14T08:00');

    await user.click(screen.getByRole('button', { name: 'Apply filters' }));

    await waitFor(() => {
      expect(lastSearch()).toEqual({
        limit: '25',
        type: 'case.archived',
        from: '2026-12-14T08:00:00.000Z',
      });
    });
  });

  it('clears what was typed but never applied', async () => {
    const user = show();
    await table();
    await user.selectOptions(screen.getByLabelText('What'), 'Action executed');
    fireEvent.change(screen.getByLabelText('From (UTC)'), {
      target: { value: '2026-12-14T08:00' },
    });

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByLabelText('What')).toHaveValue('');
    expect(screen.getByLabelText('From (UTC)')).toHaveValue('');

    await user.click(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => {
      expect(status()).toHaveFocus();
    });
    expect(window.location.search).toBe('');
    expect(searches).toHaveLength(1);
  });

  it('refuses a year above 9999 with a reason, in the browser and in the schema', async () => {
    const user = show();
    await table();
    const from = screen.getByLabelText<HTMLInputElement>('From (UTC)');
    const before = screen.getByLabelText<HTMLInputElement>('Before (UTC)');
    fireEvent.change(before, { target: { value: '10000-01-01T00:00' } });
    expect([from.max, before.max]).toEqual(['9999-12-31T23:59', '9999-12-31T23:59']);
    expect(before.form).not.toBeNull();

    // As if the browser had not checked `max`.
    fireEvent.submit(before.form ?? document.body);

    expect((await screen.findByRole('alert')).textContent).toBe(
      'Enter a date up to the year 9999.',
    );
    await waitFor(() => {
      expect(before).toHaveFocus();
    });
    expect(before).toHaveAttribute('aria-invalid', 'true');
    expect(before).toHaveAccessibleDescription('Enter a date up to the year 9999.');
    expect(before).toHaveValue('10000-01-01T00:00');
    expect(from).not.toHaveAttribute('aria-invalid');
    expect(window.location.search).toBe('');
    expect(searches).toHaveLength(1);

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(before).toHaveValue('');
  });

  it('has the filters in the HTML of the server', () => {
    const page = document.createElement('div');
    page.innerHTML = renderToString(
      <AuditFilters
        initial={{ type: 'action.executed', from: '2026-12-14T08:00:00.000Z' }}
        onApply={vi.fn()}
        onClear={vi.fn()}
      />,
    );

    expect(within(page).getByLabelText('What')).toHaveValue('action.executed');
    expect(within(page).getByLabelText('From (UTC)')).toHaveValue('2026-12-14T08:00');
    expect(within(page).getByLabelText('Before (UTC)')).toHaveValue('');
  });

  it('narrows the list to one person or one case from a row, and back', async () => {
    const user = show();
    const row = within(await table()).getByRole('row', { name: /Approval granted/ });

    await user.click(within(row).getByRole('button', { name: 'Only this person: Blair Tier2' }));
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

  it('says on the button that older entries load, and keeps the focus there', async () => {
    const answer = Promise.withResolvers<Answer>();
    server.audit = (search) =>
      search.get('cursor') === null ? page(fake.audit.slice(0, 2), 'older') : answer.promise;
    const user = show();
    await user.dblClick(await screen.findByRole('button', { name: 'Load older entries' }));

    const button = screen.getByRole('button', { name: 'Loading older entries…' });
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(searches).toHaveLength(2);
    answer.resolve(page(fake.audit.slice(2)));
    await waitFor(() => {
      expect(status()).toHaveFocus();
    });
  });

  it('keeps the entries when a later read fails, and asks once for two fast clicks', async () => {
    show();
    await table();
    server.audit = () => refused(500, 'internal_error');
    await act(() => client.invalidateQueries());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Warning: The audit log could not be refreshed, so this list may be out of date.',
    );
    expect(within(await table()).getAllByRole('rowheader')).toHaveLength(fake.audit.length);
    server.audit = () => page(fake.audit);
    searches.length = 0;
    const button = screen.getByRole('button', { name: 'Try again' });

    act(() => {
      button.click();
      button.click();
    });

    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
    });
    expect(searches).toHaveLength(1);
    expect(document.body).toHaveFocus();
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
