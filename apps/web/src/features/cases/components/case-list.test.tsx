import { newId } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { CaseList } from './case-list';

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
