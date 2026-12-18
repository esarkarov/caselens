import { newId, type Role } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CaseList } from './case-list';

const url = { search: '' };
const replace = vi.fn((href: string) => {
  url.search = new URL(href, 'http://localhost').search;
});
vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(url.search),
  useRouter: () => ({ replace }),
}));

const id = newId('case');
const item = {
  id,
  externalRef: 'HG-1001',
  type: 'late_delivery',
  status: 'open',
  assigneeUserId: null,
  orderRef: 'ORD-1',
  customerRef: 'CUS-1',
  subject: 'Where is my order?',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

function show(status: number, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(
        new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    ),
  );
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <CaseList />
    </QueryClientProvider>,
  );
}

const failure = (code: string) => ({ error: { code, message: 'no', requestId: 'r' } });

describe('CaseList', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('links every case to its workspace', async () => {
    show(200, { items: [item], nextCursor: null });

    const link = await screen.findByRole('link', { name: 'HG-1001: Where is my order?' });

    expect(link).toHaveAttribute('href', `/cases/${id}`);
    expect(screen.getByRole('list', { name: 'Cases' })).toHaveTextContent('late delivery · open');
  });

  it('says when there is nothing to show', async () => {
    show(200, { items: [], nextCursor: null });

    expect(await screen.findByText('There are no cases for you.')).toBeInTheDocument();
  });

  it('offers sign-in to a signed-out viewer', async () => {
    show(401, failure('unauthenticated'));

    expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/sign-in',
    );
  });

  it('explains that a role has no access', async () => {
    show(403, failure('forbidden'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Your role has no access to this.');
  });
});

describe('CaseList: assigned to me', () => {
  type Row = Omit<typeof item, 'assigneeUserId'> & { assigneeUserId: string | null };
  const userId = globalThis.crypto.randomUUID();
  const otherUserId = globalThis.crypto.randomUUID();
  const org = globalThis.crypto.randomUUID();
  const mine: Row = { ...item, id: newId('case'), externalRef: 'HG-2001', assigneeUserId: userId };
  const theirs: Row = {
    ...item,
    id: newId('case'),
    externalRef: 'HG-2002',
    assigneeUserId: otherUserId,
  };
  const server: {
    role: Role;
    meStatus: number;
    meHeld: Promise<undefined> | null;
    cases: Row[];
    requested: string[];
  } = { role: 'tier2', meStatus: 200, meHeld: null, cases: [], requested: [] };

  const json = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });

  async function answer(request: Request) {
    const { pathname, search, searchParams } = new URL(request.url);
    server.requested.push(pathname + search);
    if (pathname === '/api/v1/me') {
      if (server.meHeld) await server.meHeld;
      if (server.meStatus !== 200) return json(server.meStatus, failure('unauthenticated'));
      return json(200, {
        principal: { userId, organizationId: org, role: server.role },
        organization: { id: org, name: 'Harbor Goods', slug: 'harbor' },
      });
    }
    if (server.role === 'admin') return json(403, failure('forbidden'));
    const assignee = searchParams.get('assignee');
    const items = server.cases.filter(
      (candidate) => assignee === null || candidate.assigneeUserId === assignee,
    );
    return json(200, { items, nextCursor: null });
  }

  function open(search: string) {
    url.search = search;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = () => (
      <QueryClientProvider client={client}>
        <CaseList />
      </QueryClientProvider>
    );
    const { rerender } = render(view());
    return {
      navigated: () => {
        rerender(view());
      },
    };
  }

  const caseRequests = () => server.requested.filter((path) => path.startsWith('/api/v1/cases'));

  beforeEach(() => {
    url.search = '';
    replace.mockClear();
    server.role = 'tier2';
    server.meStatus = 200;
    server.meHeld = null;
    server.cases = [mine, theirs];
    server.requested = [];
    vi.stubGlobal('fetch', vi.fn(answer));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(['tier2', 'manager'] as const)(
    'shows a %s every case, with the toggle off, until they turn it on',
    async (role) => {
      server.role = role;
      open('');

      const toggle = await screen.findByRole('button', { name: 'Assigned to me' });
      expect(toggle).toHaveAttribute('aria-pressed', 'false');
      expect(screen.getByRole('status')).toHaveTextContent('Showing every case you can see.');
      expect(await screen.findByRole('link', { name: /HG-2002/ })).toBeInTheDocument();
      expect(screen.getByRole('list', { name: 'Cases' })).toBeInTheDocument();
      expect(caseRequests()).toEqual(['/api/v1/cases?limit=100']);
    },
  );

  it('turns the filter on with the keyboard by putting it in the URL', async () => {
    open('');
    const toggle = await screen.findByRole('button', { name: 'Assigned to me' });

    const user = userEvent.setup();
    await user.tab();
    expect(toggle).toHaveFocus();
    await user.keyboard(' ');

    expect(replace).toHaveBeenCalledExactlyOnceWith('/cases?assigned=me', { scroll: false });
  });

  it.each(['tier2', 'manager'] as const)(
    'asks the server for the cases assigned to the %s when the URL holds the filter',
    async (role) => {
      server.role = role;
      open('?assigned=me');

      const list = await screen.findByRole('list', { name: 'Cases assigned to you' });
      expect(list).toHaveTextContent('HG-2001');
      expect(list).not.toHaveTextContent('HG-2002');
      expect(screen.getByRole('button', { name: 'Assigned to me' })).toHaveAttribute(
        'aria-pressed',
        'true',
      );
      expect(screen.getByRole('status')).toHaveTextContent(
        'Showing only the cases assigned to you.',
      );
      expect(caseRequests()).toEqual([
        `/api/v1/cases?limit=100&assignee=${encodeURIComponent(userId)}`,
      ]);
    },
  );

  it('shows only what the server answers, never filtering rows itself', async () => {
    server.cases = [theirs];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const { pathname } = new URL(request.url);
        if (pathname === '/api/v1/cases') {
          server.requested.push(pathname);
          return json(200, { items: [theirs], nextCursor: null });
        }
        return answer(request);
      }),
    );
    open('?assigned=me');

    expect(await screen.findByRole('link', { name: /HG-2002/ })).toBeInTheDocument();
  });

  it('turns the filter off and reads every case again after the URL changes', async () => {
    const view = open('?assigned=me');
    await screen.findByRole('list', { name: 'Cases assigned to you' });

    await userEvent.setup().click(screen.getByRole('button', { name: 'Assigned to me' }));
    expect(replace).toHaveBeenCalledExactlyOnceWith('/cases', { scroll: false });
    view.navigated();

    expect(await screen.findByRole('list', { name: 'Cases' })).toHaveTextContent('HG-2002');
    expect(screen.getByRole('button', { name: 'Assigned to me' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(caseRequests()).toEqual([
      `/api/v1/cases?limit=100&assignee=${encodeURIComponent(userId)}`,
      '/api/v1/cases?limit=100',
    ]);
  });

  it('says when no case is assigned to the person', async () => {
    server.cases = [theirs];
    open('?assigned=me');

    expect(await screen.findByText('No case is assigned to you.')).toBeInTheDocument();
  });

  it('gives a tier 1 agent no toggle and says that they already see only their cases', async () => {
    server.role = 'tier1';
    open('?assigned=me');

    expect(
      await screen.findByText('As a tier 1 agent you see only the cases assigned to you.'),
    ).toBeInTheDocument();
    await screen.findByRole('list', { name: 'Cases' });
    expect(screen.queryByRole('button', { name: 'Assigned to me' })).toBeNull();
    expect(caseRequests()).toEqual(['/api/v1/cases?limit=100']);
  });

  it('gives an admin no toggle and the refusal the server gives', async () => {
    server.role = 'admin';
    open('?assigned=me');

    expect(await screen.findByRole('alert')).toHaveTextContent('Your role has no access to this.');
    expect(screen.queryByRole('button', { name: 'Assigned to me' })).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('waits for the signed-in person before asking for their cases', async () => {
    const held = Promise.withResolvers<undefined>();
    server.meHeld = held.promise;
    open('?assigned=me');

    expect(screen.getByText('Loading cases…')).toBeInTheDocument();
    await vi.waitFor(() => {
      expect(server.requested).toEqual(['/api/v1/me']);
    });
    held.resolve(undefined);

    await screen.findByRole('list', { name: 'Cases assigned to you' });
    expect(caseRequests()).toEqual([
      `/api/v1/cases?limit=100&assignee=${encodeURIComponent(userId)}`,
    ]);
  });

  it('explains a failed read of the signed-in person and asks for no case', async () => {
    server.meStatus = 401;
    open('?assigned=me');

    expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/sign-in',
    );
    expect(caseRequests()).toEqual([]);
  });
});
