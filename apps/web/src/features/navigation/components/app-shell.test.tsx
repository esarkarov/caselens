import { newId, type ApprovalItem, type Role } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { usePageReference } from '@/shared/hooks/use-page-reference';

import type { SidebarChoice } from '../utils/sidebar-choice';
import { AppShell } from './app-shell';

const route = { pathname: '/cases' };
vi.mock('next/navigation', () => ({ usePathname: () => route.pathname }));

const ME_ID = globalThis.crypto.randomUUID();
const OTHER_ID = globalThis.crypto.randomUUID();
const ORG = globalThis.crypto.randomUUID();

const server: {
  meStatus: number;
  role: Role;
  approvals: () => readonly [number, unknown];
  me: () => Promise<void>;
} = {
  meStatus: 200,
  role: 'tier1',
  approvals: () => [200, { items: [], nextCursor: null }],
  me: () => Promise.resolve(),
};
const requested: string[] = [];

const approval = (requester: string): ApprovalItem => ({
  caseId: newId('case'),
  caseRef: 'HG-1001',
  action: {
    id: newId('actionRecord'),
    sessionId: newId('session'),
    elementId: 'refund',
    actionId: 'issueRefund',
    args: {},
    status: 'pending_approval',
    summary: null,
    requestedBy: { userId: requester, name: 'Someone' },
    createdAt: '2026-12-14T09:30:00.000Z',
    executedAt: null,
    denialReason: null,
    decisionReason: null,
    approval: null,
  },
});

const me = () => ({
  principal: { userId: ME_ID, organizationId: ORG, role: server.role },
  organization: { id: ORG, name: 'Harbor Goods', slug: 'harbor' },
});

const failure = (status: number) => ({
  error: {
    code: status === 401 ? 'unauthenticated' : 'internal_error',
    message: 'no',
    requestId: 'r',
  },
});

/** `matchMedia` for the two widths of `use-viewport.ts`, with change events on `resize`. */
const screenWidth = { current: 1440 };
const listeners = new Set<() => void>();
function stubWidth(width: number) {
  screenWidth.current = width;
  vi.stubGlobal('matchMedia', (query: string) => {
    const rem = Number(/(\d+)rem/.exec(query)?.[1] ?? 0);
    return {
      get matches() {
        return screenWidth.current >= rem * 16;
      },
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
    };
  });
}
function resize(width: number) {
  act(() => {
    screenWidth.current = width;
    for (const listener of listeners) listener();
  });
}

function Reference({ reference }: Readonly<{ reference: string | null }>) {
  usePageReference(reference, reference);
  return <main id="content">Page</main>;
}

function show({ choice = null as SidebarChoice | null, reference = null as string | null } = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AppShell initialChoice={choice} account={<button type="button">Account</button>}>
        <Reference reference={reference} />
      </AppShell>
    </QueryClientProvider>,
  );
  return { client, user: userEvent.setup() };
}

const sidebar = () => {
  const surface = document.querySelector<HTMLElement>('[data-shell] > [data-nav-surface]');
  if (!surface) throw new Error('No sidebar');
  return surface;
};
const mainLinks = (root: HTMLElement = sidebar()) =>
  within(root)
    .queryAllByRole('link')
    .map((link) => link.textContent);

describe('the sidebar', () => {
  beforeEach(() => {
    requested.length = 0;
    listeners.clear();
    route.pathname = '/cases';
    server.meStatus = 200;
    server.role = 'tier1';
    server.approvals = () => [200, { items: [], nextCursor: null }];
    server.me = () => Promise.resolve();
    document.cookie = 'cl-sidebar=; Path=/; Max-Age=0';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (request: Request) => {
        const url = new URL(request.url);
        requested.push(url.pathname);
        let status = 200;
        let body: unknown = {};
        if (url.pathname === '/api/v1/me') {
          await server.me();
          status = server.meStatus;
          body = status === 200 ? me() : failure(status);
        } else if (url.pathname === '/api/v1/approvals') {
          [status, body] = server.approvals();
        }
        return new Response(JSON.stringify(body), {
          status,
          headers: { 'content-type': 'application/json' },
        });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    document.cookie = 'cl-sidebar=; Path=/; Max-Age=0';
  });

  it.each([
    ['tier1', ['Cases', 'Policies', 'Usage'], false],
    ['tier2', ['Cases', 'Approvals', 'Policies', 'Usage'], true],
    ['manager', ['Cases', 'Approvals', 'Policies', 'Audit log', 'Usage'], true],
    ['admin', ['Policies', 'Audit log', 'Usage', 'Settings'], false],
  ] as const)(
    'shows a %s only the routes that role can use, and asks for approvals only where it has that link',
    async (role, expected, asksApprovals) => {
      server.role = role;
      show();

      expect(await within(sidebar()).findByText('Harbor Goods')).toBeInTheDocument();
      expect(mainLinks()).toEqual(expected);
      expect(within(sidebar()).getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
      await waitFor(() => {
        expect([...new Set(requested)]).toEqual(
          asksApprovals ? ['/api/v1/me', '/api/v1/approvals'] : ['/api/v1/me'],
        );
      });
    },
  );

  it('names the product and the organization', async () => {
    server.role = 'manager';
    show();

    expect(within(sidebar()).getByText('CaseLens')).toBeInTheDocument();
    expect(await within(sidebar()).findByText('Harbor Goods')).toBeInTheDocument();
  });

  it('lists no link before /me answers, so no other role is ever shown', async () => {
    let answer: () => void = () => undefined;
    server.me = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    server.role = 'tier1';
    show();

    await waitFor(() => {
      expect(requested).toContain('/api/v1/me');
    });
    expect(within(sidebar()).queryByRole('navigation')).toBeNull();
    expect(mainLinks()).toEqual([]);
    expect(within(sidebar()).getByText('CaseLens')).toBeInTheDocument();
    const shapes = Array.from(sidebar().querySelectorAll('[aria-hidden=true] > div'));
    expect(shapes.length).toBeGreaterThan(0);
    expect(shapes.map((shape) => shape.textContent).join('')).toBe('');
    answer();
    expect(await within(sidebar()).findByRole('link', { name: 'Cases' })).toBeInTheDocument();
    expect(mainLinks()).toEqual(['Cases', 'Policies', 'Usage']);
  });

  it.each(['/cases/case_x', '/cases/case_x/log'])(
    'marks Cases as the current section on %s and reaches it with the keyboard',
    async (pathname) => {
      route.pathname = pathname;
      const { user } = show();
      const link = await within(sidebar()).findByRole('link', { name: 'Cases' });

      expect(within(sidebar()).getByRole('navigation', { name: 'Main' })).toContainElement(link);
      expect(link).toHaveAttribute('aria-current', 'page');
      expect(link).toHaveAttribute('href', '/cases');
      expect(within(sidebar()).getByRole('link', { name: 'Usage' })).not.toHaveAttribute(
        'aria-current',
      );
      await user.tab();
      expect(link).toHaveFocus();
    },
  );

  it('says when the links could not be read, and reads them again when asked', async () => {
    server.meStatus = 500;
    const { user } = show();
    const button = await within(sidebar()).findByRole('button', { name: 'Try again' });
    expect(within(sidebar()).getByText('The menu could not be loaded.')).toBeInTheDocument();
    expect(mainLinks()).toEqual([]);
    server.meStatus = 200;

    await user.click(button);

    expect(await within(sidebar()).findByRole('link', { name: 'Cases' })).toBeInTheDocument();
    expect(within(sidebar()).queryByText('The menu could not be loaded.')).toBeNull();
    expect(document.body).not.toHaveFocus();
  });

  it('lists nothing when signed out', async () => {
    server.meStatus = 401;
    show();

    await vi.waitFor(() => {
      expect(requested).toEqual(['/api/v1/me']);
    });
    expect(within(sidebar()).queryByRole('navigation')).toBeNull();
    expect(mainLinks()).toEqual([]);
  });

  describe('the waiting count', () => {
    beforeEach(() => {
      server.role = 'tier2';
    });

    it('says how many requests wait for someone else, in words and on the marker', async () => {
      server.approvals = () => [
        200,
        { items: [approval(OTHER_ID), approval(ME_ID), approval(OTHER_ID)], nextCursor: null },
      ];
      show();

      const link = await within(sidebar()).findByRole('link', { name: 'Approvals, 2 waiting' });
      expect(within(link).getByText('2')).toHaveAttribute('aria-hidden', 'true');
      expect(within(link).getByText('2')).toHaveClass('bg-mark', 'text-markink');
    });

    it('says "or more" for a first page', async () => {
      server.approvals = () => [
        200,
        { items: Array.from({ length: 100 }, () => approval(OTHER_ID)), nextCursor: 'next' },
      ];
      show();

      expect(
        await within(sidebar()).findByRole('link', { name: 'Approvals, 100+ waiting' }),
      ).toBeInTheDocument();
    });

    it.each([
      [
        'only the person’s own requests wait',
        () => [200, { items: [approval(ME_ID)], nextCursor: null }] as const,
      ],
      ['nothing waits', () => [200, { items: [], nextCursor: null }] as const],
      ['the request fails', () => [500, failure(500)] as const],
    ])('shows nothing when %s', async (_, answer) => {
      server.approvals = answer;
      show();

      await waitFor(() => {
        expect(requested).toContain('/api/v1/approvals');
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });
      const link = within(sidebar()).getByRole('link', { name: 'Approvals' });
      expect(link.textContent).toBe('Approvals');
    });

    it('asks once and never polls', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      try {
        show();
        await within(sidebar()).findByRole('link', { name: 'Approvals' });
        await waitFor(() => {
          expect(requested.filter((path) => path === '/api/v1/approvals')).toHaveLength(1);
        });
        await act(async () => {
          await vi.advanceTimersByTimeAsync(60_000);
        });
        expect(requested.filter((path) => path === '/api/v1/approvals')).toHaveLength(1);
      } finally {
        vi.useRealTimers();
      }
    });
  });

  describe('the stored choice', () => {
    it.each(['expanded', 'rail'] as const)(
      'is on the shell in the server HTML for %s, before any script runs',
      (choice) => {
        const client = new QueryClient();
        const html = renderToString(
          <QueryClientProvider client={client}>
            <AppShell initialChoice={choice} account={null}>
              <p>Page</p>
            </AppShell>
          </QueryClientProvider>,
        );

        expect(html).toMatch(new RegExp(`<div data-shell="" data-sidebar="${choice}"`));
      },
    );

    it('is absent from the server HTML without a choice, so CSS picks by width', () => {
      const html = renderToString(
        <QueryClientProvider client={new QueryClient()}>
          <AppShell initialChoice={null} account={null}>
            <p>Page</p>
          </AppShell>
        </QueryClientProvider>,
      );

      expect(html).not.toContain('data-sidebar');
      expect(html).toContain('Collapse sidebar');
      expect(html).toContain('Expand sidebar');
    });

    it.each([
      [1440, null, 'rail'],
      [1280, null, 'expanded'],
      [1280, 'expanded', 'rail'],
      [1440, 'rail', 'expanded'],
    ] as const)(
      'at %i px with the choice %s, the control stores %s',
      async (width, choice, next) => {
        stubWidth(width);
        const { user } = show({ choice });

        await user.click(within(sidebar()).getByRole('button', { name: /sidebar$/ }));

        expect(document.cookie).toContain(`cl-sidebar=${next}`);
        expect(document.querySelector('[data-shell]')).toHaveAttribute('data-sidebar', next);
      },
    );
  });

  describe('the rail', () => {
    it('shows a link’s name in a tooltip on focus, and Escape closes it', async () => {
      stubWidth(1280);
      const { user } = show();
      const link = await within(sidebar()).findByRole('link', { name: 'Cases' });

      act(() => {
        link.focus();
      });

      expect(await screen.findByRole('tooltip')).toHaveTextContent('Cases');
      await user.keyboard('{Escape}');
      await waitFor(() => {
        expect(screen.queryByRole('tooltip')).toBeNull();
      });
      expect(link).toHaveFocus();
    });

    it('says that the menu could not be loaded, and reads it again with one request', async () => {
      stubWidth(1280);
      server.meStatus = 500;
      const { user } = show();
      const button = await within(sidebar()).findByRole('button', { name: 'Try again' });
      expect(within(sidebar()).getByText('The menu could not be loaded.')).toBeInTheDocument();
      expect(within(sidebar()).getAllByRole('button', { name: 'Try again' })).toHaveLength(1);
      act(() => {
        button.focus();
      });
      expect(await screen.findByRole('tooltip')).toHaveTextContent('The menu could not be loaded.');
      expect(button).toHaveAccessibleDescription('The menu could not be loaded.');
      await user.keyboard('{Escape}');
      requested.length = 0;
      server.meStatus = 200;

      act(() => {
        button.click();
        button.click();
      });

      expect(await within(sidebar()).findByRole('link', { name: 'Cases' })).toBeInTheDocument();
      expect(within(sidebar()).queryByText('The menu could not be loaded.')).toBeNull();
      expect(requested).toEqual(['/api/v1/me']);
      expect(document.body).not.toHaveFocus();
    });

    it('shows no tooltip when the sidebar is expanded', async () => {
      stubWidth(1440);
      show();
      const link = await within(sidebar()).findByRole('link', { name: 'Cases' });

      act(() => {
        link.focus();
      });

      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 300));
      });
      expect(screen.queryByRole('tooltip')).toBeNull();
    });
  });

  describe('the phone', () => {
    beforeEach(() => {
      stubWidth(390);
    });

    const topBar = () => {
      const element = document.querySelector<HTMLElement>('[data-top-bar]');
      if (!element) throw new Error('No top bar');
      return element;
    };

    it.each([
      ['/cases', 'Cases'],
      ['/approvals', 'Approvals'],
      ['/cases/case_x', 'Case'],
      ['/cases/case_x/log', 'Log and replay'],
    ])('names %s "%s" in the top bar, after the menu button', (pathname, name) => {
      route.pathname = pathname;
      show();

      expect(topBar().textContent).toBe(`Open navigation${name}`);
      expect(topBar().firstElementChild).toBe(
        screen.getByRole('button', { name: 'Open navigation' }),
      );
    });

    it('says on the menu button that requests wait, and marks it', async () => {
      server.role = 'tier2';
      server.approvals = () => [200, { items: [approval(OTHER_ID)], nextCursor: null }];
      show();

      const opener = await screen.findByRole('button', {
        name: 'Open navigation. Approvals, 1 waiting',
      });
      expect(within(opener).getByText('1')).toHaveClass('bg-mark', 'text-markink');
      expect(within(opener).getByText('1')).toHaveAttribute('aria-hidden', 'true');
      expect(requested.filter((path) => path === '/api/v1/approvals')).toHaveLength(1);
    });

    it('does not ask for the count for a role without approvals', async () => {
      show();
      await within(sidebar()).findByRole('link', { name: 'Cases' });
      expect(screen.getByRole('button', { name: 'Open navigation' })).toBeInTheDocument();
      expect(requested).not.toContain('/api/v1/approvals');
    });

    it('names a case page by its reference once it is known, in the top bar and the title', () => {
      document.head.innerHTML = '<title>Case · CaseLens</title>';
      route.pathname = '/cases/case_x';
      const { unmount } = render(
        <QueryClientProvider client={new QueryClient()}>
          <AppShell initialChoice={null} account={null}>
            <Reference reference="HG-1001" />
          </AppShell>
        </QueryClientProvider>,
      );

      expect(topBar().textContent).toBe('Open navigationHG-1001');
      expect(document.title).toBe('HG-1001 · CaseLens');
      unmount();
      expect(document.title).toBe('Case · CaseLens');
      document.head.innerHTML = '';
    });

    it('opens a drawer named Navigation, with focus inside, and gives focus back on Escape', async () => {
      server.role = 'manager';
      const { user } = show();
      const opener = screen.getByRole('button', { name: 'Open navigation' });

      await user.click(opener);

      const drawer = screen.getByRole('dialog', { name: 'Navigation' });
      expect(drawer).toContainElement(document.activeElement as HTMLElement);
      expect(await within(drawer).findByText('Harbor Goods')).toBeInTheDocument();
      expect(mainLinks(drawer)).toEqual(['Cases', 'Approvals', 'Policies', 'Audit log', 'Usage']);
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(opener).toHaveFocus();
    });

    it('gives focus back to the opener after the close button', async () => {
      const { user } = show();
      const opener = screen.getByRole('button', { name: 'Open navigation' });
      await user.click(opener);

      await user.click(screen.getByRole('button', { name: 'Close navigation' }));

      expect(screen.queryByRole('dialog')).toBeNull();
      expect(opener).toHaveFocus();
    });

    it.each([
      [
        'the close button',
        async (user: ReturnType<typeof userEvent.setup>) => {
          await user.click(screen.getByRole('button', { name: 'Close navigation' }));
        },
      ],
      [
        'a chosen link',
        async (user: ReturnType<typeof userEvent.setup>) => {
          const drawer = screen.getByRole('dialog', { name: 'Navigation' });
          await user.click(await within(drawer).findByRole('link', { name: 'Usage' }));
        },
      ],
      [
        'a wider window',
        () => {
          resize(1024);
          return Promise.resolve();
        },
      ],
    ])('closes with %s', async (_, close) => {
      const { user } = show();
      await user.click(screen.getByRole('button', { name: 'Open navigation' }));
      expect(screen.getByRole('dialog', { name: 'Navigation' })).toBeInTheDocument();

      await close(user);

      await waitFor(() => {
        expect(screen.queryByRole('dialog')).toBeNull();
      });
    });
  });
});
