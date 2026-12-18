import type { Role } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppNavigation } from './app-navigation';

const route = { pathname: '/cases' };
vi.mock('next/navigation', () => ({ usePathname: () => route.pathname }));

const server: { status: number; role: Role } = { status: 200, role: 'tier1' };
const requested: string[] = [];

function show() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <AppNavigation />
    </QueryClientProvider>,
  );
}

const org = globalThis.crypto.randomUUID();

const me = () => ({
  principal: { userId: globalThis.crypto.randomUUID(), organizationId: org, role: server.role },
  organization: { id: org, name: 'Harbor Goods', slug: 'harbor' },
});

describe('AppNavigation', () => {
  beforeEach(() => {
    requested.length = 0;
    route.pathname = '/cases';
    server.status = 200;
    vi.stubGlobal(
      'fetch',
      vi.fn((request: Request) => {
        requested.push(new URL(request.url).pathname);
        const body =
          server.status === 200
            ? me()
            : { error: { code: 'unauthenticated', message: 'no', requestId: 'r' } };
        return Promise.resolve(
          new Response(JSON.stringify(body), {
            status: server.status,
            headers: { 'content-type': 'application/json' },
          }),
        );
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['tier1', ['Cases', 'Policies', 'Usage']],
    ['tier2', ['Cases', 'Approvals', 'Policies', 'Usage']],
    ['manager', ['Cases', 'Approvals', 'Policies', 'Audit', 'Usage']],
    ['admin', ['Policies', 'Audit', 'Usage', 'Settings']],
  ] as const)('shows a %s only the routes that role can use', async (role, expected) => {
    server.role = role;
    show();

    expect(await screen.findByText(/Harbor Goods/)).toBeInTheDocument();
    expect(screen.queryAllByRole('link').map((link) => link.textContent)).toEqual(expected);
    expect(requested).toEqual(['/api/v1/me']);
  });

  it('names the organization and the role', async () => {
    server.role = 'manager';
    show();

    expect(await screen.findByText('Harbor Goods · Manager')).toBeInTheDocument();
  });

  it('marks the current section and reaches it with the keyboard', async () => {
    route.pathname = '/cases/case_x';
    show();
    const link = await screen.findByRole('link', { name: 'Cases' });

    expect(screen.getByRole('navigation', { name: 'Main' })).toContainElement(link);
    expect(link).toHaveAttribute('aria-current', 'page');
    expect(link).toHaveAttribute('href', '/cases');
    await userEvent.setup().tab();
    expect(link).toHaveFocus();
  });

  it('lists nothing when signed out', async () => {
    server.status = 401;
    show();

    await vi.waitFor(() => {
      expect(requested).toEqual(['/api/v1/me']);
    });
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryAllByRole('link')).toEqual([]);
  });
});
