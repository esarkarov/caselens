import { newId, type Role } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { casesQuery } from '@/entities/case';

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

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

function show(status: number, body: unknown) {
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(jsonResponse(status, body))),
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
    expect(link).toHaveTextContent(/^Where is my order\?$/);
    expect(screen.getByRole('table', { name: 'Cases' })).toHaveTextContent('Late delivery');
  });

  it('says when there is nothing to show', async () => {
    show(200, { items: [], nextCursor: null });

    expect(await screen.findByText('No case yet.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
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
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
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
    casesStatus: number;
    casesHeld: Promise<undefined> | null;
    cases: Row[];
    nextCursor: string | null;
    requested: string[];
  } = {
    role: 'tier2',
    meStatus: 200,
    meHeld: null,
    casesStatus: 200,
    casesHeld: null,
    cases: [],
    nextCursor: null,
    requested: [],
  };

  async function answer(request: Request) {
    const { pathname, search, searchParams } = new URL(request.url);
    server.requested.push(pathname + search);
    if (pathname === '/api/v1/me') {
      if (server.meHeld) await server.meHeld;
      if (server.meStatus !== 200) {
        return jsonResponse(server.meStatus, failure('unauthenticated'));
      }
      return jsonResponse(200, {
        principal: { userId, organizationId: org, role: server.role },
        organization: { id: org, name: 'Harbor Goods', slug: 'harbor' },
      });
    }
    if (server.casesHeld) await server.casesHeld;
    if (server.role === 'admin') return jsonResponse(403, failure('forbidden'));
    if (server.casesStatus !== 200) {
      return jsonResponse(server.casesStatus, failure('internal_error'));
    }
    const assignee = searchParams.get('assignee');
    const items = server.cases.filter(
      (candidate) => assignee === null || candidate.assigneeUserId === assignee,
    );
    return jsonResponse(200, { items, nextCursor: server.nextCursor });
  }

  function open(search = '') {
    url.search = search;
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const view = () => (
      <QueryClientProvider client={client}>
        <CaseList />
      </QueryClientProvider>
    );
    const { rerender } = render(view());
    return {
      client,
      navigated: () => {
        rerender(view());
      },
    };
  }

  const caseRequests = () => server.requested.filter((path) => path.startsWith('/api/v1/cases'));
  const toggleOf = () => screen.findByRole('switch', { name: 'Assigned to me' });

  beforeEach(() => {
    url.search = '';
    replace.mockClear();
    server.role = 'tier2';
    server.meStatus = 200;
    server.meHeld = null;
    server.casesStatus = 200;
    server.casesHeld = null;
    server.cases = [mine, theirs];
    server.nextCursor = null;
    server.requested = [];
    vi.stubGlobal('fetch', vi.fn(answer));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(['tier2', 'manager'] as const)(
    'shows a %s every case, with the switch off, until they turn it on',
    async (role) => {
      server.role = role;
      open();

      const toggle = await toggleOf();
      expect(toggle).not.toBeChecked();
      expect(toggle).toHaveTextContent('Off');
      expect(await screen.findByRole('link', { name: /HG-2002/ })).toBeInTheDocument();
      expect(screen.getByRole('table', { name: 'Cases' })).toBeInTheDocument();
      expect(caseRequests()).toEqual(['/api/v1/cases?limit=100']);
    },
  );

  it('turns the filter on with the keyboard by putting it in the URL', async () => {
    open();
    const toggle = await toggleOf();

    const user = userEvent.setup();
    await user.tab();
    expect(toggle).toHaveFocus();
    await user.keyboard(' ');

    expect(replace).toHaveBeenCalledExactlyOnceWith('/cases?assigned=me', { scroll: false });
  });

  it.each([
    { what: 'load', status: 200 },
    { what: 'fail to load', status: 500 },
  ])('keeps the focus on the switch while the narrowed cases $what', async ({ status }) => {
    const page = open();
    const toggle = await toggleOf();
    await screen.findByRole('link', { name: /HG-2002/ });
    act(() => {
      toggle.focus();
    });

    server.casesStatus = status;
    url.search = '?assigned=me';
    page.navigated();
    expect(screen.getByText('Loading cases…')).toBeInTheDocument();
    expect(toggle).toHaveFocus();

    await waitFor(() => {
      expect(screen.queryByText('Loading cases…')).not.toBeInTheDocument();
    });
    expect(toggle).toHaveFocus();
    expect(toggle).toBeChecked();
  });

  it.each(['tier2', 'manager'] as const)(
    'asks the server for the cases assigned to the %s when the URL holds the filter',
    async (role) => {
      server.role = role;
      open('?assigned=me');

      const table = await screen.findByRole('table', { name: 'Cases assigned to you' });
      expect(table).toHaveTextContent('HG-2001');
      expect(table).not.toHaveTextContent('HG-2002');
      expect(await toggleOf()).toBeChecked();
      expect(await toggleOf()).toHaveTextContent('On');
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
          return jsonResponse(200, { items: [theirs], nextCursor: null });
        }
        return answer(request);
      }),
    );
    open('?assigned=me');

    expect(await screen.findByRole('link', { name: /HG-2002/ })).toBeInTheDocument();
  });

  it('turns the filter off and reads every case again after the URL changes', async () => {
    const view = open('?assigned=me');
    await screen.findByRole('table', { name: 'Cases assigned to you' });

    await userEvent.setup().click(await toggleOf());
    expect(replace).toHaveBeenCalledExactlyOnceWith('/cases', { scroll: false });
    view.navigated();

    expect(await screen.findByRole('table', { name: 'Cases' })).toHaveTextContent('HG-2002');
    expect(await toggleOf()).not.toBeChecked();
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

  it('gives a tier 1 agent no switch and says that they already see only their cases', async () => {
    server.role = 'tier1';
    open('?assigned=me');

    expect(
      await screen.findByText('As a tier 1 agent you see only the cases assigned to you.'),
    ).toBeInTheDocument();
    await screen.findByRole('table', { name: 'Cases' });
    expect(screen.queryByRole('switch')).toBeNull();
    expect(caseRequests()).toEqual(['/api/v1/cases?limit=100']);
  });

  it('tells a tier 1 agent without cases that none is assigned to them', async () => {
    server.role = 'tier1';
    server.cases = [];
    open();

    expect(await screen.findByText('No case is assigned to you.')).toBeInTheDocument();
  });

  it('gives an admin no switch and the refusal the server gives', async () => {
    server.role = 'admin';
    open('?assigned=me');

    expect(await screen.findByRole('alert')).toHaveTextContent('Your role has no access to this.');
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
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

    await screen.findByRole('table', { name: 'Cases assigned to you' });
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

  describe('the count', () => {
    const inStatus = (status: string, count: number): Row[] =>
      Array.from({ length: count }, () => ({ ...mine, id: newId('case'), status }));

    it('counts the loaded cases by status, and leaves out a status without one', async () => {
      server.cases = [...inStatus('closed', 1), ...inStatus('open', 3), ...inStatus('pending', 2)];
      open();

      await screen.findByRole('table');
      expect(screen.getByRole('status')).toHaveTextContent(/^3 open, 2 pending, 1 closed$/);
    });

    it('says how many it counted when the server has more', async () => {
      server.cases = [...inStatus('open', 60), ...inStatus('resolved', 40)];
      server.nextCursor = 'more';
      open();

      await screen.findByRole('table');
      expect(screen.getByRole('status')).toHaveTextContent(
        /^Of the 100 cases loaded: 60 open, 40 resolved$/,
      );
    });

    it('claims nothing about more when a full page is all there is', async () => {
      server.cases = inStatus('open', 100);
      open();

      await screen.findByRole('table');
      expect(screen.getByRole('status')).toHaveTextContent(/^100 open$/);
    });
  });

  describe('a row', () => {
    const cellsOf = async (row: Partial<Row>) => {
      server.cases = [{ ...mine, ...row }];
      open();
      const table = await screen.findByRole('table');
      return within(table)
        .getAllByRole('cell')
        .map((cell) => cell.textContent);
    };

    it('has the reference first, then the subject, type, status and assignee, and no time (B119)', async () => {
      const cells = await cellsOf({ updatedAt: '2026-12-23T22:56:04.000Z' });

      expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
        'Case',
        'Subject',
        'Type',
        'Status',
        'Assignee',
      ]);
      expect(cells).toEqual(['HG-2001', 'Where is my order?', 'Late delivery', 'Open', 'You']);
    });

    it('keeps an order number in a subject on one line (B99)', async () => {
      await cellsOf({ subject: 'Where is order ORD-8F3A21 now?' });

      expect(screen.getByText('ORD-8F3A21')).toHaveClass('whitespace-nowrap');
      expect(screen.getByRole('link')).toHaveTextContent('Where is order ORD-8F3A21 now?');
    });

    it.each([
      ['open', 'Open'],
      ['pending', 'Pending'],
      ['resolved', 'Resolved'],
      ['closed', 'Closed'],
    ])('says %s in a word beside a shape', async (status, word) => {
      expect((await cellsOf({ status }))[3]).toBe(word);

      const cell = screen.getByRole('cell', { name: word });
      expect(cell.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
    });

    it('has a shape of its own for each status', async () => {
      server.cases = ['open', 'pending', 'resolved', 'closed'].map((status) => ({
        ...mine,
        id: newId('case'),
        status,
      }));
      open();
      const table = await screen.findByRole('table');

      const shapes = [...table.querySelectorAll('svg')].map((shape) => shape.innerHTML);
      expect(new Set(shapes).size).toBe(4);
    });

    it.each([
      ['You', userId],
      ['Assigned', otherUserId],
      ['Unassigned', null],
    ])('says %s without naming another person', async (word, assigneeUserId) => {
      expect((await cellsOf({ assigneeUserId }))[4]).toBe(word);
    });

    it('has one link, and shows a very long subject whole', async () => {
      const subject = `${'Unbreakable'.repeat(60)} end`;
      server.cases = [{ ...mine, subject }];
      open();

      const link = await screen.findByRole('link');
      expect(link).toHaveTextContent(subject);
      expect(link).toHaveClass('wrap-anywhere');
      expect(link.className).not.toMatch(/truncate|line-clamp/);
    });

    it('keeps the order of the API', async () => {
      server.cases = [theirs, mine];
      open();

      await screen.findByRole('table');
      expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
        `/cases/${theirs.id}`,
        `/cases/${mine.id}`,
      ]);
    });
  });

  it('is a list with the same content in the same order on a narrow page', async () => {
    const listeners = new Set<() => void>();
    const screenWidth = { current: 390 };
    vi.stubGlobal('matchMedia', () => ({
      get matches() {
        return screenWidth.current >= 760;
      },
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    }));
    server.cases = [mine];
    open();

    const list = await screen.findByRole('list', { name: 'Cases' });
    expect(screen.queryByRole('table')).toBeNull();
    const words = ['HG-2001', 'Where is my order?', 'Late delivery', 'Open', 'You'];
    expect(list).not.toHaveTextContent('Updated');
    expect(within(list).getByText('HG-2001')).toHaveClass('whitespace-nowrap');
    const at = words.map((word) => list.textContent.indexOf(word));
    expect(at).toEqual([...at].sort((a, b) => a - b));
    expect(at).not.toContain(-1);
    expect(within(list).getAllByRole('link')).toHaveLength(1);

    act(() => {
      screenWidth.current = 1440;
      for (const listener of listeners) listener();
    });
    expect(screen.getByRole('table', { name: 'Cases' })).toBeInTheDocument();
    expect(screen.queryByRole('list')).toBeNull();
  });

  it('loads again after a failure when asked', async () => {
    server.casesStatus = 500;
    open();

    expect(await screen.findByRole('alert')).toHaveTextContent('The cases could not be loaded.');
    server.casesStatus = 200;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('table', { name: 'Cases' })).toHaveTextContent('HG-2001');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('reads the signed-in person again when that is what failed', async () => {
    server.meStatus = 500;
    open('?assigned=me');

    await screen.findByRole('alert');
    server.meStatus = 200;
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('table', { name: 'Cases assigned to you' })).toBeInTheDocument();
  });

  describe('after a failed load', () => {
    const again = () => screen.findByRole('button', { name: 'Try again' });

    it('keeps the focus, says that it is loading and reads only the cases again', async () => {
      server.casesStatus = 500;
      open();
      await toggleOf();
      const button = await again();
      server.casesStatus = 200;
      server.requested = [];

      await userEvent.setup().click(button);

      expect(await screen.findByRole('table', { name: 'Cases' })).toBeInTheDocument();
      expect(document.body).not.toHaveFocus();
      expect(server.requested).toEqual(['/api/v1/cases?limit=100']);
    });

    it('announces a second failure, and the button is the next stop', async () => {
      server.casesStatus = 500;
      open();
      await toggleOf();
      const first = await screen.findByRole('alert');
      const gate = Promise.withResolvers<undefined>();
      server.casesHeld = gate.promise;
      const user = userEvent.setup();
      await user.click(await again());

      await waitFor(() => {
        expect(screen.queryByRole('alert')).toBeNull();
      });
      expect(screen.getByRole('status')).toHaveTextContent('Loading cases…');
      expect(caseRequests()).toHaveLength(2);
      gate.resolve(undefined);
      const button = await again();
      expect(screen.getByRole('alert')).not.toBe(first);
      expect(document.body).not.toHaveFocus();
      await user.tab();
      expect(button).toHaveFocus();
    });

    it('announces a second failure of cases that were read before', async () => {
      const { client } = open();
      await screen.findByRole('table');
      server.casesStatus = 500;
      await act(() => client.refetchQueries({ queryKey: casesQuery(null).queryKey }));
      const first = await screen.findByRole('alert');
      const gate = Promise.withResolvers<undefined>();
      server.casesHeld = gate.promise;

      const button = await again();
      await userEvent.setup().click(button);

      await waitFor(() => {
        expect(screen.queryByRole('alert')).toBeNull();
      });
      expect(button).toHaveAccessibleName('Trying again…');
      expect(button).toHaveFocus();
      expect(caseRequests()).toHaveLength(3);
      gate.resolve(undefined);
      await again();
      expect(screen.getByRole('alert')).not.toBe(first);
      expect(button).toHaveFocus();
    });

    it('keeps the cases it has, says that they may be out of date, and shows the new ones', async () => {
      const { client } = open();
      await screen.findByRole('link', { name: /HG-2002/ });
      server.casesStatus = 500;
      await act(() => client.refetchQueries({ queryKey: casesQuery(null).queryKey }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The cases could not be refreshed, so this list may be out of date.',
      );
      expect(screen.getByText('Warning:')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /HG-2002/ })).toBeInTheDocument();
      expect(screen.getByText('2 open')).toBeInTheDocument();

      server.casesStatus = 200;
      server.cases = [mine];
      await userEvent.setup().click(await again());

      await waitFor(() => {
        expect(screen.queryByRole('link', { name: /HG-2002/ })).toBeNull();
      });
      expect(screen.queryByText('Warning')).toBeNull();
      expect(document.body).not.toHaveFocus();
    });

    it('keeps no case that the role may no longer read', async () => {
      const { client } = open();
      await screen.findByRole('link', { name: /HG-2002/ });
      server.role = 'admin';
      await act(() => client.refetchQueries({ queryKey: casesQuery(null).queryKey }));

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Your role has no access to this.',
      );
      expect(screen.queryByRole('table')).toBeNull();
    });

    it.each(['a first read', 'a later read'])(
      'sends one request for two fast clicks after %s failed',
      async (which) => {
        if (which === 'a first read') server.casesStatus = 500;
        const { client } = open();
        await toggleOf();
        if (which === 'a later read') {
          await screen.findByRole('table');
          server.casesStatus = 500;
          await act(() => client.refetchQueries({ queryKey: casesQuery(null).queryKey }));
        }
        const button = await again();
        const before = caseRequests().length;
        server.casesHeld = Promise.withResolvers<undefined>().promise;

        act(() => {
          button.click();
          button.click();
        });

        await waitFor(() => {
          expect(caseRequests()).toHaveLength(before + 1);
        });
      },
    );

    it('takes no focus on a first load that works', async () => {
      open();

      await screen.findByRole('table');
      expect(document.body).toHaveFocus();
    });
  });

  describe('while it loads', () => {
    it('has the shape of the table and of the list, which a screen reader does not hear', async () => {
      const held = Promise.withResolvers<undefined>();
      server.casesHeld = held.promise;
      open();

      expect(screen.getByRole('status')).toHaveTextContent(/^Loading cases…$/);
      expect(screen.queryByRole('table')).toBeNull();
      const [skeleton] = document.querySelectorAll('.seen-after-a-moment[aria-hidden="true"]');
      expect(
        [...(skeleton?.querySelectorAll('th') ?? [])].map((column) => column.textContent),
      ).toEqual(['Case', 'Subject', 'Type', 'Status', 'Assignee']);
      expect(skeleton?.querySelector('ul')).not.toBeNull();

      held.resolve(undefined);
      await screen.findByRole('table', { name: 'Cases' });
      expect(skeleton).not.toBeInTheDocument();
    });

    it('keeps the cases when it reads them again by itself, with a silent sign only for a slow answer', async () => {
      const { client } = open();
      const table = await screen.findByRole('table');
      const status = screen.getByRole('status').textContent;
      const held = Promise.withResolvers<undefined>();
      server.casesHeld = held.promise;

      act(() => {
        void client.refetchQueries({ queryKey: casesQuery(null).queryKey });
      });
      await waitFor(() => {
        expect(caseRequests()).toHaveLength(2);
      });

      expect(table).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent(status);
      const sign = await screen.findByText('Updating…');
      expect(sign).toHaveClass('seen-when-slow');
      expect(sign).toHaveAttribute('aria-hidden', 'true');
      const beside = screen.getByRole('status').nextElementSibling;
      expect(beside).toContainElement(sign);
      expect(beside, 'takes no room of its own').toHaveClass('w-0', 'h-6', 'overflow-hidden');
      held.resolve(undefined);
      await waitFor(() => {
        expect(sign).not.toBeInTheDocument();
      });
    });
  });

  describe('without a case', () => {
    it('that matches the filter, offers to clear it, and keeps the focus on the list', async () => {
      server.cases = [theirs];
      const page = open('?assigned=me');
      await screen.findByText('No case is assigned to you.');

      await userEvent.setup().click(screen.getByRole('button', { name: 'Show all cases' }));

      expect(replace).toHaveBeenCalledExactlyOnceWith('/cases', { scroll: false });
      page.navigated();
      expect(await screen.findByRole('table', { name: 'Cases' })).toHaveTextContent('HG-2002');
      expect(document.body).not.toHaveFocus();
    });

    it.each(['tier1', 'manager'] as const)(
      'and without a filter, offers a %s nothing to clear',
      async (role) => {
        server.role = role;
        server.cases = [];
        open();

        await screen.findByText(role === 'tier1' ? 'No case is assigned to you.' : 'No case yet.');
        expect(screen.queryByRole('button', { name: 'Show all cases' })).toBeNull();
        expect(screen.queryByRole('alert')).toBeNull();
      },
    );
  });

  it('draws no control for a filter, a search or paging', async () => {
    server.nextCursor = 'more';
    open();
    await screen.findByRole('table');

    expect(screen.queryAllByRole('button')).toEqual([]);
    expect(screen.queryAllByRole('combobox')).toEqual([]);
    expect(screen.queryAllByRole('searchbox')).toEqual([]);
  });
});
