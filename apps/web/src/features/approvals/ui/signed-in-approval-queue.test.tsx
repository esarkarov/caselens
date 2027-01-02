import type { MeResponse } from '@caselens/contracts';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createApprovalRequest } from '../testing/approval-request';
import { SignedInApprovalQueue } from './signed-in-approval-queue';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => undefined }),
  useSearchParams: () => new URLSearchParams(),
}));

const organizationId = globalThis.crypto.randomUUID();
const me: MeResponse = {
  principal: { userId: globalThis.crypto.randomUUID(), organizationId, role: 'manager' },
  organization: { id: organizationId, name: 'Harbor Goods', slug: 'harbor' },
  name: 'Casey Manager',
};
const ownRequest = createApprovalRequest({
  action: { requestedBy: { userId: me.principal.userId, name: 'Casey Manager' } },
  approval: { expiresAt: new Date(Date.now() + 3_600_000).toISOString() },
});

const requested: string[] = [];
const server = { me: () => Response.json(me) };

const show = () => {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <SignedInApprovalQueue />
    </QueryClientProvider>,
  );
};

const readsOfMe = () => requested.filter((path) => path === '/api/v1/me');

describe('SignedInApprovalQueue', () => {
  beforeEach(() => {
    requested.length = 0;
    server.me = () => Response.json(me);
    vi.stubGlobal(
      'fetch',
      vi.fn((input: Request) => {
        const { pathname } = new URL(input.url);
        requested.push(pathname);
        return Promise.resolve(
          pathname === '/api/v1/me'
            ? server.me()
            : pathname === '/api/v1/approvals'
              ? Response.json({ items: [ownRequest], nextCursor: null })
              : Response.json({ items: [] }),
        );
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('gives the queue the signed-in person, who can not decide their own request', async () => {
    show();
    expect(
      await screen.findByRole('heading', { name: 'You sent this request' }),
    ).toBeInTheDocument();
  });

  it('reads the person again, once for two fast clicks, when that failed', async () => {
    server.me = () => Response.json({}, { status: 500 });
    show();
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.getByRole('alert')).toHaveTextContent('The requests could not be loaded.');
    expect(readsOfMe()).toHaveLength(1);

    server.me = () => Response.json(me);
    act(() => {
      tryAgain.click();
      tryAgain.click();
    });

    expect(
      await screen.findByRole('heading', { name: 'You sent this request' }),
    ).toBeInTheDocument();
    expect(readsOfMe()).toHaveLength(2);
  });
});
